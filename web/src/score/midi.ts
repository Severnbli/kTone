import {
  compileScore,
  scoreLimits,
  ticksPerQuarter,
  toTicks,
  type Score,
  type Measure,
} from './model';

class Reader {
  private offset = 0;
  constructor(private bytes: Uint8Array) {}
  get remaining() {
    return this.bytes.length - this.offset;
  }
  read(length: number) {
    if (length > this.remaining) throw new Error('Truncated MIDI');
    const start = this.offset;
    this.offset += length;
    return this.bytes.subarray(start, this.offset);
  }
  number(length = 1) {
    let value = 0;
    for (const byte of this.read(length)) value = value * 256 + byte;
    return value;
  }
  variable() {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const byte = this.number();
      value = value * 128 + (byte & 127);
      if (byte < 128) return value;
    }
    throw new Error('Invalid MIDI variable length');
  }
  chunk(name: string) {
    if (String.fromCharCode(...this.read(4)) !== name) throw new Error('Invalid MIDI chunk');
    return new Reader(this.read(this.number(4)));
  }
}

interface Note {
  part: string;
  midi: number;
  start: number;
  end: number;
}
type Meter = { beats: number; beatType: number };
function addChange<T>(changes: Map<number, T>, tick: number, value: T) {
  if (changes.has(tick) && JSON.stringify(changes.get(tick)) !== JSON.stringify(value))
    throw new Error('Conflicting MIDI changes');
  changes.set(tick, value);
}

export function importMidi(bytes: Uint8Array): Score {
  const file = new Reader(bytes);
  const header = file.chunk('MThd');
  const format = header.number(2);
  const tracks = header.number(2);
  const divisions = header.number(2);
  if (
    header.remaining ||
    format > 1 ||
    !tracks ||
    tracks > 128 ||
    (format === 0 && tracks !== 1) ||
    !divisions ||
    divisions >= 32768
  )
    throw new Error('Unsupported MIDI header');
  const notes: Note[] = [];
  const parts = new Map<string, Score['parts'][number]>();
  const tempos = new Map<number, number>();
  const meters = new Map<number, Meter>();
  let count = 0;
  let duration = 0;
  for (let track = 1; track <= tracks; track++) {
    const data = file.chunk('MTrk');
    let tick = 0;
    let status = 0;
    let ended = false;
    const active = new Map<string, number>();
    while (data.remaining) {
      if (++count > scoreLimits.events) throw new Error('Too many MIDI events');
      const delta = data.variable();
      if (delta) tick += toTicks(delta, divisions);
      if (!Number.isSafeInteger(tick)) throw new Error('Invalid MIDI time');
      let first = data.number();
      if (first >= 128) {
        status = first;
        if (status === 255) {
          const type = data.number();
          const payload = data.read(data.variable());
          if (type === 47) {
            if (payload.length || data.remaining) throw new Error('Invalid MIDI end');
            ended = true;
          } else if (type === 81) {
            if (payload.length !== 3) throw new Error('Invalid MIDI tempo');
            addChange(tempos, tick, 60000000 / new Reader(payload).number(3));
          } else if (type === 88) {
            if (payload.length !== 4 || !payload[0] || payload[0] > 32 || payload[1] > 5)
              throw new Error('Unsupported MIDI meter');
            addChange(meters, tick, { beats: payload[0], beatType: 2 ** payload[1] });
          }
          status = 0;
          continue;
        }
        if (status === 240 || status === 247) {
          data.read(data.variable());
          status = 0;
          continue;
        }
        if (status >= 240) throw new Error('Unsupported MIDI status');
        first = data.number();
      }
      if (!status || first >= 128) throw new Error('Invalid MIDI running status');
      const command = status >> 4;
      if (command === 12 || command === 13) continue;
      const second = data.number();
      if (second >= 128) throw new Error('Invalid MIDI data');
      if (command === 14 || (command === 11 && second && [64, 66].includes(first)))
        throw new Error('Unsupported MIDI bend or pedal');
      if (command !== 8 && command !== 9) continue;
      const channel = (status & 15) + 1;
      const part = track + ' / ' + channel;
      const key = part + ' / ' + first;
      if (command === 9 && second) {
        if (active.has(key)) throw new Error('Overlapping MIDI notes of the same pitch');
        active.set(key, tick);
        if (!parts.has(part)) parts.set(part, { id: part, name: part, channel });
      } else {
        const start = active.get(key);
        if (start === undefined || start >= tick) throw new Error('Unmatched MIDI note off');
        active.delete(key);
        notes.push({ part, midi: first, start, end: tick });
      }
    }
    if (!ended || active.size) throw new Error('Incomplete MIDI track');
    duration = Math.max(duration, tick);
  }
  if (file.remaining || !notes.length || parts.size > scoreLimits.parts)
    throw new Error('Invalid MIDI score');
  const measures: Measure[] = [];
  const starts: number[] = [];
  const changes = [...meters.keys()].sort((a, b) => a - b);
  let meter: Meter = { beats: 4, beatType: 4 };
  let change = 0;
  for (let start = 0; start < duration; ) {
    if (measures.length >= scoreLimits.measures) throw new Error('Too many MIDI measures');
    const attributes: Measure['attributes'] = [];
    if (changes[change] === start || start === 0) {
      if (changes[change] === start) meter = meters.get(changes[change++])!;
      for (const part of parts.keys()) attributes.push({ part, staff: 1, onset: 0, meter });
    }
    const end = Math.min(
      duration,
      changes[change] ?? Infinity,
      start + (meter.beats * ticksPerQuarter * 4) / meter.beatType,
    );
    starts.push(start);
    measures.push({
      number: String(measures.length + 1),
      duration: end - start,
      events: [],
      tempi: [],
      attributes,
    });
    start = end;
  }
  function bar(tick: number) {
    let low = 0,
      high = starts.length;
    while (high - low > 1) {
      const mid = Math.floor((high + low) / 2);
      if (starts[mid] <= tick) low = mid;
      else high = mid;
    }
    return low;
  }
  for (const [tick, quarterBpm] of tempos) {
    if (tick < duration) {
      const i = bar(tick);
      measures[i].tempi.push({ onset: tick - starts[i], quarterBpm });
    }
  }
  let id = 0;
  for (const note of notes) {
    for (let i = bar(note.start); i < measures.length && starts[i] < note.end; i++) {
      if (++id > scoreLimits.events) throw new Error('Too many split MIDI notes');
      const start = Math.max(note.start, starts[i]);
      const end = Math.min(note.end, starts[i] + measures[i].duration);
      measures[i].events.push({
        id: String(id),
        part: note.part,
        staff: 1,
        voice: '1',
        onset: start - starts[i],
        duration: end - start,
        midi: note.midi,
        tieStart: end < note.end,
        tieStop: start > note.start,
      });
    }
  }
  const score: Score = { version: 1, title: 'MIDI', parts: [...parts.values()], measures };
  compileScore(score);
  return score;
}
