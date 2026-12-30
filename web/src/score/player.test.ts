import { expect, it, vi } from 'vitest';
import entries from './fixtures/entries.musicxml?raw';
import { importMusicXml } from './musicxml';
import { ticksPerQuarter as q } from './model';
import { Player, type Playback } from './player';
import { beats, timeline } from './timeline';
import { midiToHz } from '../music/theory';

function setup(options: Partial<Playback> = {}) {
  const score = importMusicXml(new TextEncoder().encode(entries));
  const track = timeline(score);
  const config = {
    speed: 1,
    transpose: 0,
    a4: 442,
    audible: new Set(['P1', 'P2']),
    click: false,
    countIn: false,
    from: 0,
    to: track.duration,
    loop: false,
    ...options,
  };
  let time = 0;
  const output = {
    now: () => time,
    play: vi.fn<(hz: number, start: number, end: number) => void>(),
    cancel: vi.fn(),
  };
  const player = new Player(output, track, beats(score, track, 'P1'), config);
  return {
    player,
    config,
    output,
    advance: (to: number) => {
      time = to;
      player.pump();
    },
  };
}

it('integrates tempo changes through ties and restores the tempo on repeats', () => {
  const score = importMusicXml(new TextEncoder().encode(entries));
  score.measures[1].tempi = [{ onset: q, quarterBpm: 60 }];
  score.measures[1].repeatCount = 2;
  const track = timeline(score);
  expect(track.events[2].end).toBeCloseTo(3);
  expect(track.events[2].start).toBeCloseTo(2 / 3);
  expect(track.duration).toBeCloseTo(6);
  expect(beats(score, track, 'P1').map((b) => b.accent)).toEqual([
    true,
    false,
    true,
    false,
    true,
    false,
    true,
    false,
  ]);
});

it('schedules simultaneous voices once, clips ties at the loop and stops on pause', () => {
  const { player, output, advance } = setup({ loop: true, to: 4 / 3 });
  player.play(0);
  for (let i = 1; i <= 30; i++) advance(i / 20);
  const notes = output.play.mock.calls;
  expect(notes).toHaveLength(4);
  expect(notes[1][1]).toBeCloseTo(notes[2][1]);
  expect(notes[1][2]).toBeCloseTo(0.02 + 4 / 3);
  expect(notes[3][1]).toBeCloseTo(0.02 + 4 / 3);
  expect(player.position).toBeCloseTo(1.48 - 4 / 3);
  player.pause();
  expect(output.cancel).toHaveBeenCalledTimes(2);
  advance(10);
  expect(notes).toHaveLength(4);
});

it('rebuilds held notes after a seek with new speed, tuning, transposition and mute', () => {
  const { player, output, config, advance } = setup();
  player.play(0);
  advance(0.2);
  player.configure({ ...config, speed: 2, transpose: 12, audible: new Set(['P1']) }, 1);
  expect(output.play).toHaveBeenCalledTimes(2);
  const [hz, start, end] = output.play.mock.calls[1];
  expect(hz).toBeCloseTo(midiToHz(79, 442));
  expect(start).toBeCloseTo(0.22);
  expect(end - start).toBeCloseTo((8 / 3 - 1) / 2);
  advance(1.2);
  expect(player.running).toBe(false);
  expect(player.position).toBeCloseTo(8 / 3);
});

it('counts in before silent practice and keeps a fixed playhead', () => {
  const { player, output, advance } = setup({ countIn: true, audible: new Set() });
  player.play(0);
  expect(player.countdown).toBe(2);
  advance(0.61);
  advance(0.9);
  expect(player.countdown).toBe(1);
  expect(player.position).toBe(0);
  advance(1.5);
  expect(player.position).toBeCloseTo(1.48 - 4 / 3);
  expect(output.play.mock.calls.map((call) => call[0])).toEqual([1400, 900]);
});

it('timestamps observations only during playback and separates loops and seeks', () => {
  const { player, advance, config } = setup({ loop: true, to: 1, speed: 2, countIn: true });
  player.play(0);
  expect(player.observation()).toBeNull();
  advance(0.8);
  const first = player.observation()!;
  expect(first.cycle).toBe(0);
  advance(1.3);
  expect(player.observation()?.cycle).toBe(1);
  expect(player.observation()?.time).toBeCloseTo(first.time);
  player.configure(config, 0);
  advance(1.4);
  expect(player.observation()?.revision).toBeGreaterThan(first.revision);
  player.pause();
  expect(player.observation()).toBeNull();
});

it('schedules room clicks and notes against the supplied audio deadline', () => {
  const { player, output, advance } = setup();
  player.play(0, true, 2);
  for (let i = 1; i <= 40; i++) advance(i / 20);
  expect(output.play.mock.calls.slice(0, 4).map((call) => call[1])).toEqual([0.5, 1, 1.5, 2]);
});
