// Glue between the microphone, the analyzer and the PitchStore. Everything
// runs on the main thread: worklet blocks arrive as messages, the scheduler
// assembles 2048-sample frames every 512 samples, `analyzer.process` runs
// synchronously, and the result lands in the store.
//
// Lifecycle rules (see docs/decisions.md):
// - mic track ended -> stop, status `idle`, stopReason `ended`;
// - mic suspended -> status `suspended`; one automatic resume attempt while the
//   page is visible (now, or when it becomes visible); otherwise the UI offers
//   `resume()` from a user gesture, which restarts the mic if resuming fails;
// - page hidden for BACKGROUND_STOP_MS -> stop, stopReason `background`;
// - input device changed while active -> the mic session is restarted on it;
// - low range switched while active -> the session is restarted with an
//   analyzer built for the selected range.

import type { Analyzer, AnalyzerFactory, AnalyzerSettings } from '../engine/types';
import type { DebugStats } from './debugStats';
import { FrameScheduler } from './frameScheduler';
import type { LevelStore } from './level';
import { documentVisibility, watchVisibility, type PageVisibility } from './lifecycle';
import type { MicSession, MicState, StartMic } from './mic';
import type { PitchStore } from './pitchStore';

export interface EngineDeps {
  factory: AnalyzerFactory;
  startMic: StartMic;
  now: () => number;
  /** Defaults to `document` visibility. */
  visibility?: PageVisibility;
  /** Defaults to BACKGROUND_STOP_MS. */
  backgroundStopMs?: number;
  /** Reports a sustained switch suggestion, or zero when it clears. */
  onRangeHint?: (direction: number) => void;
  /** Receives the input level of every analysis frame, pitched or not. */
  levels?: LevelStore;
  /** Receives per-frame analysis times and scheduler drops (the `?debug` overlay). */
  debug?: DebugStats;
}

export type EngineStatus = 'idle' | 'running' | 'suspended';
/** Why the engine last went idle: by the user, because the mic ended, or in the background. */
export type StopReason = 'user' | 'ended' | 'background';

export interface EngineState {
  status: EngineStatus;
  /** Set when status is `idle`; null before the first start and while active. */
  stopReason: StopReason | null;
}

export class PitchEngine {
  private analyzer: Analyzer | null = null;
  private mic: MicSession | null = null;
  private opening: AbortController | null = null;
  private settings: AnalyzerSettings | null = null;
  private drone: { hz: number | null; filter: boolean } = { hz: null, filter: true };
  private generation = 0;
  private current: EngineState = { status: 'idle', stopReason: null };
  private readonly listeners = new Set<(state: EngineState) => void>();
  private unwatch: (() => void) | null = null;
  private resuming: MicSession | null = null;
  private deviceId = '';
  private lowRange = false;

  constructor(
    private readonly store: PitchStore,
    private readonly deps: EngineDeps,
  ) {}

  get running(): boolean {
    return this.analyzer !== null;
  }

  get state(): EngineState {
    return this.current;
  }

