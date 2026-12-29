import { afterEach, describe, expect, it, vi } from 'vitest';
import { MicError, type MicSession, type StartMic } from '../audio/mic';
import { createMockAnalyzer } from '../engine/mock';
import { midiToHz } from '../music/theory';
import { fakeMic, flush, SR } from '../test/fakes';
import { playReference, playTake, recordTake } from './audio';
import { PHRASE_DURATION, PHRASE_NOTES } from './exercise';

afterEach(() => vi.unstubAllGlobals());

describe('phrase recording', () => {
  it('skips the lead-in, caps PCM at the phrase length and plots both pitch and silence on its sample clock', async () => {
    const mic = fakeMic();
    const onReady = vi.fn();
    const onStart = vi.fn();
    const result = recordTake(
      { startMic: mic.startMic, a4Hz: 442, leadIn: 0.5, deviceId: 'usb', onReady, onStart },
      new AbortController().signal,
    );
    await flush();
    expect(onReady).toHaveBeenCalledOnce();
    expect(onStart).not.toHaveBeenCalled();
    expect(mic.startMic.mock.calls[0][1]?.deviceId).toBe('usb');
    const [send] = mic.startMic.mock.calls[0];
    const lead = Math.round(0.5 * SR);
    const tone = Float32Array.from(
      { length: SR },
      (_, i) => 0.35 * Math.sin((2 * Math.PI * 442 * i) / SR),
    );
    const combined = new Float32Array(lead + tone.length);
    combined.fill(0.7, 0, lead);
    combined.set(tone, lead);
    send(combined);
    combined.fill(0); // The worklet recycles this buffer after delivering it.
    expect(onStart).toHaveBeenCalledOnce();
    send(new Float32Array(SR * 3));
    const take = await result;
    expect(mic.stop).toHaveBeenCalledOnce();
    expect(take.sampleRate).toBe(SR);
    expect(take.samples.length).toBe(Math.round(SR * PHRASE_DURATION));
    expect(take.samples.slice(0, SR)).toEqual(tone);
    expect(take.samples.subarray(SR).every((v) => v === 0)).toBe(true);
    expect(take.points[0].time).toBeCloseTo(1024 / SR);
    expect(take.points[1].time - take.points[0].time).toBeCloseTo(512 / SR);
    expect(take.points.find((p) => p.time > 0.5)?.midi).toBeCloseTo(69, 1);
    expect(take.points.filter((p) => p.time > 1.2).every((p) => p.midi === null)).toBe(true);
  });

  it('stops a late microphone grant after cancellation without starting a take', async () => {
    let grant!: (session: MicSession) => void;
    const open: StartMic = () =>
      new Promise((resolve) => {
        grant = resolve;
      });
    const stop = vi.fn(async () => undefined);
    const onStart = vi.fn();
    const controller = new AbortController();
    const recording = recordTake({ startMic: open, onStart, a4Hz: 440 }, controller.signal);
    controller.abort();
    await expect(recording).rejects.toMatchObject({ name: 'AbortError' });
    grant({ state: 'running', sampleRate: SR, resume: async () => true, stop });
    await flush();
    expect(stop).toHaveBeenCalledOnce();
    expect(onStart).not.toHaveBeenCalled();
  });

  it('propagates denied permission, and releases an interrupted or cancelled capture', async () => {
    const deny: StartMic = async () => {
      throw new MicError('denied');
    };
    await expect(
      recordTake({ a4Hz: 440, startMic: deny }, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'denied' });
    for (const interrupt of [true, false]) {
      const mic = fakeMic();
      const onStart = vi.fn();
      const controller = new AbortController();
      const recording = recordTake(
        { a4Hz: 440, startMic: mic.startMic, onStart },
        controller.signal,
      );
      await flush();
      expect(onStart).toHaveBeenCalledOnce();
      if (interrupt) mic.setState('ended');
      else controller.abort();
      await expect(recording).rejects.toMatchObject(
        interrupt ? { code: 'error' } : { name: 'AbortError' },
      );
      expect(mic.stop).toHaveBeenCalledOnce();
    }
  });

  it('disposes an analyzer that loads after the practice screen closes', async () => {
    const mic = fakeMic();
    const analyzer = await createMockAnalyzer(SR);
    const dispose = vi.spyOn(analyzer, 'dispose');
    let ready!: () => void;
    const factory = vi.fn(
      () =>
        new Promise<typeof analyzer>((resolve) => {
          ready = () => resolve(analyzer);
        }),
    );
    const controller = new AbortController();
    const recording = recordTake({ a4Hz: 440, startMic: mic.startMic, factory }, controller.signal);
    await flush();
    mic.startMic.mock.calls[0][0](new Float32Array(Math.round(SR * PHRASE_DURATION)));
    await flush();
    expect(factory).toHaveBeenCalledOnce();
    controller.abort();
    ready();
    await expect(recording).rejects.toMatchObject({ name: 'AbortError' });
    expect(dispose).toHaveBeenCalledOnce();
  });
});

