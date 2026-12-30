import { useEffect, useMemo, useState } from 'react';
import type { PitchStore } from '../audio/pitchStore';
import { spellInKey } from '../engine/mock';
import { useI18n } from '../i18n/context';
import { compactNote } from '../music/naming';
import type { Settings } from '../settings';
import type { Player, Playback } from './player';
import { overlapping, Scoring } from './scoring';
import type { Timeline } from './timeline';

interface Props {
  notes: Timeline['events'];
  config: Playback;
  settings: Settings;
  store: PitchStore;
  title: string;
  part: string;
  running: boolean;
  observe: () => ReturnType<Player['observation']> | undefined;
}
type Report = ReturnType<Scoring['report']> & {
  title: string;
  part: string;
  speed: number;
  transpose: number;
  a4: number;
};
function download(report: Report) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
  );
  link.download = 'ktone-report.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
function signed(value: number) {
  return (value > 0 ? '+' : '') + Math.round(value);
}

export function Feedback({ notes, config, settings, store, title, part, running, observe }: Props) {
  const { t } = useI18n();
  const chords = useMemo(() => overlapping(notes), [notes]);
  const [report, setReport] = useState<Report>();
  const [live, setLive] = useState<ReturnType<Scoring['sample']>>(null);
  const tolerance = settings.zones.yellow;
  const [windowMs, setWindowMs] = useState(120);
  useEffect(() => {
    if (!running || chords) return;
    let scoring: Scoring | undefined;
    let revision = -1;
    let cycle = -1;
    function finish() {
      if (!scoring) return;
      const data = scoring.report();
      if (data.rows.length || data.unexpected)
        setReport({
          ...data,
          title,
          part,
          speed: config.speed,
          transpose: config.transpose,
          a4: config.a4,
        });
    }
    const unsubscribe = store.subscribeFrame((frame) => {
      const position = observe();
      if (!position || !store.history.size) {
        setLive(null);
        return;
      }
      if (!scoring || revision !== position.revision || cycle !== position.cycle) {
        finish();
        revision = position.revision;
        cycle = position.cycle;
        scoring = new Scoring(notes, config, tolerance, windowMs);
      }
      setLive(scoring.sample(position.time, frame));
    });
    return () => {
      unsubscribe();
      finish();
      setLive(null);
    };
  }, [running, chords, notes, config, tolerance, windowMs, observe, store, title, part]);

  function timing(ms: number | null, windowMs: number) {
    if (ms === null) return t.noData;
    const label = ms < -windowMs ? t.early : ms > windowMs ? t.late : t.onTime;
    return label + ' ' + signed(ms) + ' ms';
  }
  return (
    <>
      {!chords && (
        <label>
          {t.timing}{' '}
          <select
            disabled={running}
            value={windowMs}
            onChange={(event) => setWindowMs(Number(event.target.value))}
          >
            {[60, 120, 180, 240].map((ms) => (
              <option key={ms} value={ms}>
                ±{ms} ms
              </option>
            ))}
          </select>
        </label>
      )}
      {chords && <p>{t.chords}</p>}
      {running && live && (
        <output>
          {live.error === null ? t.waiting : signed(live.error) + ' ' + t.cents} ·{' '}
          {timing(live.onsetMs, windowMs)}
        </output>
      )}
      {!running && report && (
        <ReportView
          key={report.part + report.rows.length}
          report={report}
          settings={settings}
          remove={() => setReport(undefined)}
          timing={timing}
        />
      )}
    </>
  );
}

function ReportView({
  report,
  settings,
  remove,
  timing,
}: {
  report: Report;
  settings: Settings;
  remove: () => void;
  timing: (ms: number | null, windowMs: number) => string;
}) {
  const { t, lang } = useI18n();
  const [page, setPage] = useState(0);
  const { rows } = report;
  const total = (field: 'duration' | 'voiced' | 'observed' | 'accurate' | 'judged' | 'cents') =>
    rows.reduce((sum, row) => sum + row[field], 0);
  function percent(value: number, duration: number) {
    return duration ? Math.round((100 * value) / duration) + '%' : t.noData;
  }
  function stats(
    duration: number,
    observed: number,
    voiced: number,
    accurate: number,
    judged: number,
    cents: number,
  ) {
    return (
      <>
        {t.observed} {percent(observed, duration)} · {t.voiced} {percent(voiced, duration)} ·{' '}
        {t.withinTolerance} ±{report.tolerance} {t.cents} {percent(accurate, judged)}{' '}
        {judged > 0 && '(' + signed(cents / judged) + ' ' + t.cents + ')'}
      </>
    );
  }
  return (
    <details>
      <summary>
        {t.report} · {report.part} · ±{report.windowMs} ms
      </summary>
      <p>
        {stats(
          total('duration'),
          total('observed'),
          total('voiced'),
          total('accurate'),
          total('judged'),
          total('cents'),
        )}
      </p>
      <p>
        {t.missed} {rows.filter((row) => row.missed).length} · {t.extra} {report.unexpected}
      </p>
      <div className="practice-controls">
        <button className="btn" onClick={() => download(report)}>
          {t.download}
        </button>
        <button className="btn" onClick={remove}>
          {t.deleteScore}
        </button>
      </div>
      {rows.length > 20 && (
        <div className="practice-controls">
          <button className="btn" disabled={!page} onClick={() => setPage(page - 1)}>
            ←
          </button>
          {page + 1} / {Math.ceil(rows.length / 20)}
          <button
            className="btn"
            disabled={(page + 1) * 20 >= rows.length}
            onClick={() => setPage(page + 1)}
          >
            →
          </button>
        </div>
      )}
      {rows.slice(page * 20, page * 20 + 20).map((row) => (
        <p key={row.start}>
          <strong>
            {row.start.toFixed(2)} s ·{' '}
            {compactNote(spellInKey(row.midi, settings.key), settings.naming, lang)}
          </strong>{' '}
          · {row.missed ? t.missed : timing(row.onsetMs, report.windowMs)}
          <br />
          {stats(row.duration, row.observed, row.voiced, row.accurate, row.judged, row.cents)}
        </p>
      ))}
    </details>
  );
}