  /** Called after every state change. Returns an unsubscribe. */
  subscribe(listener: (state: EngineState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Must be called from a user gesture. Throws MicError or engine errors. */
  async start(settings: AnalyzerSettings): Promise<void> {
    if (this.opening || this.mic) return;
    const gen = ++this.generation;
    const opening = new AbortController();
    this.opening = opening;
    this.settings = settings;
    const deviceId = this.deviceId;
    const lowRange = this.lowRange;
    try {
      let scheduler: FrameScheduler | null = null;
      const mic = await this.deps.startMic(
        (block) => {
          if (gen === this.generation) scheduler?.push(block);
        },
        {
          onStateChange: (state) => this.onMicState(gen, state),
          deviceId: deviceId || undefined,
          signal: opening.signal,
        },
      );
      if (gen !== this.generation) {
        await mic.stop();
        return;
      }
      // Take ownership immediately so stop() can release the track while WASM loads.
      this.mic = mic;
      const analyzer = await this.deps.factory(mic.sampleRate, { lowRange });
      if (gen !== this.generation) {
        analyzer.dispose();
        return;
      }
      this.analyzer = analyzer;
      analyzer.configure(this.settings);
      analyzer.setDrone(this.drone.hz, this.drone.filter);
      this.store.reset();
      const levels = this.deps.levels;
      levels?.reset();
      const debug = this.deps.debug;
      debug?.start(mic.sampleRate, analyzer.frameSize, analyzer.hopSize, () =>
        mic.latency ? mic.latency() : { baseLatency: null, outputLatency: null },
      );
      let duration = 0;
      let gap = 0;
      let visible = 0;
      const hopMs = (1000 * analyzer.hopSize) / mic.sampleRate;
      const frames: FrameScheduler = new FrameScheduler(
        analyzer.frameSize,
        analyzer.hopSize,
        (frame) => {
          const now = this.deps.now();
          const result = analyzer.process(frame);
          const hint = analyzer.rangeHint;
          duration = hint ? duration + hopMs : 0;
          gap = hint || result || analyzer.droneLeak ? 0 : gap + hopMs;
          let next = visible;
          if (duration >= 400) next = hint;
          if (result || analyzer.droneLeak || gap >= 250) next = 0;
          if (next !== visible) {
            visible = next;
            this.deps.onRangeHint?.(visible);
          }
          if (debug) debug.record(this.deps.now() - now, frames.dropped);
          this.store.push(result, now, analyzer.droneLeak);
          levels?.push(frame, result !== null, now, analyzer.gate, analyzer.noiseFloor);
        },
      );
      scheduler = frames;
      this.unwatch = watchVisibility(this.deps.visibility ?? documentVisibility(), {
        hiddenTimeoutMs: this.deps.backgroundStopMs,
        onHiddenTimeout: () => void this.halt('background'),
        onVisible: () => {
          if (this.current.status === 'suspended') void this.tryResume();
        },
      });
      // The mic may have changed state while the analyzer was loading.
      const state = mic.state;
      if (state === 'ended') return this.halt('ended');
      this.setState({ status: state === 'running' ? 'running' : 'suspended', stopReason: null });
    } catch (err) {
      if (gen !== this.generation) return;
      const cleanup = ++this.generation;
      await this.teardown();
      if (cleanup !== this.generation) return;
      this.setState({ status: 'idle', stopReason: null });
      throw err;
    } finally {
      if (this.opening === opening) this.opening = null;
    }
    if (gen !== this.generation) return;
    // Apply changes made while the permission prompt or analyzer was loading.
    if (deviceId !== this.deviceId || lowRange !== this.lowRange) return this.restart();
    if (this.current.status === 'suspended') void this.tryResume();
  }

  /** Safe to call at any time; applied before the next frame. */
  configure(settings: AnalyzerSettings): void {
    this.settings = settings;
    this.analyzer?.configure(settings);
  }

  /**
   * The drone the app plays (`null`: none) and whether to filter it out of
   * detection. Safe to call at any time; keeps the analyzer state.
   */
  setDrone(hz: number | null, filter: boolean): void {
    this.drone = { hz, filter };
    this.analyzer?.setDrone(hz, filter);
  }

  /**
   * Selects the audio input (`''` = system default) for the next session.
   * While active, restarts the mic session on the new device; on failure the
   * engine goes idle and the error is rethrown.
   */
  async setDevice(deviceId: string): Promise<void> {
    if (deviceId === this.deviceId) return;
    this.deviceId = deviceId;
    await this.restart();
  }

  /**
   * Low range mode for the next session (see `AnalyzerOptions.lowRange`).
   * While active, restarts the session with a new analyzer; on failure the
   * engine goes idle and the error is rethrown.
   */
  async setLowRange(on: boolean): Promise<void> {
    if (on === this.lowRange) return;
    this.lowRange = on;
    await this.restart();
  }

  /**
   * Resumes a suspended engine. Call from a user gesture (iOS only resumes
   * audio from one). Restarts the mic when resuming the old session fails.
   */
  async resume(): Promise<void> {
    if (this.current.status !== 'suspended' || !this.mic) return;
    const gen = this.generation;
    if (await this.tryResume()) return;
    if (gen !== this.generation || this.current.status !== 'suspended') return;
    await this.restart(true);
  }

  async stop(): Promise<void> {
    await this.halt('user');
  }

  private onMicState(gen: number, state: MicState): void {
    if (gen !== this.generation || !this.mic) return;
    if (state === 'ended') {
      void this.halt('ended');
    } else if (!this.analyzer) {
      // start() reads the current track state once analysis is ready.
      return;
    } else if (state === 'suspended') {
      if (this.current.status === 'suspended') return;
      this.deps.onRangeHint?.(0);
      this.store.reset();
      this.deps.levels?.reset();
      this.setState({ status: 'suspended', stopReason: null });
      void this.tryResume();
    } else {
      this.setState({ status: 'running', stopReason: null });
    }
  }

  /** One resume attempt, only while visible. Resolves to true when running. */
  private async tryResume(): Promise<boolean> {
    const mic = this.mic;
    const visibility = this.deps.visibility ?? documentVisibility();
    if (!mic || this.resuming === mic || visibility.hidden) return false;
    this.resuming = mic;
    try {
      const ok = await mic.resume();
      if (ok && this.mic === mic) this.setState({ status: 'running', stopReason: null });
      return ok;
    } finally {
      if (this.resuming === mic) this.resuming = null;
    }
  }

  /** Device and range changes keep the reported status; a failed resume returns to idle first. */
  private async restart(reportIdle = false): Promise<void> {
    if ((!this.mic && !this.opening) || !this.settings) return;
    const gen = ++this.generation;
    await this.teardown();
    if (gen !== this.generation) return;
    this.store.reset();
    this.deps.levels?.reset();
    if (reportIdle) this.setState({ status: 'idle', stopReason: null });
    await this.start(this.settings);
  }

  private async halt(reason: StopReason): Promise<void> {
    const wasActive = this.mic !== null;
    const gen = ++this.generation;
    await this.teardown();
    if (gen !== this.generation) return;
    this.store.reset();
    this.deps.levels?.reset();
    if (wasActive || reason === 'user') this.setState({ status: 'idle', stopReason: reason });
  }

  private async teardown(): Promise<void> {
    this.opening?.abort();
    this.opening = null;
    this.deps.onRangeHint?.(0);
    const mic = this.mic;
    const analyzer = this.analyzer;
    this.mic = null;
    this.analyzer = null;
    this.unwatch?.();
    this.unwatch = null;
    try {
      await mic?.stop();
    } finally {
      analyzer?.dispose();
    }
  }

  private setState(next: EngineState): void {
    if (next.status === this.current.status && next.stopReason === this.current.stopReason) return;
    this.current = next;
    this.listeners.forEach((l) => l(next));
  }
}
