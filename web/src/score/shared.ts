import { scoreLimits, type Score } from './model.ts';
import { timeline } from './timeline.ts';

export const maxScoreBytes = 1024 * 1024;

function check(valid: boolean): asserts valid {
  if (!valid) throw new Error('Invalid shared score');
}

function fields(value: object, allowed: string) {
  check(value !== null && typeof value === 'object' && !Array.isArray(value));
  const keys = allowed.split(' ');
  check(Object.keys(value).every((key) => keys.includes(key)));
}

function text(value: string) {
  check(typeof value === 'string' && value.length <= scoreLimits.text);
}

function integer(value: number, min: number, max: number) {
  check(Number.isInteger(value) && value >= min && value <= max);
}

function flag(value?: boolean) {
  check(value === undefined || typeof value === 'boolean');
}

// Validate decoded JSON before compiling it on either side of the connection.
export function sharedTimeline(score: Score) {
  fields(score, 'version title parts measures');
  text(score.title);
  check(Array.isArray(score.parts) && Array.isArray(score.measures));
  check(score.parts.length <= scoreLimits.parts && score.measures.length <= scoreLimits.measures);
  const parts = new Set<string>();
  for (const part of score.parts) {
    fields(part, 'id name instrument channel muted');
    text(part.id);
    text(part.name);
    parts.add(part.id);
    if (part.instrument !== undefined) text(part.instrument);
    if (part.channel !== undefined) integer(part.channel, 1, 16);
    flag(part.muted);
  }
  for (const measure of score.measures) {
    fields(measure, 'number duration events tempi attributes repeatStart repeatCount');
    text(measure.number);
    flag(measure.repeatStart);
    check(
      Array.isArray(measure.events) &&
        Array.isArray(measure.tempi) &&
        Array.isArray(measure.attributes),
    );
    for (const tempo of measure.tempi) fields(tempo, 'onset quarterBpm');
    for (const event of measure.events) {
      fields(event, 'id part staff voice onset duration midi spelling lyric tieStart tieStop');
      text(event.id);
      text(event.voice);
      integer(event.staff, 1, 128);
      if (event.lyric !== undefined) text(event.lyric);
      flag(event.tieStart);
      flag(event.tieStop);
      if (event.spelling !== undefined) {
        const { step, alter, octave } = event.spelling;
        fields(event.spelling, 'step alter octave');
        text(step);
        check(/^[A-G]$/.test(step));
        integer(alter, -2, 2);
        integer(octave, 0, 9);
        check(
          event.midi ===
            12 * (octave + 1) + [0, 2, 4, 5, 7, 9, 11]['CDEFGAB'.indexOf(step)] + alter,
        );
      }
    }
    for (const attr of measure.attributes) {
      fields(attr, 'part staff onset clef fifths meter');
      check(parts.has(attr.part));
      integer(attr.staff, 1, 128);
      if (attr.fifths !== undefined) integer(attr.fifths, -7, 7);
      if (attr.clef !== undefined) {
        fields(attr.clef, 'sign line octaveShift');
        text(attr.clef.sign);
        integer(attr.clef.line, 1, 5);
        integer(attr.clef.octaveShift, -2, 2);
      }
      if (attr.meter !== undefined) {
        fields(attr.meter, 'beats beatType');
        integer(attr.meter.beats, 1, 255);
        integer(attr.meter.beatType, 1, 128);
      }
    }
  }
  const track = timeline(score);
  check(track.duration <= 24 * 3600 && track.events.length > 0);
  return track;
}
