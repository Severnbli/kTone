import './inputs.css';
import { spellInKey } from '../engine/mock';
import { formatNote } from '../music/naming';
import { useEffect, useRef, useState } from 'react';
import { listAudioInputs, type AudioInput } from '../audio/devices';
import { useI18n } from '../i18n/context';
import type { Settings } from '../settings';
import type { Score } from '../score/model';
import type { Timeline } from '../score/timeline';
import { CalibrationPanel } from './Calibration';
import { checkPeers, classify, record, type Evidence, type Session } from './isolation';
import { capture } from './capture';
import type { Sample } from './pitch';
import { positionAt, targetAt } from './clock';
import { labels } from './demo';
import type { Snapshot } from './useRoom';

type Props = {
  settings: Settings;
  score?: Score;
  track?: Timeline;
  part: string;
  room?: Snapshot;
  peers?: Sample[];
  offset?: number;
  send?: (message: object) => void;
  observe?: () => { time: number; revision: number; cycle: number } | null | undefined;
  speed?: number;
  transpose?: number;
};
type Route = { device: string; channels: number; parts: string[]; delay: number };

export function Inputs({
  settings,
  score,
  track,
  part,
  room,
  peers,
  offset = 0,
  send,
  observe,
  speed = 1,
  transpose = 0,
}: Props) {
  const { lang, t } = useI18n();
  const [devices, setDevices] = useState<AudioInput[]>([]);
  const [routes, setRoutes] = useState<Route[]>([{ device: '', channels: 1, parts: [], delay: 0 }]);
  const [active, setActive] = useState(false);
  const [error, setError] = useState(false);
  const [summary, setSummary] = useState<Map<number, { hits: number; total: number }>>(new Map());
  const [samples, setSamples] = useState<{ sample: Sample; time?: number; evidence?: Evidence }[]>(
    [],
  );
  const [session, setSession] = useState<Session>();
  const calibration = useRef<Session>();
  const clipped = useRef(new Set<number>());
  const remote = useRef(peers);
  const previous = useRef(new Map<number, Evidence>());
  useEffect(() => {
    remote.current = peers;
  }, [peers]);
  const controller = useRef<AbortController>();
  const latest = useRef(new Map<number, Sample>());
  const sequence = useRef(0);
  const lastSent = useRef(new Map<number, number>());
  const total = routes.reduce((n, r) => n + r.channels, 0);
  const revision = room?.revision;
  const transport = room?.transport;
  const observation = useRef<string>();

  const primary = room ? part : (routes[0].parts[0] ?? part);

  function changeSession(next?: Session) {
    calibration.current = next;
    setSession(next);
    latest.current.clear();
    clipped.current.clear();
    previous.current.clear();
    setSamples([]);
    setSummary(new Map());
    if (send && revision !== undefined)
      send({ type: 'pitch', sequence: ++sequence.current, revision, samples: [] });
  }

  function stop() {
    controller.current?.abort();
    controller.current = undefined;
    calibration.current = undefined;
    setSession(undefined);
    clipped.current.clear();
    previous.current.clear();
    latest.current.clear();
    setActive(false);
    setSamples([]);
  }
  useEffect(() => {
    function hide() {
      if (document.hidden) stop();
    }
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', stop);
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    let pending: typeof samples = [];
    const timer = setInterval(() => {
      const now = performance.now();
      const current = Array.from(latest.current.values())
        .filter((s) => now - s.at < 500)
        .map((s) => ({
          ...s,
          at: s.at + offset,
          part: s.input === 0 ? primary : score?.parts.some((p) => p.id === s.part) ? s.part : '',
        }));

      latest.current.clear();
      const setup = calibration.current;
      const frames = setup
        ? current.map((s) => ({ ...s, clipped: clipped.current.has(s.input) }))
        : [];
      clipped.current.clear();
      if (setup && setup.solo.length < total) {
        pending = [];
        if (setup.batches) {
          const next = record(setup, total, frames);
          calibration.current = next;
          setSession(next);
        }
        return;
      }
      const evidence = setup ? classify(frames, setup) : [];
      current.forEach((s, i) => {
        const before = previous.current.get(s.input);
        if (setup) previous.current.set(s.input, evidence[i]);
        if (evidence[i] === 'valid' && (before === 'bleed' || before === 'uncertain'))
          evidence[i] = 'uncertain';
        if (evidence[i] === 'bleed' || evidence[i] === 'uncertain') {
          s.state = 'uncertain';
          s.frequency = 0;
        }
      });
      const observed = observe?.();
      const run = observed
        ? observed.revision + ':' + observed.cycle
        : transport?.playing
          ? String(transport.startedAt)
          : undefined;
      const readings = current.map((s, i) => {
        const time = observed
          ? observed.time - ((now - s.at) * speed) / 1000
          : track && transport?.playing && s.at >= transport.startedAt
            ? positionAt(transport, s.at, track.duration)
            : undefined;
        return { sample: s, time, evidence: evidence[i] };
      });
      // Allow one publishing interval for other devices to report the same
      // instant. Send local evidence immediately to avoid a feedback loop.
      const grade = remote.current ? pending : readings;
      pending = remote.current ? readings : [];
      const checked = grade.map((row) => ({
        ...row,
        sample: checkPeers(row.sample, remote.current ?? []),
      }));
      setSamples(checked);
      if (run && track) {
        const reset = observation.current !== run;
        observation.current = run;
        setSummary((previous) => {
          const next = reset
            ? new Map<number, { hits: number; total: number }>()
            : new Map(previous);
          for (const { sample, time } of checked) {
            const target = targetAt(track, sample.part, time, transport?.transpose ?? transpose);
            if (target === undefined || sample.state !== 'voiced') continue;
            const row = next.get(sample.input) ?? { hits: 0, total: 0 };
            const cents = 1200 * Math.log2(sample.frequency / settings.a4Hz) - 100 * (target - 69);
            next.set(sample.input, {
              hits: row.hits + Number(Math.abs(cents) <= settings.zones.green),
              total: row.total + 1,
            });
          }
          return next;
        });
      }
      if (send && revision !== undefined && current.length) {
        const batch = current.filter((s) => s.at > (lastSent.current.get(s.input) ?? -Infinity));
        batch.forEach((s) => lastSent.current.set(s.input, s.at));
        if (batch.length)
          send({
            type: 'pitch',
            sequence: ++sequence.current,
            revision,
            samples: batch,
          });
      }
    }, 200);
    return () => clearInterval(timer);
  }, [
    active,
    total,
    offset,
    primary,
    revision,
    score,
    send,
    observe,
    track,
    transport,
    speed,
    transpose,
    settings,
  ]);
  useEffect(() => {
    if (!active || !send || revision === undefined) return;
    const counter = sequence;
    return () => send({ type: 'pitch', sequence: ++counter.current, revision, samples: [] });
  }, [active, send, revision]);

  useEffect(() => {
    setRoutes((current) =>
      current.map((r) => ({
        ...r,
        parts: r.parts.map((p) => (score?.parts.some((item) => item.id === p) ? p : '')),
      })),
    );
  }, [score]);

  async function start() {
    setError(false);
    setActive(true);
    const abort = new AbortController();
    controller.current = abort;
    function failed() {
      if (abort.signal.aborted) return;
      stop();
      setError(true);
    }
    try {
      let first = 0;
      const used = new Set<string>();
      for (const route of routes) {
        const base = first;
        const device = await capture(
          settings,
          route.device,
          route.channels,
          base,
          abort.signal,
          (s, overloaded) => {
            if (overloaded && calibration.current) clipped.current.add(s.input);
            latest.current.set(s.input, {
              ...s,
              at: s.at - route.delay,
              part: route.parts[s.input - base] ?? '',
            });
          },
          failed,
        );
        if (routes.length > 1 && (!device || used.has(device))) throw new Error('Duplicate device');
        if (device) used.add(device);
        first += route.channels;
      }
      const list = await listAudioInputs(navigator.mediaDevices);
      if (abort.signal.aborted) return;
      setDevices(list.inputs);
      if (routes.length === 1 && !routes[0].device && list.inputs.some((d) => used.has(d.deviceId)))
        setRoutes([{ ...routes[0], device: Array.from(used)[0] }]);
    } catch {
      failed();
    }
  }
  function update(index: number, change: Partial<Route>) {
    setRoutes(routes.map((r, i) => (i === index ? { ...r, ...change } : r)));
  }
  return (
    <div className="party-inputs">
      {routes.map((r, i) => (
        <fieldset key={i} disabled={active}>
          <legend>
            {t.mic} {i + 1}
          </legend>
          <select
            aria-label={t.mic + ' ' + (i + 1)}
            value={r.device}
            onChange={(e) => update(i, { device: e.target.value })}
          >
            {routes.length === 1 && <option value="">{t.micDefault}</option>}
            {devices
              .filter(
                (d) =>
                  d.deviceId === r.device || !routes.some((other) => other.device === d.deviceId),
              )
              .map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || t.mic}
                </option>
              ))}
          </select>
          <label>
            {lang === 'ru' ? 'Каналы' : 'Channels'}{' '}
            <select
              value={r.channels}
              onChange={(e) => update(i, { channels: Number(e.target.value) })}
            >
              {Array.from({ length: 4 - total + r.channels }, (_, j) => (
                <option key={j} value={j + 1}>
                  {j + 1}
                </option>
              ))}
            </select>
          </label>
          <label>
            {lang === 'ru' ? 'Задержка (мс)' : 'Delay (ms)'}{' '}
            <input
              type="number"
              min={0}
              max={500}
              value={r.delay}
              onChange={(e) =>
                update(i, { delay: Math.max(0, Math.min(500, Number(e.target.value))) })
              }
            />
          </label>
          {score &&
            Array.from({ length: r.channels }, (_, j) =>
              room && !i && !j ? null : (
                <label key={j}>
                  {t.part} {j + 1}
                  <select
                    value={r.parts[j] ?? (!i && !j ? part : '')}
                    onChange={(e) => {
                      const parts = r.parts.slice();
                      parts[j] = e.target.value;
                      update(i, { parts });
                    }}
                  >
                    <option value="">{t.part}</option>
                    {score.parts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              ),
            )}
          {i > 0 && (
            <button
              className="btn"
              onClick={() => setRoutes(routes.filter((other) => other !== r))}
            >
              {labels[lang].remove}
            </button>
          )}
        </fieldset>
      ))}
      {!active &&
        total < 4 &&
        routes[0].device &&
        devices
          .filter((d) => !routes.some((r) => r.device === d.deviceId))
          .slice(0, 1)
          .map((d) => (
            <button
              className="btn"
              key={d.deviceId}
              onClick={() =>
                setRoutes([...routes, { device: d.deviceId, channels: 1, parts: [], delay: 0 }])
              }
            >
              + {t.mic}
            </button>
          ))}
      <button className="btn primary" onClick={active ? stop : start}>
        {active ? t.stop : t.start} · {t.mic}
      </button>
      {active && <CalibrationPanel count={total} session={session} change={changeSession} />}
      {error && <p role="alert">{t.micError}</p>}
      {Array.from(summary, ([input, row]) => (
        <small key={input}>
          {t.mic} {input + 1} · {lang === 'ru' ? 'Точные отсчёты' : 'In-tune samples'} ±
          {settings.zones.green} ¢ · {row.hits}/{row.total}
        </small>
      ))}
      {samples.map(({ sample: s, time, evidence }) => {
        return (
          <Reading
            key={s.input}
            sample={s}
            evidence={evidence}
            settings={settings}
            score={score}
            track={track}
            time={time}
            transpose={transport?.transpose ?? transpose}
          />
        );
      })}
    </div>
  );
}

