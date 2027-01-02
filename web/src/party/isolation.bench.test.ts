import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../settings';
import { hasWasm, loadWasmAnalyzer } from '../test/wasm';
import { analyze } from './capture';
import { classify, type Frame, type Evidence } from './isolation';

const rate = 48000;
const solo = [
  [0.1, 0.02],
  [0.005, 0.2],
];
const calibration = { solo, noise: [0.001, 0.002] };
const cases = [
  { name: 'rest', notes: [0, 440] },
  { name: 'reverse rest', notes: [440, 0] },
  { name: 'moving rest', notes: [0, 440], leakage: 3 },
  { name: 'moving reverse', notes: [440, 0], leakage: 3 },
  { name: 'ordinary', notes: [330, 440] },
  { name: 'wrong note', notes: [392, 440] },
  { name: 'octave', notes: [220, 440] },
  { name: 'unison', notes: [440, 440] },
  { name: 'uneven unison', notes: [330, 330], gains: [0.35, 1] },
  { name: 'moving across room', notes: [0, 392], leakage: 4 },
  { name: 'close', notes: [440, 466] },
  { name: 'quiet', notes: [330, 440], gains: [0.2, 1.5] },
  { name: 'loud neighbor', notes: [330, 440], gains: [1, 2] },
  { name: 'moving duet', notes: [330, 440], leakage: 3 },
  { name: 'silence', notes: [0, 0] },
];

// Independent harmonic sources, scaled to the solo RMS matrix before mixing.
async function simulate({ notes, gains = [1, 1], leakage = 1 }: (typeof cases)[number]) {
  const engines = await Promise.all(notes.map(() => loadWasmAnalyzer(rate)));
  const frames: Frame[] = [];
  const feeds = engines.map((engine, i) =>
    analyze(DEFAULT_SETTINGS, engine, i, rate, (sample) => {
      frames[i] = sample;
    }),
  );
  const batches: Frame[][] = [];
  try {
    for (let start = 0; start < rate * 2; start += 128) {
      feeds.forEach((feed, mic) => {
        const block = new Float32Array(128);
        notes.forEach((hz, singer) => {
          if (!hz) return;
          const rms =
            solo[singer][mic] * gains[singer] * (mic === singer || start < rate ? 1 : leakage);
          for (let i = 0; i < block.length; i++) {
            const phase = (2 * Math.PI * hz * (start + i)) / rate + singer;
            block[i] +=
              (rms * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase))) /
              Math.sqrt(1.3125 / 2);
          }
        });
        const end = start + block.length;
        feed(block, (end * 1000) / rate);
      });
      if ((start + 128) % (rate / 5) === 0) batches.push(frames.slice());
    }
  } finally {
    engines.forEach((engine) => engine.dispose());
  }
  return batches;
}

it.skipIf(!hasWasm)(
  'compares calibrated attribution with independent MPM on identical batches',
  async () => {
    const results = [];
    for (const fixture of cases) {
      const batches = await simulate(fixture);
      for (const calibrated of [false, true]) {
        let falseAttribution = 0,
          missed = 0,
          uncertain = 0,
          errors = 0,
          accepted = 0;
        const first = [0, 0];
        const previous = new Map<number, Evidence>();
        batches.forEach((frames, batch) => {
          const evidence = classify(frames, calibration, previous);
          frames.forEach((sample, i) => {
            const hz = fixture.notes[i];
            const valid = calibrated ? evidence[i] === 'valid' : sample.state === 'voiced';
            if (calibrated ? evidence[i] === 'uncertain' : sample.state === 'uncertain')
              uncertain++;
            if (!valid) {
              if (hz) missed++;
              return;
            }
            if (!hz) {
              falseAttribution++;
              return;
            }
            const error = Math.abs(1200 * Math.log2(sample.frequency / hz));
            if (error > 50) falseAttribution++;
            errors += error;
            accepted++;
            first[i] ||= (batch + 1) * 200;
          });
        });
        results.push({
          name: fixture.name,
          calibrated,
          falseAttribution,
          missed,
          uncertain,
          accepted,
          cents: accepted ? errors / accepted : 0,
          first,
        });
      }
    }
    console.table(results);
    const isolated = results.filter((row) => row.calibrated);
    expect(isolated.filter((row) => row.falseAttribution > 0)).toEqual([]);
    expect(
      isolated
        .filter((row) =>
          ['ordinary', 'wrong note', 'octave', 'unison', 'close', 'loud neighbor'].includes(
            row.name,
          ),
        )
        .every((row) => row.accepted === 20 && row.cents < 3),
    ).toBe(true);
  },
);
