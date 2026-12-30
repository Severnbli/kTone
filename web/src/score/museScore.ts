import {
  compileScore,
  scoreLimits,
  ticksPerQuarter,
  toTicks,
  type Score,
  type Measure,
} from './model';
import { child, children, text, parseXml, type ElementNode } from './xml';

const durations = [
  'long',
  'breve',
  'whole',
  'half',
  'quarter',
  'eighth',
  '16th',
  '32nd',
  '64th',
  '128th',
];
function length(node: ElementNode, bar: number) {
  const type = text(node, 'durationType') ?? '';
  if (type === 'measure' && node.name === 'Rest') return bar;
  const index = durations.indexOf(type);
  const dots = Number(text(node, 'dots') ?? 0);
  if (index < 0 || !Number.isInteger(dots) || dots < 0 || dots > 3 || child(node, 'duration'))
    throw new Error('Unsupported MuseScore duration');
  return toTicks(16 * (2 ** (dots + 1) - 1), 2 ** (index + dots));
}

function check(node: ElementNode) {
  if (
    [
      'Tuplet',
      'tuplet',
      'Spanner',
      'Tie',
      'endSpanner',
      'startRepeat',
      'endRepeat',
      'Jump',
      'Marker',
      'Volta',
      'transposeChromatic',
      'transposeDiatonic',
      'Ottava',
      'grace',
      'acciaccatura',
      'appoggiatura',
      'grace4',
      'grace16',
      'grace32',
      'Tremolo',
      'RepeatMeasure',
      'location',
      'tick',
      'stretch',
      'Drum',
      'GradualTempoChange',
      'Breath',
      'Fermata',
      'grace8',
      'graceAfter',
      'InstrumentChange',
      'repeatMeasure',
      'multiMeasureRest',
      'tremolo',
      'playbackVoice',
      'MeasureRepeat',
    ].includes(node.name)
  )
    throw new Error('Unsupported MuseScore feature: ' + node.name);
  for (const item of node.children) check(item);
}

export function importMuseScore(bytes: Uint8Array) {
  if (bytes.length > 10 * 1024 * 1024) throw new Error('File too large');
  return readMuseScore(parseXml(bytes));
}
export function readMuseScore(root: ElementNode) {
  const source = child(root, 'Score');
  if (root.name !== 'museScore' || !/^[34]\.\d+$/.test(root.attributes.version) || !source)
    throw new Error('Expected MuseScore 3 or 4');
  check(source);
  const staves = children(source, 'Staff');
  if (staves.some((s) => !s.attributes.id)) throw new Error('Missing staff ID');
  if (!staves.length || staves.length > scoreLimits.parts)
    throw new Error('Invalid MuseScore staves');
  const parts = staves.map((staff) => ({
    id: staff.attributes.id,
    name: 'Staff ' + staff.attributes.id,
  }));
  const measures: Measure[] = [];
  let id = 0;
  const meters = new Map<number, { beats: number; beatType: number }>();
  for (const [staffIndex, staff] of staves.entries()) {
    const part = parts[staffIndex].id;
    const bars = children(staff, 'Measure');
    if (
      !bars.length ||
      bars.length > scoreLimits.measures ||
      (staffIndex && bars.length !== measures.length)
    )
      throw new Error('Inconsistent MuseScore measures');
    let meter = { beats: 4, beatType: 4 };
    for (const [index, bar] of bars.entries()) {
      const voices = children(bar, 'voice');
      if (
        !voices.length ||
        voices.length > 4 ||
        bar.attributes.len ||
        bar.children.some(
          (n) =>
            ![
              'voice',
              'eid',
              'irregular',
              'breakMultiMeasureRest',
              'noOffset',
              'userStretch',
              'LayoutBreak',
            ].includes(n.name),
        )
      )
        throw new Error('Unsupported MuseScore measure layout');
      const signature = child(voices[0], 'TimeSig');
      if (signature) {
        const beats = Number(text(signature, 'sigN'));
        const beatType = Number(text(signature, 'sigD'));
        if (
          !Number.isInteger(beats) ||
          beats < 1 ||
          beats > 32 ||
          ![1, 2, 4, 8, 16, 32].includes(beatType)
        )
          throw new Error('Unsupported MuseScore meter');
        meter = { beats, beatType };
      }
      if (!staffIndex) meters.set(index, meter);
      const common = meters.get(index)!;
      if (!signature) meter = common;
      if (common.beats !== meter.beats || common.beatType !== meter.beatType)
        throw new Error('Conflicting MuseScore meter');
      const duration = (4 * ticksPerQuarter * meter.beats) / meter.beatType;
      const measure = (measures[index] ??= {
        number: String(index + 1),
        duration,
        events: [],
        tempi: [],
        attributes: [],
      });
      if (!index || common !== meters.get(index - 1))
        measure.attributes.push({ part, staff: 1, onset: 0, meter });
      for (const [voice, line] of voices.entries()) {
        let onset = 0;
        for (const item of line.children) {
          if (item.name === 'Tempo') {
            const quarterBpm = Number(text(item, 'tempo')) * 60;
            const existing = measure.tempi.find((t) => t.onset === onset);
            if (existing && existing.quarterBpm !== quarterBpm)
              throw new Error('Conflicting MuseScore tempo');
            if (measure.tempi.length > 128) throw new Error('Too many tempo changes');
            if (!existing) measure.tempi.push({ onset, quarterBpm });
            continue;
          }
          if (item.name === 'TimeSig' && (onset || voice || item !== signature))
            throw new Error('Unsupported MuseScore meter position');
          if (
            [
              'TimeSig',
              'KeySig',
              'Clef',
              'Dynamic',
              'StaffText',
              'BarLine',
              'RehearsalMark',
              'Harmony',
              'Text',
              'SystemText',
            ].includes(item.name)
          )
            continue;
          if (item.name !== 'Chord' && item.name !== 'Rest')
            throw new Error('Unsupported MuseScore event: ' + item.name);
          const span = length(item, duration);
          const notes = children(item, 'Note');
          if (item.name === 'Chord' && !notes.length) throw new Error('Empty MuseScore chord');
          for (const note of notes.length ? notes : [null]) {
            if (++id > scoreLimits.events) throw new Error('Too many MuseScore notes');
            const pitch = note && text(note, 'pitch');
            if (note && !pitch) throw new Error('Missing MuseScore pitch');
            measure.events.push({
              id: String(id),
              part,
              staff: 1,
              voice: String(voice + 1),
              onset,
              duration: span,
              midi: note ? Number(pitch) : null,
            });
          }
          onset += span;
        }
        if (onset !== duration) throw new Error('Incomplete MuseScore voice');
      }
    }
  }
  const score: Score = {
    version: 1,
    title:
      children(source, 'metaTag')
        .find((n) => n.attributes.name === 'workTitle')
        ?.text.trim() || 'MuseScore',
    parts,
    measures,
  };
  compileScore(score);
  return score;
}
