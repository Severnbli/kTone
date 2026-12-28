import { compileScore, ticksPerQuarter, type Score } from './model';

export type Timeline = ReturnType<typeof timeline>;

// Score seconds are independent of playback speed. Integrate the tempo map
// once so ties and notes crossing a tempo change share the playhead's clock.
export function timeline(score: Score) {
  const compiled = compileScore(score);
  const segments = [{ tick: 0, time: 0, quarter: 0.5 }];
  function seconds(tick: number) {
    let low = 0;
    let high = segments.length;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (segments[mid].tick <= tick) low = mid;
      else high = mid;
    }
    const base = segments[low];
    return base.time + ((tick - base.tick) * base.quarter) / ticksPerQuarter;
  }
  for (const tempo of compiled.tempi) {
    segments.push({
      tick: tempo.onset,
      time: seconds(tempo.onset),
      quarter: 60 / tempo.quarterBpm,
    });
  }
  const measures = compiled.measures.map(({ index, onset }) => {
    const measure = score.measures[index];
    return {
      index,
      number: measure.number,
      start: seconds(onset),
      end: seconds(onset + measure.duration),
      tick: onset,
    };
  });
  const events = compiled.events.map((event) => ({
    ...event,
    start: seconds(event.onset),
    end: seconds(event.onset + event.duration),
  }));
  return { events, measures, seconds, duration: seconds(compiled.duration) };
}

export function beats(score: Score, track: Timeline, part: string) {
  let meter = { beats: 4, beatType: 4 };
  const initial = new Map<number, typeof meter>();
  const result: { time: number; accent: boolean; interval: number; count: number }[] = [];
  for (const bar of track.measures) {
    const measure = score.measures[bar.index];
    meter = initial.get(bar.index) ?? meter;
    initial.set(bar.index, meter);
    const changes = measure.attributes
      .filter((a) => a.part === part && a.meter)
      .sort((a, b) => a.onset - b.onset);
    let tick = 0;
    let beat = 0;
    while (tick < measure.duration) {
      while (changes.length && changes[0].onset <= tick) {
        meter = changes.shift()!.meter!;
        beat = 0;
      }
      const step = (ticksPerQuarter * 4) / meter.beatType;
      const time = track.seconds(bar.tick + tick);
      const interval = track.seconds(bar.tick + tick + step) - time;
      result.push({ time, accent: beat % meter.beats === 0, interval, count: meter.beats });
      if (result.length > 100000) throw new Error('Too many beats');
      tick = Math.min(tick + step, changes[0]?.onset ?? Infinity);
      beat++;
    }
  }
  return result;
}