export function Reading({
  sample,
  evidence,
  settings,
  score,
  track,
  time,
  transpose = 0,
}: {
  sample: Sample;
  evidence?: Evidence;
  settings: Settings;
  score?: Score;
  track?: Timeline;
  time?: number;
  transpose?: number;
}) {
  const { lang } = useI18n();
  const copy = labels[lang];
  const midi =
    sample.state === 'voiced' ? 69 + 12 * Math.log2(sample.frequency / settings.a4Hz) : 0;
  const note = Math.round(midi);
  const target = targetAt(track, sample.part, time, transpose);
  const cents = Math.round(100 * (midi - (target ?? note)));
  const name = (n: number) => formatNote(spellInKey(n, settings.key), settings.naming, lang).full;
  const zone =
    Math.abs(cents) <= settings.zones.green
      ? 'green'
      : Math.abs(cents) <= settings.zones.yellow
        ? 'yellow'
        : 'red';
  return (
    <div className={'party-reading ' + (sample.state === 'voiced' ? zone : '')}>
      {sample.input + 1} · {score?.parts.find((p) => p.id === sample.part)?.name}{' '}
      {target !== undefined && name(target) + ' → '}
      {sample.state === 'voiced'
        ? name(note) +
          ' ' +
          (cents > 0 ? '+' : '') +
          cents +
          ' ¢ · ' +
          Math.round(sample.clarity * 100) +
          '%'
        : sample.state === 'silent'
          ? target === undefined
            ? copy.silence
            : lang === 'ru'
              ? 'Пропущено'
              : 'Missed'
          : evidence === 'bleed'
            ? lang === 'ru'
              ? 'Слышен другой певец'
              : 'Likely bleed'
            : copy.uncertain}
    </div>
  );
}
