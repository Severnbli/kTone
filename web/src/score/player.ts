import { midiToHz } from '../music/theory';
import type { Timeline, beats } from './timeline';

export interface Playback {
  speed: number;
  transpose: number;
  a4: number;
  audible: Set<string>;
  click: boolean;
  countIn: boolean;
  from: number;
  to: number;
  loop: boolean;
}

export interface Output {
  now(): number;
  play(hz: number, start: number, end: number): void;
  cancel(): void;
}

export class Synth implements Output {
  private voices = new Set<OscillatorNode>();
  constructor(private context: AudioContext) {}
  now() {
    return this.context.currentTime;
  }
  play(hz: number, start: number, end: number) {
    if (this.voices.size >= 128 || end <= start) return;
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.frequency.value = hz;
    const ramp = Math.min(0.008, (end - start) / 2);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.07, start + ramp);
    gain.gain.setValueAtTime(0.07, end - ramp);
    gain.gain.linearRampToValueAtTime(0, end);
    osc.connect(gain).connect(this.context.destination);
    osc.onended = () => this.voices.delete(osc);
    this.voices.add(osc);
    osc.start(start);
    osc.stop(end);
  }
  cancel() {
    for (const voice of this.voices) {
      voice.disconnect();
      voice.stop();
    }
    this.voices.clear();
  }
}

function lowerBound<T>(items: T[], time: number, at: (item: T) => number) {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (at(items[mid]) < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

export class Player {
  private firstPump = false;
  private start = 0;
  private offset = 0;
  private scheduled = 0;
  private count = 0;
  private beatLength = 0;
  private config: Playback;
  running = false;
  private revision = 0;
  observation() {
    if (!this.running) return null;
    const elapsed = this.output.now() - this.start;
    if (elapsed < 0) return null;
    const { from, to, loop, speed } = this.config;
    const time = this.offset + elapsed * speed;
    if (!loop && time >= to) return null;
    const cycle = loop ? Math.floor((time - from) / (to - from)) : 0;
    return { revision: this.revision, cycle, time: time - cycle * (to - from) };
  }
  constructor(
    private output: Output,
    private track: Timeline,
    private grid: ReturnType<typeof beats>,
    config: Playback,
  ) {
    this.config = config;
  }
  get position() {
    if (!this.running) return this.offset;
    const { speed, from, to, loop } = this.config;
    const time = this.offset + Math.max(0, this.output.now() - this.start) * speed;
    return loop ? from + ((time - from) % (to - from)) : Math.min(time, to);
  }
  get countdown() {
    return this.running && this.count
      ? Math.min(
          this.count,
          Math.max(0, Math.ceil((this.start - this.output.now()) / this.beatLength)),
        )
      : 0;
  }
  play(position: number, countIn = this.config.countIn, deadline?: number) {
    this.pause();
    const { from, to, speed } = this.config;
    this.offset = position >= from && position < to ? position : from;
    const beat =
      this.grid[Math.max(0, lowerBound(this.grid, this.offset + 1e-9, (b) => b.time) - 1)];
    this.count = countIn && beat ? Math.min(beat.count, 16) : 0;
    this.beatLength = beat ? beat.interval / speed : 0.5;
    this.scheduled = this.output.now() + 0.02;
    this.start = this.scheduled + this.count * this.beatLength;
    if (deadline !== undefined) {
      this.start = deadline;
      this.scheduled = this.output.now();
      this.count = countIn ? 3 : 0;
      this.beatLength = 0.5;
    }
    this.revision++;
    this.running = true;
    this.firstPump = true;
    this.pump();
  }
  pause() {
    this.offset = this.position;
    this.running = false;
    this.output.cancel();
  }
  configure(config: Playback, position = this.position, grid = this.grid) {
    const resume = this.running;
    this.pause();
    this.config = config;
    this.grid = grid;
    this.offset = position >= config.from && position <= config.to ? position : config.from;
    if (resume) this.play(this.offset, false);
  }
  pump() {
    if (!this.running) return;
    const now = this.output.now();
    const { from, to, loop, speed, click, audible, transpose, a4 } = this.config;
    if (!loop && this.position >= to) {
      this.pause();
      return;
    }
    const horizon = now + 0.12;
    for (let i = 0; i < this.count; i++) {
      const at = this.start - (this.count - i) * this.beatLength;
      if (at >= this.scheduled && at < horizon && at >= now)
        this.output.play(i === 0 ? 1400 : 900, at, at + 0.04);
    }
    const clock = Math.max(this.start, this.scheduled, now);
    const length = to - from;
    const elapsed = this.offset + (clock - this.start) * speed - from;
    const first = loop ? Math.floor(elapsed / length) : 0;
    const cycleStart = (cycle: number) =>
      this.start + (from - this.offset + cycle * length) / speed;
    // Anchor each cycle to the original audio clock to avoid accumulated drift.
    for (let cycle = first; cycle <= first + 128; cycle++) {
      const origin = cycleStart(cycle);
      const boundary = cycleStart(cycle + 1);
      const begin = Math.max(clock, origin);
      if (begin >= horizon) break;
      if (begin >= boundary) continue;
      const end = Math.min(horizon, boundary);
      const position = from + (begin - origin) * speed;
      const initial =
        begin === this.start ||
        begin === origin ||
        (this.firstPump && now > this.start && begin === now);
      const at = (time: number) => origin + (time - from) / speed;
      const events = this.track.events;
      const index = initial ? 0 : lowerBound(events, position - 1e-9, (e) => e.start);
      for (let i = index; i < events.length; i++) {
        const event = events[i];
        const start = at(event.start);
        if (start >= end) break;
        if (
          event.midi === null ||
          !audible.has(event.part) ||
          event.end <= position ||
          (!initial && start < begin)
        )
          continue;
        this.output.play(
          midiToHz(event.midi + transpose, a4),
          Math.max(begin, start),
          Math.min(boundary, at(event.end)),
        );
      }
      if (click) {
        const index = lowerBound(this.grid, position - 1e-9, (b) => b.time);
        for (let i = index; i < this.grid.length; i++) {
          const beat = this.grid[i];
          const time = at(beat.time);
          if (time >= end) break;
          if (time >= begin)
            this.output.play(beat.accent ? 1400 : 900, time, Math.min(time + 0.04, boundary));
        }
      }
      if (!loop) break;
    }
    this.firstPump = false;
    this.scheduled = horizon;
  }
}
