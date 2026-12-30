import type { Timeline } from '../score/timeline';
import type { Transport } from './useRoom';

export class RoomClock {
  private samples: { rtt: number; offset: number }[] = [];
  offset = 0;

  sample(sent: number, received: number, server: number) {
    const rtt = received - sent;
    this.samples.push({ rtt, offset: server - (sent + received) / 2 });
    if (this.samples.length > 10) this.samples.shift();
    const best = this.samples.reduce((a, b) => (a.rtt < b.rtt ? a : b));
    this.offset = best.offset;
    return best.offset;
  }
}

export function positionAt(
  transport: Transport & { startedAt: number },
  server: number,
  duration: number,
) {
  const elapsed = transport.playing ? Math.max(0, server - transport.startedAt) / 1000 : 0;
  const position = transport.position + elapsed * transport.speed;
  return transport.loop && transport.playing ? position % duration : Math.min(position, duration);
}

export function targetAt(
  track: Timeline | undefined,
  part: string,
  time: number | undefined,
  transpose: number,
) {
  if (time === undefined) return undefined;
  const notes = track?.events.filter(
    (e) => e.part === part && e.midi !== null && e.start <= time && time < e.end,
  );
  return notes?.length === 1 ? notes[0].midi! + transpose : undefined;
}
