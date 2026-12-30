import { expect, it } from 'vitest';
import { track } from './demo';
import { RoomClock, positionAt, targetAt } from './clock';
it('uses the lowest RTT and holds the playhead during count-in', () => {
  const clock = new RoomClock();
  clock.sample(10, 30, 1020);
  expect(clock.sample(50, 350, 1060)).toBe(1000);
  const transport = {
    position: 1,
    startedAt: 3000,
    speed: 2,
    transpose: 0,
    loop: true,
    playing: true,
  };
  expect(positionAt(transport, 2900, 2)).toBe(1);
  expect(positionAt(transport, 3750, 2)).toBe(0.5);
});

it('grades only an unambiguous active part at the sample time', () => {
  const event = track.events.find((e) => e.midi !== null)!;
  expect(targetAt(track, event.part, event.start, 2)).toBe(event.midi! + 2);
  expect(targetAt(track, event.part, track.duration, 2)).toBeUndefined();
  expect(targetAt(track, '', event.start, 2)).toBeUndefined();
});
