import { describe, expect, it } from 'vitest';
import { compileScore, toTicks, ticksPerQuarter as q, type Score } from './model';

function score(): Score {
  const note = { part: 'P1', voice: '1', staff: 1, midi: 67, onset: 0, duration: q };
  return {
    version: 1,
    title: 'Test',
    parts: [{ id: 'P1', name: 'Upper' }],
    measures: [
      {
        number: '1',
        duration: q,
        attributes: [],
        tempi: [{ onset: 0, quarterBpm: 90 }],
        events: [
          { ...note, id: 'a', tieStart: true },
          { ...note, id: 'b', voice: '2' },
        ],
      },
      {
        number: '2',
        duration: q,
        attributes: [],
        tempi: [],
        events: [{ ...note, id: 'c', tieStop: true }],
      },
    ],
  };
}

describe('score timing', () => {
  it('converts divisions exactly and rejects unrepresentable durations', () => {
    expect(toTicks(2, 3)).toBe((q * 2) / 3);
    expect(() => toTicks(1, 11)).toThrow();
    expect(() => toTicks(1, 0)).toThrow();
  });

  it('keeps written IDs through ties and repeats without joining another voice', () => {
    const input = score();
    input.measures[1].repeatCount = 2;
    const timeline = compileScore(input);
    expect(timeline.events.map((e) => [e.writtenIds, e.onset, e.duration])).toEqual([
      [['a', 'c'], 0, 2 * q],
      [['b'], 0, q],
      [['a', 'c'], 2 * q, 2 * q],
      [['b'], 2 * q, q],
    ]);
    expect(timeline.tempi.map((t) => t.onset)).toEqual([0, 2 * q]);
    expect(timeline.duration).toBe(4 * q);
  });

  it('rejects broken ties and excessive expansion', () => {
    const input = score();
    input.measures[1].events[0].voice = '2';
    expect(() => compileScore(input)).toThrow('Broken tie');
    input.measures[1].repeatCount = 1e9;
    expect(() => compileScore(input)).toThrow('repeat');
  });

  it('rejects duplicate IDs, missing parts and invalid pitches', () => {
    const input = score();
    const event = input.measures[0].events[1];
    event.id = 'a';
    expect(() => compileScore(input)).toThrow();
    event.id = 'b';
    event.part = 'P2';
    expect(() => compileScore(input)).toThrow();
    event.part = 'P1';
    event.midi = NaN;
    expect(() => compileScore(input)).toThrow();
  });
});
