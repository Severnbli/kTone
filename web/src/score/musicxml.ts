import {
  compileScore,
  scoreLimits,
  toTicks,
  type Measure,
  type Score,
  type WrittenEvent,
} from './model';
import { child, children, parseXml, text, type ElementNode } from './xml';

function required(node: ElementNode, name: string) {
  const value = child(node, name);
  if (!value) throw new Error('Missing ' + name);
  return value;
}

function integer(value: string | undefined, field: string) {
  if (!value || !/^[+-]?\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error('Invalid ' + field);
  }
  return Number(value);
}

function pitch(node: ElementNode) {
  const step = text(node, 'step') ?? '';
  const octave = integer(text(node, 'octave'), 'octave');
  const alter = integer(text(node, 'alter') ?? '0', 'alter');
  if (!/^[A-G]$/.test(step) || octave < 0 || octave > 9 || Math.abs(alter) > 2) {
    throw new Error('Unsupported pitch');
  }
  const midi = 12 * (octave + 1) + [0, 2, 4, 5, 7, 9, 11]['CDEFGAB'.indexOf(step)] + alter;
  return { midi, spelling: { step, octave, alter } };
}

function readNote(node: ElementNode, event: WrittenEvent) {
  const rest = child(node, 'rest');
  const pitched = child(node, 'pitch');
  if (Boolean(rest) === Boolean(pitched)) throw new Error('Expected pitch or rest');
  if (pitched) Object.assign(event, pitch(pitched));
  const ties = children(node, 'tie');
  const notation = child(node, 'notations');
  if (!ties.length && notation) ties.push(...children(notation, 'tied'));
  for (const tie of ties) {
    if (tie.attributes.type === 'start') event.tieStart = true;
    else if (tie.attributes.type === 'stop') event.tieStop = true;
    else throw new Error('Unsupported tie');
  }
  const lyric = child(node, 'lyric');
  if (lyric)
    event.lyric =
      children(lyric, 'text')
        .map((t) => t.text)
        .join('')
        .trim() || undefined;
}

function readAttributes(node: ElementNode, measure: Measure, part: string, onset: number) {
  const time = child(node, 'time');
  const key = child(node, 'key');
  if (time || key) {
    const meter = time && {
      beats: integer(text(time, 'beats'), 'beats'),
      beatType: integer(text(time, 'beat-type'), 'beat-type'),
    };
    if (meter && (meter.beats <= 0 || meter.beatType <= 0)) throw new Error('Invalid meter');
    const fifths = key && integer(text(key, 'fifths'), 'fifths');
    measure.attributes.push({ part, onset, staff: 1, meter, fifths });
  }
  for (const clef of children(node, 'clef')) {
    const sign = text(clef, 'sign') ?? '';
    if (!['G', 'F', 'C'].includes(sign)) throw new Error('Unsupported clef');
    const line = integer(text(clef, 'line'), 'line');
    const octaveShift = integer(text(clef, 'clef-octave-change') ?? '0', 'octave shift');
    const staff = integer(clef.attributes.number ?? '1', 'staff');
    measure.attributes.push({ part, onset, staff, clef: { sign, line, octaveShift } });
  }
}

function readTempo(node: ElementNode, measure: Measure, onset: number) {
  const sound = node.name === 'sound' ? node : child(node, 'sound');
  if (
    sound &&
    ['dacapo', 'dalsegno', 'tocoda', 'fine', 'segno', 'coda'].some((k) => k in sound.attributes)
  ) {
    throw new Error('Unsupported navigation');
  }
  const direction = child(node, 'direction-type');
  const metronome = direction && child(direction, 'metronome');
  const tempo = sound?.attributes.tempo;
  if (!tempo && !metronome) return;
  if (
    !tempo &&
    metronome &&
    (text(metronome, 'beat-unit') !== 'quarter' || child(metronome, 'beat-unit-dot'))
  ) {
    throw new Error('Expected quarter-note tempo');
  }
  const quarterBpm = Number(tempo ?? (metronome && text(metronome, 'per-minute')));
  const existing = measure.tempi.find((t) => t.onset === onset);
  if (existing && existing.quarterBpm !== quarterBpm) throw new Error('Conflicting tempi');
  if (!existing) measure.tempi.push({ onset, quarterBpm });
}

function readRepeat(node: ElementNode, measure: Measure) {
  const repeat = child(node, 'repeat');
  if (!repeat) return;
  const direction = repeat.attributes.direction;
  if (direction === 'forward' && node.attributes.location === 'left') measure.repeatStart = true;
  else if (direction === 'backward' && (node.attributes.location ?? 'right') === 'right') {
    const count = integer(repeat.attributes.times ?? '2', 'repeat count');
    if (measure.repeatCount && measure.repeatCount !== count)
      throw new Error('Conflicting repeat counts');
    measure.repeatCount = count;
  } else throw new Error('Unsupported repeat location');
}

