// Quarter-note ticks. Reject durations that cannot be represented exactly.
export const ticksPerQuarter = 10080;
export const scoreLimits = { parts: 32, measures: 2000, events: 100000, text: 1024 };

export function toTicks(duration: number, divisions: number): number {
  const ticks = (duration * ticksPerQuarter) / divisions;
  if (
    !Number.isSafeInteger(duration) ||
    !Number.isSafeInteger(divisions) ||
    divisions <= 0 ||
    !Number.isSafeInteger(duration * ticksPerQuarter) ||
    !Number.isSafeInteger(ticks) ||
    ticks <= 0
  ) {
    throw new Error('Unsupported duration or divisions');
  }
  return ticks;
}

export interface Part {
  id: string;
  name: string;
  instrument?: string;
  channel?: number;
  muted?: boolean;
}

export interface WrittenEvent {
  id: string;
  part: string;
  staff: number;
  voice: string;
  onset: number;
  duration: number;
  midi: number | null;
  spelling?: { step: string; alter: number; octave: number };
  lyric?: string;
  tieStart?: boolean;
  tieStop?: boolean;
}

export interface Measure {
  number: string;
  duration: number;
  events: WrittenEvent[];
  tempi: { onset: number; quarterBpm: number }[];
  attributes: {
    part: string;
    staff: number;
    onset: number;
    clef?: { sign: string; line: number; octaveShift: number };
    fifths?: number;
    meter?: { beats: number; beatType: number };
  }[];
  repeatStart?: boolean;
  repeatCount?: number;
}

export interface Score {
  version: 1;
  title: string;
  parts: Part[];
  measures: Measure[];
}

export interface PlaybackEvent {
  writtenIds: string[];
  part: string;
  midi: number | null;
  onset: number;
  duration: number;
}

function checkText(text: string) {
  if (!text || text.length > scoreLimits.text) throw new Error('Invalid score text');
}

function validate(score: Score) {
  if (
    score.version !== 1 ||
    !score.parts.length ||
    score.parts.length > scoreLimits.parts ||
    !score.measures.length ||
    score.measures.length > scoreLimits.measures ||
    score.title.length > scoreLimits.text
  ) {
    throw new Error('Invalid score version, title or size');
  }
  const parts = new Set<string>();
  for (const part of score.parts) {
    checkText(part.id);
    checkText(part.name);
    if (parts.has(part.id)) throw new Error('Duplicate part');
    parts.add(part.id);
  }
  const ids = new Set<string>();
  let count = 0;
  for (const measure of score.measures) {
    count += measure.events.length + measure.tempi.length + measure.attributes.length;
    if (count > scoreLimits.events) throw new Error('Too many events');
    checkText(measure.number);
    if (!Number.isSafeInteger(measure.duration) || measure.duration <= 0) {
      throw new Error('Invalid measure duration');
    }
    for (const item of [...measure.events, ...measure.tempi, ...measure.attributes]) {
      if (!Number.isSafeInteger(item.onset) || item.onset < 0 || item.onset >= measure.duration) {
        throw new Error('Invalid onset');
      }
    }
    for (const tempo of measure.tempi) {
      if (!Number.isFinite(tempo.quarterBpm) || tempo.quarterBpm < 1 || tempo.quarterBpm > 1000) {
        throw new Error('Invalid tempo');
      }
    }
    for (const event of measure.events) {
      checkText(event.id);
      checkText(event.voice);
      if (event.lyric !== undefined) checkText(event.lyric);
      if (
        ids.has(event.id) ||
        !parts.has(event.part) ||
        !Number.isSafeInteger(event.staff) ||
        event.staff < 1 ||
        !Number.isSafeInteger(event.duration) ||
        event.duration <= 0 ||
        event.onset + event.duration > measure.duration ||
        (event.midi !== null &&
          (!Number.isInteger(event.midi) || event.midi < 0 || event.midi > 127))
      ) {
        throw new Error('Invalid written event');
      }
      ids.add(event.id);
    }
  }
}

function playbackOrder(measures: Measure[]): number[] {
  const order: number[] = [];
  let start = 0;
  let open = false;
  for (const [index, measure] of measures.entries()) {
    if (measure.repeatStart) {
      if (open) throw new Error('Nested repeats are unsupported');
      open = true;
      start = index;
    }
    order.push(index);
    if (measure.repeatCount === undefined) continue;
    const count = measure.repeatCount;
    if (
      !Number.isInteger(count) ||
      count < 2 ||
      order.length + (index - start + 1) * (count - 1) > scoreLimits.events
    ) {
      throw new Error('Invalid or excessive repeat');
    }
    for (let pass = 1; pass < count; pass++) {
      for (let i = start; i <= index; i++) order.push(i);
    }
    start = index + 1;
    open = false;
  }
  if (open) throw new Error('Unclosed repeat');
  return order;
}

export function compileScore(score: Score) {
  validate(score);
  const events: PlaybackEvent[] = [];
  const ties = new Map<string, PlaybackEvent>();
  const tempi: Measure['tempi'] = [];
  const measures: { index: number; onset: number }[] = [];
  const initialTempi = new Map<number, number>();
  let quarterBpm = 120;
  let duration = 0;
  let count = 0;
  for (const index of playbackOrder(score.measures)) {
    const measure = score.measures[index];
    count += measure.events.length + measure.tempi.length + measure.attributes.length;
    if (count > scoreLimits.events) throw new Error('Too many expanded events');
    measures.push({ index, onset: duration });
    const initial = initialTempi.get(index);
    if (initial === undefined) initialTempi.set(index, quarterBpm);
    else if (initial !== quarterBpm && !measure.tempi.some((t) => t.onset === 0)) {
      tempi.push({ onset: duration, quarterBpm: initial });
      quarterBpm = initial;
    }
    for (const tempo of [...measure.tempi].sort((a, b) => a.onset - b.onset)) {
      quarterBpm = tempo.quarterBpm;
      tempi.push({ ...tempo, onset: duration + tempo.onset });
    }
    for (const note of measure.events) {
      const onset = duration + note.onset;
      const key = JSON.stringify([note.part, note.staff, note.voice, note.midi]);
      const previous = ties.get(key);
      if (note.tieStop) {
        if (!previous || previous.onset + previous.duration !== onset)
          throw new Error('Broken tie');
        previous.duration += note.duration;
        previous.writtenIds.push(note.id);
        if (!note.tieStart) ties.delete(key);
      } else {
        if (previous || (note.tieStart && note.midi === null)) throw new Error('Invalid tie');
        const event = {
          writtenIds: [note.id],
          part: note.part,
          midi: note.midi,
          onset,
          duration: note.duration,
        };
        events.push(event);
        if (note.tieStart) ties.set(key, event);
      }
    }
    duration += measure.duration;
    if (!Number.isSafeInteger(duration)) throw new Error('Excessive duration');
  }
  if (ties.size) throw new Error('Unclosed tie');
  events.sort((a, b) => a.onset - b.onset);

  return { events, measures, tempi, duration };
}
