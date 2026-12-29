import { midiToHz } from '../music/theory';

const NOTE_DURATION = 0.8;

/** Times are in seconds from the start of both the exercise and the take. */
export const PHRASE_NOTES = [62, 65, 64, 62].map((midi, i) => ({
  midi,
  start: i * NOTE_DURATION,
  duration: NOTE_DURATION,
}));
export const PHRASE_DURATION = PHRASE_NOTES.length * NOTE_DURATION;

/** Render the same four notes shown on the chart. Fade each note at both ends. */
export function renderReference(samples: Float32Array, sampleRate: number, a4Hz: number): void {
  for (const note of PHRASE_NOTES) {
    const first = Math.round(note.start * sampleRate);
    const end = Math.min(samples.length, Math.round((note.start + note.duration) * sampleRate));
    const hz = midiToHz(note.midi, a4Hz);
    for (let i = first; i < end; i++) {
      const t = (i - first) / sampleRate;
      const remaining = (end - 1 - i) / sampleRate;
      const envelope = Math.min(1, t / 0.015, remaining / 0.045);
      samples[i] = 0.28 * envelope * Math.sin(2 * Math.PI * hz * t);
    }
  }
}
