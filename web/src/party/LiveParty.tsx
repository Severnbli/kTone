import { useCallback, useEffect, useRef, useState } from 'react';
import { documentVisibility } from '../audio/lifecycle';
import { browserWakeLock, ScreenWakeLock } from '../audio/wakeLock';
import { Brand, ModeTabs } from '../components/ModeTabs';
import { useI18n } from '../i18n/context';
import { listScores, loadScore } from '../score/library';
import { Player, Synth } from '../score/player';
import { Notation } from '../score/Notation';
import { maxScoreBytes, sharedTimeline } from '../score/shared';
import type { Settings } from '../settings';
import { Inputs, Reading } from './Inputs';
import { checkPeers } from './isolation';
import { positionAt } from './clock';
import { demoScore, labels } from './demo';
import { Invitation } from './PartyPreview';
import { useRoom, type Entry, type Transport } from './useRoom';

type Props = { settings: Settings };

export function LiveParty({ settings }: Props) {
  const { lang } = useI18n();
  const copy = labels[lang];
  const [entry, setEntry] = useState<Entry>();
  const [name, setName] = useState('');
  const [code, setCode] = useState(new URLSearchParams(location.search).get('room') ?? '');
  const [failed, setFailed] = useState(false);
  const exit = useCallback((error: boolean) => {
    setFailed(error);
    setEntry(undefined);
  }, []);
  return (
    <div className="app party-preview">
      {entry ? (
        <Session settings={settings} entry={entry} exit={exit} />
      ) : (
        <main className="party-main">
          <Brand />
          <form
            className="party-entry"
            onSubmit={(event) => {
              event.preventDefault();
              setEntry({ name: name.trim(), code: code.trim().toUpperCase() });
            }}
          >
            <h2>{copy.party}</h2>
            <p>
              {lang === 'ru'
                ? 'Участники видят ваше имя, готовность, партию и показания включённых микрофонов. Ведущий делится партитурой со всей комнатой.'
                : 'Members see your name, readiness, part and live pitch readings when you enable microphones. The host shares the score with everyone in the room.'}
            </p>
            <label>
              {copy.name}
              <input
                required
                maxLength={32}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn primary"
              disabled={!name.trim()}
              onClick={() => setEntry({ name: name.trim() })}
            >
              {copy.create}
            </button>
            <label>
              {copy.code}
              <input
                maxLength={10}
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
            <button className="btn" disabled={!name.trim() || !code.trim()}>
              {copy.join}
            </button>
            {failed && (
              <p role="alert">
                {lang === 'ru'
                  ? 'Проверьте код комнаты и подключение.'
                  : 'Check the room code and connection.'}
              </p>
            )}
          </form>
        </main>
      )}
    </div>
  );
}

