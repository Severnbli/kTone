import { expect, it } from 'vitest';
import { RoomClock, positionAt } from './clock';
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
