import { useEffect, useMemo, useState } from 'react';
import { Inputs } from '../party/Inputs';
import { CentsGauge } from '../components/CentsGauge';
import { MicIcon, PlayIcon } from '../components/icons';
import { NoteDisplay } from '../components/NoteDisplay';
import type { PitchStore } from '../audio/pitchStore';
import { useI18n } from '../i18n/context';
import type { Settings } from '../settings';
import type { Score } from './model';
import { Feedback } from './Feedback';
import { Notation } from './Notation';
import { beats, timeline } from './timeline';
import { usePlayer } from './usePlayer';

interface Props {
  visible: boolean;
  score: Score;
  onPlayback: (running: boolean) => void;
  settings: Settings;
  store: PitchStore;
  listening: boolean;
  starting: boolean;
  toggleMic: () => void;
  micError?: string;
}

export function Practice({
  visible,
  score,
  onPlayback,
  settings,
  store,
  listening,
  starting,
  toggleMic,
  micError,
}: Props) {
  const { t } = useI18n();
  const track = useMemo(() => timeline(score), [score]);
  const [ensemble, setEnsemble] = useState(false);
  const [part, setPart] = useState(score.parts[0].id);
  const grid = useMemo(() => beats(score, track, part), [score, track, part]);
  const [speed, setSpeed] = useState(1);
  const [transpose, setTranspose] = useState(0);
  const [loop, setLoop] = useState(false);
  const [first, setFirst] = useState(0);
  const [last, setLast] = useState(track.measures.length - 1);
  const [click, setClick] = useState(false);
  const [countIn, setCountIn] = useState(false);
  const [silent, setSilent] = useState(false);
  const [solo, setSolo] = useState('');
  const [enabled, setEnabled] = useState(
    () => new Set(score.parts.filter((p) => !p.muted).map((p) => p.id)),
  );
  const config = useMemo(
    () => ({
      speed,
      transpose,
      loop,
      a4: settings.a4Hz,
      audible: silent ? new Set<string>() : solo ? new Set([solo]) : enabled,
      click: click && !silent,
      countIn: countIn && !silent,
      from: loop ? track.measures[first].start : 0,
      to: loop ? track.measures[last].end : track.duration,
    }),
    [
      speed,
      transpose,
      loop,
      settings.a4Hz,
      silent,
      solo,
      enabled,
      click,
      countIn,
      track,
      first,
      last,
    ],
  );
  const player = usePlayer(track, grid, config, visible);
  const { position, countdown } = player;
  useEffect(() => {
    onPlayback(player.running);
    return () => onPlayback(false);
  }, [onPlayback, player.running]);
  const notes = useMemo(
    () => track.events.filter((event) => event.midi !== null && event.part === part),
    [track, part],
  );
  const active = notes.filter((event) => event.start <= position && position < event.end);
  const target = active.length === 1 && !countdown ? active[0].midi! + transpose : null;
  let low = 0;
  let high = grid.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (grid[mid].time <= position) low = mid + 1;
    else high = mid;
  }
  const current = grid[low - 1];
  const bars = useMemo(
    () =>
      track.measures.map((bar, i) => (
        <option key={i} value={i}>
          {bar.number}
        </option>
      )),
    [track],
  );
  return (
    <main className="practice" hidden={!visible}>
      <div className="practice-heading">
        <h2 title={score.title}>{score.title}</h2>
        <label>
          {t.part}
          <select value={part} onChange={(event) => setPart(event.target.value)}>
            {score.parts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="practice-stage">
        <Notation
          score={score}
          track={track}
          part={part}
          position={position}
          transpose={transpose}
          settings={settings}
          seek={player.seek}
        />
      </div>
      <div className="transport">
        <div className="practice-controls">
          <button
            className="btn play-score"
            disabled={player.starting}
            onClick={() => void player.toggle()}
          >
            {player.running ? <span className="pause-icon" aria-hidden="true" /> : <PlayIcon />}
            {player.running ? t.pauseScore : t.playScore}
          </button>
          <output className="beat" data-accent={current?.accent} aria-label={t.metronome}>
            {countdown ||
              (current && Math.floor(((position - current.time) / current.interval) * 100) < 30
                ? '●'
                : '○')}
          </output>
          <button
            className="btn"
            aria-pressed={listening}
            disabled={starting || ensemble}
            onClick={toggleMic}
          >
            <MicIcon /> {t.mic}
          </button>
        </div>
        <input
          type="range"
          aria-label={t.position}
          min={config.from}
          max={config.to}
          step="any"
          value={position}
          onChange={(event) => player.seek(Number(event.target.value))}
        />
      </div>
      <div className="practice-options">
        {player.error && <p role="alert">{t.playbackError}</p>}
        {micError && <p role="alert">{micError}</p>}
        {listening && (
          <div className="practice-readout">
            <NoteDisplay
              store={store}
              naming={settings.naming}
              degreeStyle={settings.degreeStyle}
              hint={t.silence}
            />
            <CentsGauge store={store} zones={settings.zones} targetMidi={target} />
          </div>
        )}
        <Feedback
          notes={notes}
          config={config}
          store={store}
          settings={settings}
          part={part}
          title={score.title}
          observe={player.observe}
          running={player.running && listening}
        />
        <button
          className="btn"
          aria-pressed={ensemble}
          disabled={listening || starting}
          onClick={() => setEnsemble(!ensemble)}
        >
          {settings.lang === 'ru' ? 'Несколько микрофонов' : 'Multiple microphones'}
        </button>
        {ensemble && visible && (
          <Inputs
            settings={settings}
            score={score}
            track={track}
            part={part}
            observe={player.observe}
            speed={speed}
            transpose={transpose}
          />
        )}
        <details className="practice-settings">
          <summary>{t.playbackSettings}</summary>
          {!silent && <p>{t.headphones}</p>}
          <div className="practice-controls">
            <label>
              {t.speed}
              <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
                {[0.5, 0.6, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2].map((value) => (
                  <option key={value} value={value}>
                    {Math.round(value * 100)}%
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t.transpose}
              <select
                value={transpose}
                onChange={(event) => setTranspose(Number(event.target.value))}
              >
                {Array.from({ length: 25 }, (_, i) => (
                  <option key={i} value={i - 12}>
                    {i > 12 ? '+' : ''}
                    {i - 12}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input type="checkbox" checked={loop} onChange={() => setLoop(!loop)} />
              {t.loop}
            </label>
            {loop && (
              <>
                <label>
                  {t.fromBar}
                  <select
                    value={first}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      setFirst(value);
                      setLast(Math.max(value, last));
                    }}
                  >
                    {bars}
                  </select>
                </label>
                <label>
                  {t.toBar}
                  <select
                    value={last}
                    onChange={(event) => {
                      const value = Number(event.target.value);
                      setLast(value);
                      setFirst(Math.min(value, first));
                    }}
                  >
                    {bars}
                  </select>
                </label>
              </>
            )}
          </div>
          <div className="practice-controls">
            <label>
              <input type="checkbox" checked={silent} onChange={() => setSilent(!silent)} />
              {t.silentPractice}
            </label>
            <label>
              <input
                type="checkbox"
                checked={click}
                disabled={silent || !grid.length}
                onChange={() => setClick(!click)}
              />
              {t.metronome}
            </label>
            <label>
              <input
                type="checkbox"
                checked={countIn}
                disabled={silent || !grid.length}
                onChange={() => setCountIn(!countIn)}
              />
              {t.countIn}
            </label>
          </div>
          {!grid.length && <p role="alert">{t.beatLimit}</p>}
          {score.parts.map((item) => (
            <div key={item.id} className="practice-mix">
              <span>{item.name}</span>
              <label>
                <input
                  type="checkbox"
                  disabled={silent || !!solo}
                  checked={config.audible.has(item.id)}
                  onChange={() => {
                    const next = new Set(enabled);
                    if (next.has(item.id)) next.delete(item.id);
                    else next.add(item.id);
                    setEnabled(next);
                  }}
                />
                {t.audible}
              </label>
              <button
                className="btn"
                disabled={silent}
                aria-pressed={solo === item.id}
                onClick={() => setSolo(solo === item.id ? '' : item.id)}
              >
                {t.solo}
              </button>
            </div>
          ))}
        </details>
      </div>
    </main>
  );
}
