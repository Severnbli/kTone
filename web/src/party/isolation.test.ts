import { expect, it } from 'vitest';
import { checkPeers, classify, isolation, record, type Frame, type Session } from './isolation';

function frame(input: number, level: number, frequency = 440): Frame {
  return { input, level, frequency, state: 'voiced', part: '', clarity: 0.9, at: 100 };
}

const calibration = {
  noise: [0.001, 0.002],
  solo: [
    [0.1, 0.02],
    [0.005, 0.2],
  ],
};

it('measures each microphone relative to its own gain', () => {
  expect(isolation(calibration, 0)).toBeCloseTo(26, 0);
  expect(isolation(calibration, 1)).toBeCloseTo(20, 0);
  const rows = Array.from({ length: 10 }, () => [frame(0, 0.1), frame(1, 0.02)]);
  const finish = (noise: number[]) =>
    rows.reduce((session, row) => record(session, 2, row), {
      noise,
      solo: [],
      batches: [],
    } as Session);
  expect(finish(calibration.noise).solo).toEqual([[0.1, 0.02]]);
  expect(finish([]).failed).toBe(true);
  rows[0][0].clipped = true;
  expect(finish(calibration.noise).failed).toBe(true);
});

it('rejects a matching leaked pitch in either direction and preserves independent wrong notes', () => {
  expect(classify([frame(0, 0.1), frame(1, 0.02)], calibration)).toEqual(['valid', 'bleed']);
  expect(classify([frame(0, 0.005), frame(1, 0.2)], calibration)).toEqual(['bleed', 'valid']);
  expect(classify([frame(0, 0.1, 330), frame(1, 0.2)], calibration)).toEqual(['valid', 'valid']);
  expect(classify([frame(0, 0.1), frame(1, 0.2)], calibration)).toEqual(['valid', 'valid']);
});

it('withholds grades for missing, misaligned and ambiguous evidence', () => {
  expect(classify([frame(0, 0.1)], calibration)).toEqual(['uncertain']);
  expect(classify([frame(0, 0.1), { ...frame(1, 0.2), at: 170 }], calibration)).toEqual([
    'uncertain',
    'uncertain',
  ]);
  expect(classify([frame(0, 0.1), frame(1, 0.035)], calibration)).toEqual(['valid', 'uncertain']);
  expect(classify([frame(0, 0.1), frame(1, 0.02, 880)], calibration)).toEqual([
    'valid',
    'uncertain',
  ]);
});

it('does not compare device gains or treat old peer samples as simultaneous', () => {
  const own = frame(0, 0.1);
  expect(checkPeers(own, [frame(0, 0.001)]).state).toBe('uncertain');
  expect(checkPeers(own, [{ ...frame(0, 0.1), at: 301 }])).toBe(own);
  expect(checkPeers(own, [frame(0, 0.1, 330)])).toBe(own);
});

it('rejects unstable levels and incomplete calibration windows', () => {
  const start = () => ({ noise: calibration.noise, solo: [], batches: [] }) as Session;
  const rows = Array.from({ length: 10 }, (_, i) => [frame(0, i < 3 ? 0.01 : 0.1), frame(1, 0.02)]);
  expect(rows.reduce((state, row) => record(state, 2, row), start()).failed).toBe(true);
  expect(rows.reduce((state, row) => record(state, 2, row.slice(0, 1)), start()).failed).toBe(true);
});

it('withholds a weak common fundamental and waits one batch before restoring a grade', () => {
  const previous = new Map();
  const neighbor = frame(1, 0.3);
  expect(classify([frame(0, 0.021, 110), neighbor], calibration, previous)).toEqual([
    'uncertain',
    'valid',
  ]);
  const recovered = [frame(0, 0.1, 330), neighbor];
  expect(classify(recovered, calibration, previous)).toEqual(['uncertain', 'valid']);
  expect(classify(recovered, calibration, previous)).toEqual(['valid', 'valid']);
});
