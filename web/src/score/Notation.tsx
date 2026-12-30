import { useMemo } from 'react';
import { spellInKey } from '../engine/mock';
import type { Letter } from '../engine/types';
import { useI18n } from '../i18n/context';
import { compactNote } from '../music/naming';
import type { Settings } from '../settings';
import type { Score, WrittenEvent } from './model';
import type { Timeline } from './timeline';

interface Props {
  score: Score;
  track: Timeline;
  part: string;
  position: number;
  transpose: number;
  settings: Settings;
  seek?: (position: number) => void;
}

function pitch(note: WrittenEvent, transpose: number, settings: Settings) {
  if (note.midi === null) return null;
  if (!transpose && note.spelling) {
    const { step, alter, octave } = note.spelling;
    return { letter: step as Letter, accidental: alter, octave };
  }
  return spellInKey(note.midi + transpose, settings.key);
}

export function Notation({ score, track, part, position, transpose, settings, seek }: Props) {
  const { t, lang } = useI18n();
  const index = track.measures.findIndex((bar) => bar.end > position);
  const bar = track.measures[index < 0 ? track.measures.length - 1 : index];
  const measure = score.measures[bar.index];
  const rows = useMemo(() => {
    const voices = new Map<string, WrittenEvent[]>();
    for (const event of measure.events) {
      if (event.part !== part) continue;
      const key = event.staff + ' / ' + event.voice;
      if (!voices.has(key)) voices.set(key, []);
      voices.get(key)!.push(event);
    }
    return [...voices].flatMap(([voice, events]) => {
      const lines: { end: number; notes: WrittenEvent[] }[] = [];
      for (const event of events.sort((a, b) => a.onset - b.onset)) {
        let line = lines.find((item) => item.end <= event.onset);
        if (!line) {
          line = { end: 0, notes: [] };
          lines.push(line);
        }
        line.notes.push(event);
        line.end = event.onset + event.duration;
      }
      return lines.map((line, i) => ({ id: voice + '-' + i, notes: line.notes }));
    });
  }, [measure, part]);
  const percent = (time: number) => (100 * (time - bar.start)) / (bar.end - bar.start);
  return (
    <section className="score-notation">
      <strong>
        {t.bar} {bar.number}
      </strong>
      <div className="score-lines">
        {rows.map((row) => (
          <div key={row.id} className="score-line">
            {row.notes.map((note) => {
              const start = track.seconds(bar.tick + note.onset);
              const end = track.seconds(bar.tick + note.onset + note.duration);
              const target = pitch(note, transpose, settings);
              const label = target ? compactNote(target, settings.naming, lang) : t.rest;
              return (
                <button
                  key={note.id}
                  title={label}
                  aria-current={position >= start && position < end}
                  style={{ left: percent(start) + '%', width: percent(end) - percent(start) + '%' }}
                  disabled={!seek}
                  onClick={() => seek?.(start)}
                >
                  <strong>{label}</strong>
                  {note.lyric && <span>{note.lyric}</span>}
                </button>
              );
            })}
          </div>
        ))}
        <div className="score-cursor" style={{ left: percent(position) + '%' }} />
      </div>
    </section>
  );
}
