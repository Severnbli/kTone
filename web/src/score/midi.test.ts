import { expect, test } from 'vitest';
import { importMidi } from './midi';
import { timeline } from './timeline';

function midi(...tracks: number[][]) {
  const bytes = [
    77,
    84,
    104,
    100,
    0,
    0,
    0,
    6,
    0,
    Math.min(1, tracks.length - 1),
    0,
    tracks.length,
    0,
    96,
  ];
  for (const track of tracks)
    bytes.push(77, 84, 114, 107, 0, 0, 0, track.length + 4, ...track, 0, 255, 47, 0);
  return Uint8Array.from(bytes);
}

test('type 0 separates channels and handles chords, running status and velocity zero', () => {
  const score = importMidi(
    midi([0, 144, 60, 90, 0, 64, 80, 0, 145, 67, 80, 96, 67, 0, 0, 128, 60, 0, 0, 64, 0]),
  );
  expect(score.parts.map((p) => p.channel)).toEqual([1, 2]);
  expect(timeline(score).events.map((n) => [n.midi, n.start, n.end])).toEqual([
    [67, 0, 0.5],
    [60, 0, 0.5],
    [64, 0, 0.5],
  ]);
});

test('type 1 uses conductor tempo and meter and joins notes across bars', () => {
  const conductor = [0, 255, 88, 4, 3, 2, 24, 8, 96, 255, 81, 3, 15, 66, 64];
  const score = importMidi(
    midi(conductor, [0, 144, 60, 90, 131, 0, 128, 60, 0], [96, 144, 72, 80, 96, 72, 0]),
  );
  expect(score.measures).toHaveLength(2);
  expect(score.parts.map((p) => p.id)).toEqual(['2 / 1', '3 / 1']);
  expect(timeline(score).events.map((n) => [n.start, n.end])).toEqual([
    [0, 3.5],
    [0.5, 1.5],
  ]);
});

test('rejects malformed or ambiguous tracks and oversized timelines', () => {
  for (const track of [
    [0, 60, 40],
    [0, 144, 60, 1],
    [0, 128, 60, 0],
    [0, 144, 60, 1, 1, 60, 1],
    [128, 128, 128, 128, 0],
    [0, 144, 60, 1, 255, 255, 255, 127, 60, 0],
    [0, 224, 1, 1],
  ]) {
    expect(() => importMidi(midi(track))).toThrow();
  }
  expect(() => importMidi(midi([]).slice(0, -1))).toThrow();
});
