import type { PitchFrame } from '../engine/types';
import { midiToHz } from '../music/theory';
import type { Playback } from './player';
import type { Timeline } from './timeline';

type Note = Timeline['events'][number];
type Sample = Pick<
  PitchFrame,
  'frequencyHz' | 'clarity' | 'centerReady' | 'centerMidi' | 'stableMidi'
>;
export function overlapping(notes: Note[]) {
  return notes.some((note, i) => i > 0 && notes[i - 1].end > note.start);
}

function result(note: Note, transpose: number) {
  return {
    start: note.start,
    end: note.end,
    midi: note.midi! + transpose,
    onsetMs: null as number | null,
    uncertain: 0,
    observed: 0,
    voiced: 0,
    judged: 0,
    accurate: 0,
    cents: 0,
    missed: false,
  };
}

export class Scoring {
  private index = 0;
  private previous?: {
    time: number;
    uncertain: boolean;
    voice: number | null;
    error: number | null;
  };
  private attack?: number;
  private rows: ReturnType<typeof result>[] = [];
  private unexpected = 0;
  private current?: ReturnType<typeof result>;
  constructor(
    private notes: Note[],
    private config: Playback,
    private tolerance: number,
    private windowMs = 120,
  ) {}

  sample(time: number, frame: Sample | null) {
    const { speed, transpose, a4 } = this.config;
    const previous = this.previous;
    const voice = frame && frame.clarity >= 0.8 ? frame.stableMidi : null;
    const gap = previous ? (time - previous.time) / speed : Infinity;
    if (gap > 0.1 || gap < 0 || previous?.voice !== voice)
      this.attack = voice === null ? undefined : time;
    while (this.index < this.notes.length && this.notes[this.index].end <= time) {
      this.index++;
      this.current = undefined;
    }
    const note = this.notes[this.index];
    const active = note && note.start <= time;
    const target = active ? note.midi! + transpose : null;
    const error =
      frame && voice !== null && frame.centerReady && target !== null
        ? 1200 * Math.log2(midiToHz(frame.centerMidi, a4) / midiToHz(target, a4))
        : null;
    this.previous = { time, voice, error, uncertain: !!frame && voice === null };
    if (active && voice !== null && voice !== target && voice !== previous?.voice)
      this.unexpected++;
    if (!active) {
      if (
        voice !== null &&
        previous?.voice !== voice &&
        (!note || (note.start - time) / speed > this.windowMs / 1000)
      )
        this.unexpected++;
      return null;
    }
    if (!this.current) {
      this.current = result(note, transpose);
      this.rows.push(this.current);
    }
    const row = this.current;
    if (voice === target && this.attack !== undefined && row.onsetMs === null) {
      const delay = ((this.attack - note.start) * 1000) / speed;
      if (this.attack >= (this.notes[this.index - 1]?.start ?? 0)) row.onsetMs = Math.round(delay);
    }
    if (previous && gap > 0 && gap <= 0.1) {
      const duration = Math.min(gap, (time - note.start) / speed);
      row.observed += duration;
      if (previous.uncertain) row.uncertain += duration;
      if (previous.voice !== null) row.voiced += duration;
      if (previous.error !== null && previous.time >= note.start) {
        row.judged += duration;
        row.cents += duration * previous.error;
        if (Math.abs(previous.error) <= this.tolerance) row.accurate += duration;
      }
    }
    return { error, onsetMs: row.onsetMs };
  }

  report() {
    const rows = this.rows.map((row) => {
      const duration = (row.end - row.start) / this.config.speed;
      return {
        ...row,
        duration,
        missed: row.observed >= duration * 0.8 && !row.voiced && !row.uncertain,
      };
    });
    return {
      rows,
      unexpected: this.unexpected,
      tolerance: this.tolerance,
      windowMs: this.windowMs,
    };
  }
}
