// @vitest-environment node
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import { expect, test } from 'vitest';
import { importMidi } from './midi';
import { importMuseScore } from './museScore';
import { importMusicXml } from './musicxml';
import { importMxl } from './mxl';
import { timeline } from './timeline';
import type { Score } from './model';

async function archive(path: string, source: string) {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  await zip.add(
    'META-INF/container.xml',
    new TextReader(`<container><rootfiles><rootfile full-path="${path}"/></rootfiles></container>`),
  );
  await zip.add(path, new TextReader(source));
  return zip.close();
}

function midi(parts: number[][], ticks: number) {
  const bytes = [77, 84, 104, 100, 0, 0, 0, 6, 0, 1, 0, 2, 0, 48];
  for (const part of parts) {
    const track = part.flatMap((pitch) => [0, 144, pitch, 80, ticks, 128, pitch, 0]);
    bytes.push(77, 84, 114, 107, 0, 0, 0, track.length + 4, ...track, 0, 255, 47, 0);
  }
  return importMidi(Uint8Array.from(bytes));
}

function events(score: Score) {
  const track = timeline(score);
  expect(track.duration).toBe(2);
  return score.parts.map((part) =>
    track.events
      .filter((note) => note.part === part.id)
      .map((note) => [note.midi, note.start, note.end]),
  );
}

test.each([
  {
    type: 'quarter',
    parts: [
      [60, 64, 67, 65],
      [48, 50, 52, 48],
    ],
    expected: [
      [
        [60, 0, 0.5],
        [64, 0.5, 1],
        [67, 1, 1.5],
        [65, 1.5, 2],
      ],
      [
        [48, 0, 0.5],
        [50, 0.5, 1],
        [52, 1, 1.5],
        [48, 1.5, 2],
      ],
    ],
  },
  {
    type: 'half',
    parts: [
      [67, 64],
      [48, 55],
    ],
    expected: [
      [
        [67, 0, 1],
        [64, 1, 2],
      ],
      [
        [48, 0, 1],
        [55, 1, 2],
      ],
    ],
  },
])('two-part $type notes match across five formats', async ({ type, parts, expected }) => {
  const divisions = 4 / parts[0].length;
  const ids = ['P1', 'P2'];
  const list = ids
    .map((id) => `<score-part id="${id}"><part-name>${id}</part-name></score-part>`)
    .join('');
  const lines = parts
    .map((part, index) => {
      const notes = part
        .map((pitch) => {
          const step = 'C D EF G A B'[pitch % 12];
          const octave = Math.floor(pitch / 12) - 1;
          return `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${divisions}</duration><type>${type}</type></note>`;
        })
        .join('');
      return `<part id="${ids[index]}"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${notes}</measure></part>`;
    })
    .join('');
  const xml = `<score-partwise version="4.0"><part-list>${list}</part-list>${lines}</score-partwise>`;
  const staves = parts
    .map((part, index) => {
      const chords = part
        .map(
          (pitch) =>
            `<Chord><durationType>${type}</durationType><Note><pitch>${pitch}</pitch></Note></Chord>`,
        )
        .join('');
      return `<Staff id="${index + 1}"><Measure><voice>${chords}</voice></Measure></Staff>`;
    })
    .join('');
  const native = `<museScore version="4.80"><Score>${staves}</Score></museScore>`;
  const encode = new TextEncoder();
  expect(events(importMusicXml(encode.encode(xml)))).toEqual(expected);
  expect(events(await importMxl(await archive('piece.musicxml', xml)))).toEqual(expected);
  expect(events(midi(parts, 48 * divisions))).toEqual(expected);
  expect(events(importMuseScore(encode.encode(native)))).toEqual(expected);
  expect(events(await importMxl(await archive('piece.mscx', native)))).toEqual(expected);
});
