import { useI18n } from '../i18n/context';
import { spellInKey } from '../engine/mock';
import { compactNote } from '../music/naming';
import type { Settings } from '../settings';
import type { Take } from './audio';
import { PHRASE_DURATION, PHRASE_NOTES } from './exercise';
import { practiceStrings } from './strings';

export interface NumberedTake {
  number: number;
  audio: Take;
}

const x = (time: number) => (time / PHRASE_DURATION) * 100;
const seconds = Array.from({ length: Math.ceil(PHRASE_DURATION) }, (_, i) => i);

function trace(points: Take['points'], y: (midi: number) => number): string {
  let path = '';
  let lastTime = -Infinity;
  for (const { time, midi } of points) {
    if (midi === null || !Number.isFinite(midi)) {
      lastTime = -Infinity;
      continue;
    }
    const position = `${x(time).toFixed(2)} ${y(midi).toFixed(2)}`;
    // A zero-length stroke with round caps also shows a single voiced frame.
    path += time - lastTime > 0.12 ? `M${position}l0 0` : `L${position}`;
    lastTime = time;
  }
  return path;
}

export function PhraseChart({
  takes,
  settings,
  showCursor,
}: {
  takes: NumberedTake[];
  settings: Settings;
  showCursor: boolean;
}) {
  const { lang } = useI18n();
  const s = practiceStrings[lang];
  const pitches: number[] = PHRASE_NOTES.map((note) => note.midi);
  for (const { audio } of takes) {
    for (const { midi } of audio.points) {
      if (midi !== null && Number.isFinite(midi)) pitches.push(midi);
    }
  }
  const low = Math.floor(Math.min(...pitches)) - 1;
  const high = Math.ceil(Math.max(...pitches)) + 1;
  const y = (midi: number) => ((high - midi) / (high - low)) * 100;
  const ticks: number[] = [];
  for (let midi = low; midi <= high; midi += Math.ceil((high - low) / 6)) ticks.push(midi);
  const name = (midi: number) => compactNote(spellInKey(midi, settings.key), settings.naming, lang);
  const duration = `${PHRASE_DURATION.toLocaleString(lang)} ${s.seconds}`;
  const referenceNotes = PHRASE_NOTES.map((note) => name(note.midi)).join(' · ');

  return (
    <figure className="panel phrase-chart" data-testid="practice-chart">
      <figcaption>
        <h2>{s.chart}</h2>
        <span>{duration}</span>
      </figcaption>
      <div
        className="phrase-axes"
        role="img"
        aria-label={`${s.chart}. ${s.reference}: ${referenceNotes}. ${duration}`}
      >
        <div className="phrase-plot">
          {ticks.map((midi) => (
            <span key={midi} className="phrase-pitch-label" style={{ top: `${y(midi)}%` }}>
              {name(midi)}
            </span>
          ))}
          {seconds.map((time) => (
            <span key={time} className="phrase-time-label" style={{ left: `${x(time)}%` }}>
              {time} {s.seconds}
            </span>
          ))}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {ticks.map((midi) => (
              <line key={midi} className="phrase-grid" x1="0" x2="100" y1={y(midi)} y2={y(midi)} />
            ))}
            {seconds.map((time) => (
              <line key={time} className="phrase-grid" x1={x(time)} x2={x(time)} y1="0" y2="100" />
            ))}
            {PHRASE_NOTES.map((note) => (
              <line
                key={note.start}
                className="phrase-reference"
                x1={x(note.start)}
                x2={x(note.start + note.duration)}
                y1={y(note.midi)}
                y2={y(note.midi)}
              />
            ))}
            {takes
              .slice()
              .reverse()
              .map(({ number, audio }) => (
                <path
                  key={number}
                  className={number === takes[0].number ? 'phrase-current' : 'phrase-previous'}
                  d={trace(audio.points, y)}
                  data-testid={`practice-curve-${number}`}
                />
              ))}
          </svg>
          {showCursor && (
            <span
              className="phrase-playhead"
              aria-hidden="true"
              data-testid="practice-playhead"
              style={{ animationDuration: `${PHRASE_DURATION}s` }}
            />
          )}
        </div>
      </div>
      <ul className="phrase-legend">
        <li>
          <i className="phrase-key reference" aria-hidden="true" />
          <span>
            {s.reference} · {referenceNotes}
          </span>
        </li>
        {takes.map(({ number }, i) => (
          <li key={number}>
            <i className={`phrase-key ${i === 0 ? 'current' : 'previous'}`} aria-hidden="true" />
            {s.take} {number}
          </li>
        ))}
      </ul>
    </figure>
  );
}