function Session({
  settings,
  entry,
  exit,
}: Props & { entry: Entry; exit: (failed: boolean) => void }) {
  const { lang, t } = useI18n();
  const copy = labels[lang];
  const { room, shared, id, connected, offset, send, readings } = useRoom(entry, exit);
  const peers = (memberId: number | undefined) =>
    Array.from(readings).flatMap(([owner, samples]) => (owner === memberId ? [] : samples));
  const [library, setLibrary] = useState<Awaited<ReturnType<typeof listScores>>>([]);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(() => performance.now());
  const transport = room?.transport;
  const clock = useRef(offset);
  useEffect(() => {
    clock.current = offset;
  }, [offset]);
  const [audio, setAudio] = useState<AudioContext>();
  useEffect(() => {
    if (!audio) return;
    return () => {
      void audio.close();
    };
  }, [audio]);
  useEffect(() => {
    if (!connected || !audio || !transport?.playing || !shared) return;
    const { track, score } = shared;
    const player = new Player(new Synth(audio), track, [], {
      ...transport,
      from: 0,
      to: track.duration,
      audible: new Set(score.parts.map((p) => p.id)),
      click: false,
      countIn: true,
      a4: settings.a4Hz,
    });
    const start = () =>
      audio.currentTime +
      (transport.startedAt - performance.now() - clock.current) / 1000 -
      (audio.baseLatency || 0) -
      (audio.outputLatency || 0);
    let deadline = start();
    player.play(transport.position, true, deadline);
    const timer = setInterval(() => {
      const next = start();
      if (
        Math.abs(next - deadline) > 0.05 &&
        (audio.currentTime < deadline - 0.15 ||
          (player.position < 0.05 && audio.currentTime > deadline))
      ) {
        deadline = next;
        player.play(transport.position, true, deadline);
      }
      player.pump();
    }, 25);
    return () => {
      clearInterval(timer);
      player.pause();
    };
  }, [audio, connected, shared, settings.a4Hz, transport]);
  useEffect(() => {
    if (id === 0)
      listScores()
        .then(setLibrary)
        .catch(() => setError(true));
  }, [id]);
  useEffect(() => {
    if (!connected) return;
    setNow(performance.now());
    const timer = setInterval(() => setNow(performance.now()), 40);
    return () => clearInterval(timer);
  }, [connected]);
  const duration = shared?.track.duration ?? 0;
  const serverNow = connected ? now + offset : (room?.now ?? 0);
  const position = transport ? positionAt(transport, serverNow, duration) : 0;
  const playing = !!transport?.playing && position < duration;
  const keepAwake = connected && playing;
  useEffect(() => {
    if (!keepAwake) return;
    const lock = new ScreenWakeLock(browserWakeLock(), documentVisibility());
    lock.set('practice', true);
    return () => lock.dispose();
  }, [keepAwake]);
  const local = room?.members.find((member) => member.id === id);
  if (!room || !local) return <p role="status">{copy.waiting}</p>;
  const host = id === 0;
  const control = host && connected;
  const scoreRevision = room.scoreRevision;
  const score = shared?.revision === scoreRevision ? shared.score : undefined;
  const track = shared?.track;
  const countdown = transport?.playing
    ? Math.min(3, Math.ceil((transport.startedAt - serverNow) / 500))
    : 0;
  function configure(change: Partial<Transport>) {
    if (!transport || !control) return;
    const { speed, transpose, loop } = transport;
    const next = { position, speed, transpose, loop, playing, ...change };
    if (next.position === duration) next.playing = false;
    send({ type: 'transport', scoreRevision, ...next });
  }
  async function share(value: string) {
    try {
      const selected = value === 'demo' ? demoScore : await loadScore(Number(value));
      const data = JSON.stringify(selected);
      if (new TextEncoder().encode(data).length > maxScoreBytes) throw new Error();
      const score = JSON.parse(data);
      sharedTimeline(score);
      send({ type: 'score', score });
      setError(false);
    } catch {
      setError(true);
    }
  }
  return (
    <>
      <header className="topbar">
        <Brand />
        <ModeTabs
          mode={room.mode}
          onChange={
            control
              ? (mode) => {
                  if (mode === 'practice' && !score)
                    document.getElementById('shared-score')?.focus();
                  else send({ type: 'mode', mode });
                }
              : undefined
          }
        />
        <button
          className="chip"
          onClick={() => {
            send({ type: host ? 'end' : 'leave' });
            exit(false);
          }}
        >
          {host ? copy.end : copy.leave}
        </button>
      </header>
      <main className="party-main">
        <h2>
          {copy.party} · {room.code}
        </h2>
        {!connected && <p role="status">{copy.lost}</p>}
        {!host && <p>{copy.managed}</p>}
        <div className="party-layout">
          <section role="tabpanel" id={room.mode + '-panel'} aria-labelledby={room.mode + '-tab'}>
            {connected && (
              <Inputs
                settings={settings}
                room={room}
                peers={room.members.some((m) => m.id !== id && m.connected) ? peers(id) : undefined}
                offset={offset}
                send={send}
                part={local.part}
                score={score}
                track={track}
              />
            )}
            {host && <Invitation code={room.code} />}
            {host && (
              <label>
                {copy.choose}
                <select
                  id="shared-score"
                  disabled={!connected}
                  value=""
                  onChange={(event) => share(event.target.value)}
                >
                  <option value="" disabled>
                    {score?.title || copy.choose}
                  </option>
                  <option value="demo">{demoScore.title}</option>
                  {library.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {error && (
              <p role="alert">
                {lang === 'ru'
                  ? 'Не удалось открыть партитуру для группы.'
                  : 'Unable to share this score.'}
              </p>
            )}
            {room.mode === 'practice' && score && track && transport && (
              <>
                <h3>
                  {score.title} {countdown > 0 && <output>{countdown}</output>}
                </h3>
                <Notation
                  score={score}
                  track={track}
                  settings={settings}
                  part={local.part || score.parts[0].id}
                  position={position}
                  transpose={transport.transpose}
                  seek={control ? (position) => configure({ position }) : undefined}
                />
                <div className="practice-controls">
                  {host && (
                    <button
                      className="btn"
                      aria-pressed={!!audio}
                      onClick={() => {
                        if (audio) setAudio(undefined);
                        else {
                          const context = new AudioContext();
                          setAudio(context);
                          void context.resume().catch(() => setError(true));
                        }
                      }}
                    >
                      {lang === 'ru' ? 'Звук партитуры' : 'Score audio'}
                    </button>
                  )}
                  <button
                    className="btn primary"
                    disabled={!control}
                    onClick={() =>
                      configure({
                        playing: !playing,
                        position: position === duration ? 0 : position,
                      })
                    }
                  >
                    {playing ? t.pauseScore : t.playScore}
                  </button>
                  <label>
                    {t.loop}
                    <input
                      type="checkbox"
                      disabled={!control}
                      checked={transport.loop}
                      onChange={(event) => configure({ loop: event.target.checked })}
                    />
                  </label>
                  <label>
                    {t.speed}
                    <select
                      disabled={!control}
                      value={transport.speed}
                      onChange={(event) => configure({ speed: Number(event.target.value) })}
                    >
                      {[0.5, 0.75, 1, 1.25, 1.5, 2].map((speed) => (
                        <option key={speed} value={speed}>
                          {speed * 100}%
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t.transpose}
                    <select
                      disabled={!control}
                      value={transport.transpose}
                      onChange={(event) => configure({ transpose: Number(event.target.value) })}
                    >
                      {Array.from({ length: 25 }, (_, i) => (
                        <option key={i} value={i - 12}>
                          {i - 12}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <input
                  aria-label={t.position}
                  type="range"
                  min={0}
                  max={duration}
                  step="any"
                  value={position}
                  disabled={!control}
                  onChange={(event) => configure({ position: Number(event.target.value) })}
                />
              </>
            )}
            <button
              className="btn"
              aria-pressed={local.ready}
              disabled={!connected}
              onClick={() => send({ type: 'ready', ready: !local.ready })}
            >
              {copy.ready}
            </button>
          </section>
          <section className="party-roster panel">
            <h2>{copy.control}</h2>
            {room.members.map((member) => (
              <div className="member" key={member.id}>
                <div>
                  <strong>{member.name}</strong>
                  <small>
                    {member.id === 0 ? copy.host : copy.guest}
                    {member.id === id && ' · ' + copy.you}
                  </small>
                </div>
                <div>
                  {score?.parts.find((part) => part.id === member.part)?.name}
                  {member.id !== id &&
                    connected &&
                    readings
                      .get(member.id)
                      ?.filter((s) => serverNow - s.at < 1000)
                      .map((s) => (
                        <Reading
                          key={s.input}
                          sample={checkPeers(s, peers(member.id))}
                          settings={settings}
                          score={score}
                          track={track}
                          transpose={transport?.transpose}
                          time={
                            transport?.playing && s.at >= transport.startedAt
                              ? positionAt(transport, s.at, duration)
                              : undefined
                          }
                        />
                      ))}
                  <small>
                    {!member.connected ? copy.lost : member.ready ? copy.ready : copy.waiting}
                  </small>
                </div>
                {control && (
                  <div className="member-controls">
                    {score && (
                      <select
                        aria-label={t.part + ' ' + member.name}
                        value={member.part}
                        onChange={(event) =>
                          send({
                            type: 'assign',
                            id: member.id,
                            part: event.target.value,
                            scoreRevision,
                          })
                        }
                      >
                        <option value="">{member.id === 0 ? copy.conduct : t.part}</option>
                        {score.parts.map((part) => (
                          <option key={part.id} value={part.id}>
                            {part.name}
                          </option>
                        ))}
                      </select>
                    )}
                    {member.id !== 0 && (
                      <button
                        className="btn"
                        aria-label={copy.remove + ' ' + member.name}
                        onClick={() => send({ type: 'remove', id: member.id })}
                      >
                        {copy.remove}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </section>
        </div>
      </main>
    </>
  );
}
