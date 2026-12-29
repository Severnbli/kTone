// @vitest-environment node
import { expect, test } from 'vitest';
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import { importMuseScore } from './museScore';
import { importMxl } from './mxl';
import { timeline } from './timeline';

const xml =
  '<museScore version="4.80"><Score><Part><Staff id="1"/></Part><Staff id="1"><Measure><voice><TimeSig><sigN>3</sigN><sigD>4</sigD></TimeSig><Tempo><tempo>2</tempo></Tempo><Chord><dots>1</dots><durationType>half</durationType><Note><pitch>60</pitch></Note></Chord></voice></Measure><Measure><voice><Rest><durationType>measure</durationType><duration>3/4</duration></Rest></voice></Measure></Staff></Score></museScore>';
const read = (value: string) => importMuseScore(new TextEncoder().encode(value));
test.each(['3.01', '4.80'])('reads MuseScore %s dotted notes and full measure rests', (version) => {
  const score = read(xml.replace('4.80', version));
  expect(timeline(score).events.map((n) => [n.start, n.end, n.midi])).toEqual([
    [0, 1.5, 60],
    [1.5, 3, null],
  ]);
});
test('rejects unsupported constructs instead of flattening them', () => {
  for (const tag of ['Tuplet', 'Spanner', 'startRepeat', 'transposeChromatic', 'location']) {
    expect(() => read(xml.replace('<Chord>', '<Chord><' + tag + '/>'))).toThrow(tag);
  }
  expect(() => read(xml.replace('<dots>1</dots>', ''))).toThrow('Incomplete');
});
test('uses the MSCZ manifest and ignores unrelated attachments', async () => {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  await zip.add(
    'META-INF/container.xml',
    new TextReader(
      '<container><rootfiles><rootfile full-path="main.mscx"/></rootfiles></container>',
    ),
  );
  await zip.add('main.mscx', new TextReader(xml));
  await zip.add('other.mscx', new TextReader('wrong'));
  expect(await importMxl(await zip.close())).toEqual(read(xml));
});
