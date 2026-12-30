import type { Score } from '../score/model.ts';

export type Sample = {
  input: number;
  at: number;
  frequency: number;
  level: number;
  clarity: number;
  state: 'silent' | 'uncertain' | 'voiced';
  part: string;
};

export function validSamples(samples: Sample[], score?: Score) {
  if (!Array.isArray(samples) || samples.length > 4) return false;
  const inputs = new Set<number>();
  for (const sample of samples) {
    if (!sample || typeof sample !== 'object' || Object.keys(sample).length !== 7) return false;
    const { input, at, level, clarity, state, frequency, part } = sample;
    if (
      !Number.isInteger(input) ||
      input < 0 ||
      input > 3 ||
      inputs.has(input) ||
      !Number.isFinite(at) ||
      !Number.isFinite(level) ||
      level < 0 ||
      level > 2 ||
      !Number.isFinite(clarity) ||
      clarity < 0 ||
      clarity > 1 ||
      !['silent', 'uncertain', 'voiced'].includes(state) ||
      (state === 'voiced'
        ? !Number.isFinite(frequency) || frequency < 30 || frequency > 2200
        : frequency !== 0) ||
      (part !== '' && !score?.parts.some((p) => p.id === part))
    )
      return false;
    inputs.add(input);
  }
  return true;
}
