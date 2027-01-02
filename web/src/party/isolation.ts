import type { Sample } from './pitch';

export type Frame = Sample & { clipped?: boolean };
export type Calibration = { noise: number[]; solo: number[][] };
export type Evidence = 'valid' | 'silent' | 'uncertain' | 'bleed';

function aligned(frames: Frame[], count: number) {
  return (
    frames.length === count &&
    Math.max(...frames.map((s) => s.at)) - Math.min(...frames.map((s) => s.at)) <= 60
  );
}

// Each row contains the RMS at every microphone during one singer's solo.
function measure(batches: Frame[][], singer: number, noise: number[]) {
  if (batches.length < 8 || batches.some((row) => row.some((s) => s.clipped))) return;
  if (singer < 0 && batches.some((row) => row.some((s) => s.state === 'voiced'))) return;
  if (singer >= 0 && batches.filter((row) => row[singer].state === 'voiced').length < 6) return;
  const levels = batches[0].map((_, i) => {
    const values = batches.map((row) => row[i].level).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  });
  if (
    singer < 0 &&
    levels.some(
      (level, i) => batches.filter((row) => row[i].level <= Math.max(0.002, 2 * level)).length < 8,
    )
  )
    return;
  if (singer >= 0) {
    const own = levels[singer];
    if (own < Math.max(0.005, 4 * noise[singer])) return;
    if (
      batches.filter((row) => row[singer].level > own / 2 && row[singer].level < own * 2).length < 8
    )
      return;
  }
  return levels;
}

export type Session = Calibration & {
  batches?: Frame[][];
  failed?: boolean;
};

// Use ten 200 ms observations. Missing or skewed frames consume time but never
// contribute to a measurement. A failed stage leaves earlier solos intact.
export function record(session: Session, count: number, frames: Frame[]): Session {
  const { batches } = session;
  if (!batches) return session;
  batches.push(aligned(frames, count) ? frames.sort((a, b) => a.input - b.input) : []);
  if (batches.length < 10) return session;
  const rows = batches.filter((row) => row.length === count);
  const levels = measure(rows, session.noise.length ? session.solo.length : -1, session.noise);
  if (!levels) return { ...session, batches: undefined, failed: true };
  if (!session.noise.length) return { noise: levels, solo: [] };
  return { noise: session.noise, solo: [...session.solo, levels] };
}

export function isolation({ noise, solo }: Calibration, input: number) {
  const own = solo[input][input];
  const interference = Math.max(
    noise[input],
    ...solo.map((row, i) => (i === input ? 0 : row[input])),
  );
  return 20 * Math.log10(own / Math.max(interference, 0.000001));
}

export function classify(frames: Frame[], calibration: Calibration): Evidence[] {
  const { noise, solo } = calibration;
  const synchronized = aligned(frames, noise.length);
  return frames.map((s) => {
    if (s.clipped) return 'uncertain';
    if (s.state === 'silent') return 'silent';
    const i = s.input;
    if (!synchronized || s.state !== 'voiced' || s.level < 3 * noise[i]) return 'uncertain';
    let evidence: Evidence = 'valid';
    for (const other of frames) {
      const j = other.input;
      if (j === i || other.state === 'silent') continue;
      if (other.clipped) return 'uncertain';
      const predicted = (other.level * solo[j][i]) / solo[j][j];
      const interval =
        other.state === 'voiced'
          ? Math.abs(1200 * Math.log2(s.frequency / other.frequency))
          : Infinity;
      if (
        interval < 80 &&
        s.level <= predicted * 1.5 &&
        other.level > (2 * s.level * solo[i][j]) / solo[i][i]
      )
        return 'bleed';
      if (s.level <= predicted * 2 || (interval < 80 && isolation(calibration, i) < 8))
        evidence = 'uncertain';
    }
    return evidence;
  });
}

// Remote devices have independent gains. Coincident pitches alone cannot
// distinguish a shared source from unison, so withhold the grade on both.
export function checkPeers(sample: Sample, peers: Sample[]): Sample {
  if (sample.state !== 'voiced') return sample;
  const conflict = peers.some(
    (other) =>
      other.state === 'voiced' &&
      Math.abs(other.at - sample.at) <= 200 &&
      Math.abs(1200 * Math.log2(sample.frequency / other.frequency)) < 80,
  );
  return conflict ? { ...sample, state: 'uncertain', frequency: 0 } : sample;
}