class PlaybackContext {
  sampleRate = 44100;
  state = 'running';
  destination = {};
  close = vi.fn(async () => {
    this.state = 'closed';
  });
  buffer = new Float32Array();
  source = {
    buffer: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    onended: () => {},
  };
  createBufferSource() {
    return this.source;
  }
  createBuffer = vi.fn((_channels: number, size: number, sampleRate: number) => {
    this.buffer = new Float32Array(size);
    return { sampleRate, getChannelData: () => this.buffer };
  });
}

function output() {
  const ctx = new PlaybackContext();
  vi.stubGlobal(
    'AudioContext',
    vi.fn(() => ctx),
  );
  return ctx;
}

describe('phrase playback', () => {
  it('plays the four target pitches in order at the selected A4 and ends naturally', async () => {
    const ctx = output();
    const onStart = vi.fn(() => expect(ctx.source.start).toHaveBeenCalledOnce());
    const playback = playReference(442, new AbortController().signal, onStart);
    expect(onStart).not.toHaveBeenCalled();
    await flush();
    expect(onStart).toHaveBeenCalledOnce();
    expect(ctx.source.start).toHaveBeenCalledOnce();
    expect(PHRASE_NOTES.map((note) => note.midi)).toEqual([62, 65, 64, 62]);
    expect(ctx.buffer.length).toBe(Math.round(PHRASE_DURATION * ctx.sampleRate));
    for (const note of PHRASE_NOTES) {
      const start = Math.round(note.start * ctx.sampleRate);
      const length = Math.round(note.duration * ctx.sampleRate);
      const wave = ctx.buffer.subarray(start, start + length);
      const crossings = wave.filter((value, i) => i > 0 && value > 0 && wave[i - 1] <= 0).length;
      expect(Math.abs(crossings / note.duration - midiToHz(note.midi, 442))).toBeLessThan(1.3);
      expect(Math.abs(wave[0])).toBe(0);
      expect(Math.abs(wave[wave.length - 1])).toBe(0);
    }
    ctx.source.onended();
    await playback;
    expect(ctx.close).toHaveBeenCalledOnce();
  });

  it('replays the captured PCM at its own rate and releases audio on abort', async () => {
    const ctx = output();
    const controller = new AbortController();
    const samples = Float32Array.of(0, 0.3, -0.2, 0);
    const playback = playTake({ samples, sampleRate: SR, points: [] }, controller.signal);
    await flush();
    expect(ctx.createBuffer).toHaveBeenCalledWith(1, samples.length, SR);
    expect(ctx.buffer).toEqual(samples);
    controller.abort();
    await expect(playback).rejects.toMatchObject({ name: 'AbortError' });
    expect(ctx.source.disconnect).toHaveBeenCalledOnce();
    expect(ctx.close).toHaveBeenCalledOnce();
    await expect(playReference(440, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(ctx.source.start).toHaveBeenCalledTimes(1);
  });
});
