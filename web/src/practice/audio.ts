import { resumeContext } from '../audio/lifecycle';
import { MicError, startMic, type MicSession, type StartMic } from '../audio/mic';
import { createAnalyzer, type AnalyzerFactory } from '../engine';
import { DEFAULT_KEY } from '../music/keys';
import { PHRASE_DURATION, renderReference } from './exercise';

export interface Take {
  samples: Float32Array;
  sampleRate: number;
  /** Frame centers in seconds. A null pitch leaves a gap for silence or noise. */
  points: { time: number; midi: number | null }[];
}

interface RecordingOptions {
  a4Hz: number;
  deviceId?: string;
  lowRange?: boolean;
  /** Seconds to wait after the mic opens. These samples are discarded. */
  leadIn?: number;
  onReady?: () => void;
  onStart?: () => void;
  onCaptured?: () => void;
  startMic?: StartMic;
  factory?: AnalyzerFactory;
}

const cancelled = () => new DOMException('Practice cancelled', 'AbortError');
const MAX_LEAD_IN = 3;

function capture(options: RecordingOptions, signal: AbortSignal): Promise<Omit<Take, 'points'>> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(cancelled());
    let mic: MicSession;
    let samples: Float32Array;
    let skip = 0;
    let written = 0;
    let finished = false;
    let watchdog: ReturnType<typeof setTimeout>;
    const abort = () => finish(cancelled());

    function finish(error?: unknown) {
      if (finished) return;
      finished = true;
      clearTimeout(watchdog);
      signal.removeEventListener('abort', abort);
      // stop() shuts off the tracks before its first await.
      Promise.resolve(mic?.stop()).then(() => {
        if (error !== undefined) reject(error);
        else resolve({ samples, sampleRate: mic.sampleRate });
      }, reject);
    }

    function copyBlock(block: Float32Array) {
      if (finished || !samples) return;
      const offset = Math.min(skip, block.length);
      if (skip > 0) {
        skip -= offset;
        if (skip === 0) options.onStart?.();
      }
      const count = Math.min(block.length - offset, samples.length - written);
      // The worklet reuses or transfers the block immediately after this call.
      samples.set(block.subarray(offset, offset + count), written);
      written += count;
      if (written === samples.length) finish();
    }

    signal.addEventListener('abort', abort, { once: true });
    const open = options.startMic ?? startMic;
    open(copyBlock, {
      deviceId: options.deviceId,
      signal,
      onStateChange: (state) => {
        if (state !== 'running') finish(new MicError('error'));
      },
    })
      .then(async (session) => {
        if (finished) return session.stop();
        mic = session;
        if (mic.state !== 'running') throw new MicError('error');
        const lead = Math.min(MAX_LEAD_IN, Math.max(0, options.leadIn ?? 0));
        skip = Math.round(lead * mic.sampleRate);
        samples = new Float32Array(Math.round(PHRASE_DURATION * mic.sampleRate));
        // Some devices silently stop supplying worklet blocks after interruption.
        watchdog = setTimeout(
          () => finish(new MicError('error')),
          (lead + PHRASE_DURATION + 3) * 1000,
        );
        options.onReady?.();
        if (!finished && skip === 0) options.onStart?.();
      })
      .catch(finish);
  });
}

export async function recordTake(options: RecordingOptions, signal: AbortSignal): Promise<Take> {
  const { samples, sampleRate } = await capture(options, signal);
  if (signal.aborted) throw cancelled();
  options.onCaptured?.();
  const factory = options.factory ?? createAnalyzer;
  const analyzer = await factory(sampleRate, { lowRange: options.lowRange });
  try {
    if (signal.aborted) throw cancelled();
    analyzer.configure({ key: DEFAULT_KEY, clef: 'treble', a4Hz: options.a4Hz });
    const points: Take['points'] = [];
    const { frameSize, hopSize } = analyzer;
    for (let i = 0; i + frameSize <= samples.length; i += hopSize) {
      const frame = analyzer.process(samples.subarray(i, i + frameSize));
      points.push({ time: (i + frameSize / 2) / sampleRate, midi: frame?.midi ?? null });
      // Yield between batches so leaving practice can cancel a slow device's analysis.
      if (points.length % 32 === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (signal.aborted) throw cancelled();
      }
    }
    return { samples, sampleRate, points };
  } finally {
    analyzer.dispose();
  }
}

async function playBuffer(
  makeBuffer: (ctx: AudioContext) => AudioBuffer,
  signal: AbortSignal,
  onStart?: () => void,
) {
  if (signal.aborted) throw cancelled();
  const ctx = new AudioContext();
  let source: AudioBufferSourceNode | undefined;
  let abort: (() => void) | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      abort = () => reject(cancelled());
      signal.addEventListener('abort', abort, { once: true });
      resumeContext(ctx)
        .then((running) => {
          if (signal.aborted) return;
          if (!running) throw new Error('Audio output unavailable');
          source = ctx.createBufferSource();
          source.buffer = makeBuffer(ctx);
          source.connect(ctx.destination);
          source.onended = () => resolve();
          ctx.onstatechange = () => {
            if (ctx.state !== 'running') reject(new Error('Audio output interrupted'));
          };
          source.start();
          onStart?.();
        })
        .catch(reject);
    });
  } finally {
    if (abort) signal.removeEventListener('abort', abort);
    ctx.onstatechange = null;
    if (source) {
      source.onended = null;
      source.disconnect();
    }
    await ctx.close().catch(() => undefined);
  }
}

export function playReference(
  a4Hz: number,
  signal: AbortSignal,
  onStart?: () => void,
): Promise<void> {
  return playBuffer(
    (ctx) => {
      const buffer = ctx.createBuffer(
        1,
        Math.round(PHRASE_DURATION * ctx.sampleRate),
        ctx.sampleRate,
      );
      renderReference(buffer.getChannelData(0), ctx.sampleRate, a4Hz);
      return buffer;
    },
    signal,
    onStart,
  );
}

export function playTake(take: Take, signal: AbortSignal, onStart?: () => void): Promise<void> {
  return playBuffer(
    (ctx) => {
      const buffer = ctx.createBuffer(1, take.samples.length, take.sampleRate);
      buffer.getChannelData(0).set(take.samples);
      return buffer;
    },
    signal,
    onStart,
  );
}
