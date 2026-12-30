import { expect, it } from 'vitest';
import { createAnalyzer } from '../engine';
import { DEFAULT_SETTINGS } from '../settings';
import { analyze } from './capture';
import type { Sample } from './pitch';

it('keeps independent pitch centers and timestamps for two inputs', async () => {
  const outputs: Sample[] = [];
  const rate = 48000;
  const inputs = await Promise.all(
    [440, 330].map(async (_, i) =>
      analyze(DEFAULT_SETTINGS, await createAnalyzer(rate), i, rate, (s) => (outputs[i] = s)),
    ),
  );
  for (let j = 0; j < 90; j++) {
    inputs.forEach((process, i) => {
      const data = Float32Array.from(
        { length: 512 },
        (_, k) => 0.3 * Math.sin((2 * Math.PI * (i ? 330 : 440) * (j * 512 + k)) / rate),
      );
      process(data, ((j + 1) * 512000) / rate + i * 10);
    });
  }
  expect(outputs[0].frequency).toBeCloseTo(440, 0);
  expect(outputs[1].frequency).toBeCloseTo(330, 0);
  expect(outputs[1].at - outputs[0].at).toBeCloseTo(10);
});