function readPart(node: ElementNode, score: Score, first: boolean) {
  const part = node.attributes.id;
  const bars = children(node, 'measure');
  if (bars.length > scoreLimits.measures || (!first && bars.length !== score.measures.length)) {
    throw new Error('Inconsistent measure count');
  }
  let divisions = 0;
  let serial = 0;
  for (const [index, bar] of bars.entries()) {
    const number = bar.attributes.number;
    if (first) score.measures.push({ number, duration: 0, events: [], attributes: [], tempi: [] });
    const measure = score.measures[index];
    if (number !== measure.number) throw new Error('Inconsistent measure numbers');
    let cursor = 0;
    let span = 0;
    let previous: WrittenEvent | undefined;
    for (const item of bar.children) {
      if (item.name !== 'note') previous = undefined;
      if (item.name === 'attributes') {
        if (child(item, 'divisions')) divisions = integer(text(item, 'divisions'), 'divisions');
        readAttributes(item, measure, part, cursor);
      } else if (item.name === 'backup' || item.name === 'forward') {
        const duration = toTicks(integer(text(item, 'duration'), 'duration'), divisions);
        cursor += item.name === 'backup' ? -duration : duration;
        if (cursor < 0) throw new Error('Backup before measure start');
        span = Math.max(cursor, span);
      } else if (item.name === 'note') {
        const duration = toTicks(integer(text(item, 'duration'), 'duration'), divisions);
        const voice = text(item, 'voice') ?? '1';
        const staff = integer(text(item, 'staff') ?? '1', 'staff');
        const chord = child(item, 'chord');
        if (
          chord &&
          (!previous ||
            previous.voice !== voice ||
            previous.staff !== staff ||
            previous.duration < duration ||
            previous.midi === null ||
            child(item, 'rest'))
        ) {
          throw new Error('Invalid chord');
        }
        const onset = chord && previous ? previous.onset : cursor;
        const event = {
          id: part + ':' + serial++,
          part,
          staff,
          voice,
          onset,
          duration,
          midi: null,
        };
        readNote(item, event);
        measure.events.push(event);
        previous = event;
        if (!chord) cursor += duration;
        span = Math.max(cursor, span);
      } else if (item.name === 'barline') readRepeat(item, measure);
      else if (item.name === 'direction' || item.name === 'sound') {
        const offset = integer(text(item, 'offset') ?? '0', 'offset');
        readTempo(
          item,
          measure,
          cursor + (offset ? Math.sign(offset) * toTicks(Math.abs(offset), divisions) : 0),
        );
      }
    }
    if (!first && span !== measure.duration) throw new Error('Inconsistent measure duration');
    measure.duration = span;
  }
}

const unsupported = new Set([
  'grace',
  'time-modification',
  'tuplet',
  'ending',
  'transpose',
  'segno',
  'coda',
  'unpitched',
  'octave-shift',
  'tremolo',
  'measure-repeat',
  'multiple-rest',
]);

function checkFeatures(node: ElementNode) {
  if (node.name.includes(':') || unsupported.has(node.name))
    throw new Error('Unsupported MusicXML feature: ' + node.name);
  for (const element of node.children) checkFeatures(element);
}

export function importMusicXml(bytes: Uint8Array): Score {
  if (bytes.length > 10 * 1024 * 1024) throw new Error('File too large');
  return readMusicXml(parseXml(bytes));
}

export function readMusicXml(root: ElementNode): Score {
  if (root.name !== 'score-partwise') throw new Error('Expected score-partwise MusicXML');
  checkFeatures(root);
  const work = child(root, 'work');
  const parts = children(required(root, 'part-list'), 'score-part').map((node) => {
    const instrument = child(node, 'score-instrument');
    const midi = child(node, 'midi-instrument');
    return {
      id: node.attributes.id,
      name: text(node, 'part-name') || node.attributes.id,
      instrument: instrument && text(instrument, 'instrument-name'),
      channel:
        midi && text(midi, 'midi-channel')
          ? integer(text(midi, 'midi-channel'), 'channel')
          : undefined,
    };
  });
  const score: Score = {
    version: 1,
    title: (work && text(work, 'work-title')) || text(root, 'movement-title') || '',
    parts,
    measures: [],
  };
  const tracks = children(root, 'part');
  if (tracks.length !== parts.length || tracks.length > scoreLimits.parts)
    throw new Error('Invalid part count');
  const byId = new Map(tracks.map((track) => [track.attributes.id, track]));
  for (const [index, part] of parts.entries()) {
    const track = byId.get(part.id);
    if (!track) throw new Error('Missing part');
    readPart(track, score, index === 0);
  }
  compileScore(score);
  return score;
}
