import { FrameScheduler } from '../audio/frameScheduler';
import { micConstraints, WORKLET_URL } from '../audio/mic';
import { createAnalyzer } from '../engine';
import type { Settings } from '../settings';

import type { Sample } from './pitch';

export function analyze(
  settings: Settings,
  analyzer: Awaited<ReturnType<typeof createAnalyzer>>,
  input: number,
  rate: number,
  emit: (sample: Sample, clipped?: boolean) => void,
) {
  analyzer.configure(settings);
  let at = 0;
  const scheduler = new FrameScheduler(analyzer.frameSize, analyzer.hopSize, (frame) => {
    const pitch = analyzer.process(frame);
    const level = Math.sqrt(frame.reduce((sum, value) => sum + value * value, 0) / frame.length);
    const frequency = pitch ? settings.a4Hz * 2 ** ((pitch.centerMidi - 69) / 12) : 0;
    const voiced =
      pitch && pitch.clarity >= 0.8 && pitch.centerReady && frequency >= 30 && frequency <= 2200;
    emit(
      {
        input,
        at: at - (500 * frame.length) / rate,
        level: Math.min(2, level),
        clarity: Math.min(1, pitch?.clarity ?? 0),
        state: voiced ? 'voiced' : level < analyzer.gate ? 'silent' : 'uncertain',
        frequency: voiced ? frequency : 0,
        part: '',
      },
      frame.some((value) => Math.abs(value) >= 0.99),
    );
  });
  return (block: Float32Array, end: number) => {
    at = end;
    scheduler.push(block);
  };
}

export async function capture(
  settings: Settings,
  device: string,
  channels: number,
  first: number,
  signal: AbortSignal,
  emit: (sample: Sample, clipped?: boolean) => void,
  failed: () => void,
) {
  signal.throwIfAborted();
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const close = () => {
    void ctx.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  try {
    await ctx.resume();
    signal.throwIfAborted();
    const constraints = micConstraints(device);
    if (channels > 1)
      (constraints.audio as MediaTrackConstraints).channelCount = { exact: channels };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    const stop = () => stream.getTracks().forEach((t) => t.stop());
    if (signal.aborted) stop();
    signal.throwIfAborted();
    signal.addEventListener('abort', stop, { once: true });
    const track = stream.getAudioTracks()[0];
    const applied: MediaTrackSettings & { latency?: number } = track.getSettings();
    if (
      (device && applied.deviceId !== device) ||
      (channels > 1 && applied.channelCount !== channels) ||
      applied.autoGainControl ||
      applied.echoCancellation ||
      applied.noiseSuppression
    )
      throw new Error('Unsupported input settings');
    ctx.onstatechange = () => {
      if (ctx.state !== 'running' && !signal.aborted) failed();
    };
    if (track.readyState !== 'live' || track.muted) throw new Error('Unavailable input');
    track.onended = failed;
    track.onmute = failed;
    await ctx.audioWorklet.addModule(WORKLET_URL);
    signal.throwIfAborted();
    const source = ctx.createMediaStreamSource(stream);
    const splitter = ctx.createChannelSplitter(channels);
    source.connect(splitter);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    mute.connect(ctx.destination);
    for (let channel = 0; channel < channels; channel++) {
      const analyzer = await createAnalyzer(ctx.sampleRate, { lowRange: settings.lowRange });
      if (signal.aborted) analyzer.dispose();
      signal.throwIfAborted();
      signal.addEventListener('abort', () => analyzer.dispose(), { once: true });
      const process = analyze(settings, analyzer, first + channel, ctx.sampleRate, emit);
      const node = new AudioWorkletNode(ctx, 'ktone-capture', {
        channelCount: 1,
        channelCountMode: 'explicit',
        outputChannelCount: [1],
        processorOptions: { timed: true },
      });
      node.port.onmessage = ({ data }) => {
        if (signal.aborted) return;
        const { block, end } = data;
        process(block, performance.now() + (end - ctx.currentTime - (applied.latency ?? 0)) * 1000);
        node.port.postMessage(block, [block.buffer]);
      };
      splitter.connect(node, channel);
      node.connect(mute);
    }
    return applied.deviceId;
  } catch (error) {
    if (!signal.aborted) failed();
    throw error;
  }
}
