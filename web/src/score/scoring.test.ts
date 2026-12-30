import { expect, test } from 'vitest';
import { Scoring, overlapping } from './scoring';
import { timeline } from './timeline';
import { importMusicXml } from './musicxml';
import fixture from './fixtures/entries.musicxml?raw';

const notes = timeline(importMusicXml(new TextEncoder().encode(fixture))).events.filter(
  (n) => n.part === 'P1' && n.midi !== null,
);
const config = {
  a4: 442,
  transpose: 3,
  speed: 0.5,
  from: 0,
  to: 10,
  loop: false,
  click: false,
  countIn: false,
  audible: new Set<string>(),
};
const voice = { frequencyHz: 442, stableMidi: 69, centerMidi: 69.1, centerReady: true, clarity: 1 };

test('grades the transposed target by its center, with timing in playback milliseconds', () => {
  const scoring = new Scoring(notes, config, 15);
  scoring.sample(0, null);
  scoring.sample(0.03, { ...voice, centerReady: false });
  expect(scoring.sample(0.04, voice)?.error).toBeCloseTo(10);
  scoring.sample(0.05, voice);
  const row = scoring.report().rows[0];
  expect(row.onsetMs).toBe(60);
  expect(row.accurate).toBeCloseTo(0.02);
  expect(row.judged).toBeCloseTo(0.02);
  expect(scoring.sample(0.06, { ...voice, centerMidi: 71 })?.error).toBeCloseTo(200);
});

test('distinguishes a silent miss from low confidence and missing input', () => {
  for (const frame of [null, { ...voice, clarity: 0.5 }]) {
    const scoring = new Scoring(notes, config, 10);
    for (let i = 0; i < 32; i++) scoring.sample(i * 0.02, frame);
    expect(scoring.report().rows[0].missed).toBe(frame === null);
  }
  const scoring = new Scoring(notes, config, 10);
  scoring.sample(0, null);
  scoring.sample(0.6, null);
  expect(scoring.report().rows[0].missed).toBe(false);
});

test('counts attacks in rests and detects an early entry at the next note', () => {
  const scoring = new Scoring(notes.slice(1), config, 10);
  scoring.sample(0.1, voice);
  scoring.sample(0.2, null);
  const start = notes[1].start;
  const next = { ...voice, stableMidi: 70, centerMidi: 70 };
  scoring.sample(start - 0.03, next);
  scoring.sample(start, next);
  expect(scoring.report().unexpected).toBe(1);
  expect(scoring.report().rows[0].onsetMs).toBe(-60);
});

test('adjacent notes are supported but chords are ambiguous', () => {
  expect(overlapping(notes)).toBe(false);
  expect(overlapping([notes[0], notes[0]])).toBe(true);
});
