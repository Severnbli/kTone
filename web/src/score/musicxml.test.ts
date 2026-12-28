import { describe, expect, it } from 'vitest';
import entries from './fixtures/entries.musicxml?raw';
import expected from './fixtures/entries.json';
import { compileScore, ticksPerQuarter as q } from './model';
import { importMusicXml } from './musicxml';

function read(xml: string) {
  return importMusicXml(new TextEncoder().encode(xml));
}

describe('MusicXML', () => {
  it('preserves written spelling, lyrics, clefs and the expected two-part timeline', () => {
    const score = read(entries);
    expect(score.measures[0].events[0]).toMatchObject({
      spelling: { step: 'F', alter: 1, octave: 4 },
      lyric: 'La',
    });
    expect(score.measures[0].attributes.flatMap((a) => a.clef?.sign ?? [])).toEqual(['G', 'F']);
    const timeline = compileScore(score);
    expect(timeline.tempi).toEqual([{ onset: 0, quarterBpm: expected.quarterBpm }]);
    const events = timeline.events.map(({ part, midi, onset, duration }) => ({
      part,
      midi,
      onset: onset / q,
      duration: duration / q,
    }));
    expect(events).toEqual([...expected.events].sort((a, b) => a.onset - b.onset));
  });

  it('handles chords, backups, forwards and repeats on one staff', () => {
    const xml = `<score-partwise>
      <part-list><score-part id="P"><part-name>Duet</part-name></score-part></part-list>
      <part id="P"><measure number="1">
        <attributes><divisions>1</divisions></attributes>
        <barline location="left"><repeat direction="forward"/></barline>
        <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration></note>
        <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration></note>
        <backup><duration>2</duration></backup>
        <forward><duration>1</duration></forward>
        <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><voice>2</voice></note>
        <barline><repeat direction="backward"/></barline>
      </measure></part>
    </score-partwise>`;
    const score = read(xml);
    expect(score.measures[0].events.map((e) => e.voice)).toEqual(['1', '1', '2']);
    expect(compileScore(score).events.map((e) => [e.midi, e.onset / q])).toEqual([
      [60, 0],
      [64, 0],
      [67, 1],
      [60, 2],
      [64, 2],
      [67, 3],
    ]);
  });

  it('rejects ambiguous scores and unsafe declarations', () => {
    expect(() => read('<score-timewise/>')).toThrow('score-partwise');
    expect(() => read(entries.replace('<note>', '<note><grace/>'))).toThrow('grace');
    expect(() =>
      read(entries.replace('<note>', '<backup><duration>1</duration></backup><note>')),
    ).toThrow('Backup');
    expect(() => read(entries.replace('<note>', '<note><chord/>'))).toThrow('chord');
    expect(() =>
      read('<!DOCTYPE score-partwise [<!ENTITY x SYSTEM "file:///test">]><score-partwise/>'),
    ).toThrow('declaration');
    expect(() => read('<a>'.repeat(65))).toThrow('limits');
    expect(() => read(entries.replace('<duration>2', '<duration>0'))).toThrow('duration');
  });
});
