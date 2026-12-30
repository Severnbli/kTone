import { useCallback, useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import { PitchStore } from '../audio/pitchStore';
import { Brand, ModeTabs, type Mode } from '../components/ModeTabs';
import { CentsGauge } from '../components/CentsGauge';
import { NoteDisplay } from '../components/NoteDisplay';
import { Staff } from '../components/Staff';
import { Sheet } from '../components/Sheet';
import { degreeInKey, spellInKey } from '../engine/mock';
import { useI18n } from '../i18n/context';
import { compactNote } from '../music/naming';
import { keySignature, midiToHz, staffStepFor } from '../music/theory';
import { Notation } from '../score/Notation';
import { Player, type Playback } from '../score/player';
import { beats } from '../score/timeline';
import type { Settings } from '../settings';
import { classifyCents } from '../zones';
import { demoScore, labels, participants, roomCode, track, type Member } from './demo';

type Props = { settings: Settings };
type Room = { members: Member[]; localId: number; mode: Mode; hasScore: boolean };

export function Invitation({ code = roomCode }: { code?: string }) {
  const { lang } = useI18n();
  const copy = labels[lang];
  const link = new URL('/party.html', window.location.href);
  link.searchParams.set('room', code);
  const qr = qrcode(0, 'M');
  qr.addData(link.href);
  qr.make();
  return (
    <details className="invite">
      <summary>
        {copy.invite} · {code}
      </summary>
      <a href={link.href}>
        <img src={qr.createDataURL(5, 20)} alt={copy.share} />
        {copy.share}
      </a>
    </details>
  );
}

function Entry({ mode, open }: { mode: Mode; open: (room: Room) => void }) {
  const { lang } = useI18n();
  const copy = labels[lang];
  const [name, setName] = useState('');
  const [code, setCode] = useState(new URLSearchParams(location.search).get('room') ?? '');
  const [invalid, setInvalid] = useState(false);
  function enter(host: boolean) {
    if (!host && code.trim().toUpperCase() !== roomCode) {
      setInvalid(true);
      return;
    }
    open({
      members: participants(name.trim(), host),
      localId: host ? 0 : 1,
      mode,
      hasScore: mode === 'practice',
    });
  }
  return (
    <form
      className="party-entry"
      onSubmit={(event) => {
        event.preventDefault();
        enter(false);
      }}
    >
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
        onClick={() => enter(true)}
      >
        {copy.create}
      </button>
      <label>
        {copy.code} · {roomCode}
        <input
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
            setInvalid(false);
          }}
        />
      </label>
      {invalid && <p role="alert">{copy.wrong}</p>}
      <button className="btn" disabled={!name.trim()}>
        {copy.join}
      </button>
    </form>
  );
}

function Tuner({ member, settings }: Props & { member: Member }) {
  const { lang } = useI18n();
  const copy = labels[lang];
  const store = useMemo(() => new PitchStore(), []);
  const { input, cents, midi } = member;
  useEffect(() => {
    store.reset();
    if (input !== 'voiced') return;
    const note = spellInKey(midi, settings.key);
    const degree = degreeInKey(midi, settings.key);
    const centerMidi = midi + cents / 100;
    store.push(
      {
        note,
        degree,
        inKey: degree !== null,
        stableMidi: midi,
        midi: centerMidi,
        centerMidi,
        cents,
        centerCents: cents,
        centerReady: true,
        frequencyHz: midiToHz(centerMidi, settings.a4Hz),
        clarity: 0.96,
        rms: 0.2,
        staffStep: staffStepFor(note, settings.clef),
      },
      performance.now(),
    );
  }, [store, input, cents, midi, settings]);
  return (
    <div className="party-tuner">
      <div className="readout">
        <NoteDisplay
          store={store}
          naming={settings.naming}
          degreeStyle={settings.degreeStyle}
          hint={input === 'voiced' ? '' : copy[input]}
        />
        <div className="staff-panel">
          <Staff store={store} clef={settings.clef} signature={keySignature(settings.key)} />
        </div>
      </div>
      <div className="panel gauge-panel">
        <CentsGauge store={store} zones={settings.zones} />
      </div>
    </div>
  );
}

function measurement(member: Member, settings: Settings) {
  if (member.input !== 'voiced') return null;
  const zone = classifyCents(member.cents, settings.zones);
  return (
    <strong className={zone}>
      {compactNote(spellInKey(member.midi, settings.key), settings.naming, settings.lang)}
      {' · '}
      {member.cents > 0 ? '+' : ''}
      {member.cents} ¢
    </strong>
  );
}

const initial: Playback = {
  speed: 1,
  transpose: 0,
  loop: false,
  from: 0,
  to: track.duration,
  a4: 440,
  audible: new Set(),
  click: false,
  countIn: false,
};

function Rehearsal({
  room,
  update,
  close,
  settings,
}: Props & {
  room: Room;
  update: (next: Room) => void;
  close: () => void;
}) {
  const { t, lang } = useI18n();
  const copy = labels[lang];
  const [view, setView] = useState(room.localId);
  const [lobby, showLobby] = useState(true);
  const [selecting, setSelecting] = useState(false);
  const [config, setConfig] = useState(initial);
  const [position, setPosition] = useState(0);
  const [running, setRunning] = useState(false);
  const [reports, setReports] = useState<Record<number, string>>({});
  const local = room.members.find((item) => item.id === view)!;
  const host = view === 0;
  const connected = local.input !== 'lost';
  const canControl = host && connected;
  const practice = room.mode === 'practice';
  const player = useMemo(
    () =>
      new Player(
        { now: () => performance.now() / 1000, play: () => {}, cancel: () => {} },
        track,
        beats(demoScore, track, 'P1'),
        initial,
      ),
    [],
  );
  const finish = useCallback(() => {
    setPosition(player.position);
    setRunning(false);
    setReports((previous) => {
      const results = { ...previous };
      for (const singer of room.members) {
        if (singer.part && singer.input === 'voiced') {
          results[singer.id] =
            (singer.cents > 0 ? '+' : '') +
            singer.cents +
            ' ¢ · ' +
            (singer.id ? '+24' : '–12') +
            ' ms';
        }
      }
      return results;
    });
  }, [room.members, player]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      player.pump();
      setPosition(player.position);
      if (!player.running) finish();
    }, 40);
    return () => clearInterval(timer);
  }, [running, player, finish]);

  function setMember(member: Member, changes: Partial<Member>) {
    update({
      ...room,
      members: room.members.map((item) => (item.id === member.id ? { ...item, ...changes } : item)),
    });
  }

  function pause() {
    if (!player.running) return;
    player.pause();
    finish();
  }

  function switchMode(mode: Mode) {
    if (!canControl || mode === room.mode) return;
    if (mode === 'practice' && !room.hasScore) {
      setSelecting(true);
      return;
    }
    pause();
    update({ ...room, mode });
  }

  function configure(change: Partial<Playback>, time = player.position) {
    if (!canControl) return;
    const next = { ...config, ...change };
    player.configure(next, time);
    setConfig(next);
    setPosition(player.position);
  }

  function toggleConnection() {
    if (host) pause();
    setMember(local, { input: connected ? 'lost' : 'off', ready: false });
  }

  function leave() {
    if (host || view === room.localId) {
      pause();
      close();
      return;
    }
    update({ ...room, members: room.members.filter((item) => item.id !== local.id) });
    setView(0);
  }

  const part = local.part || demoScore.parts[0].id;
  const active = track.events.find(
    (item) => item.part === part && item.start <= position && item.end > position,
  );
  const target = active?.midi == null ? null : active.midi + config.transpose;
  function roster(edit: boolean) {
    return room.members.map((member) => (
      <div className="member" key={member.id}>
        <div>
          <strong>{member.name}</strong>
          <small>
            {member.id === 0 ? copy.host : copy.guest}
            {member.id === view && ' · ' + copy.you}
          </small>
        </div>
        <div>
          {practice ? (
            <strong>
              {demoScore.parts.find((item) => item.id === member.part)?.name ?? copy.host}
            </strong>
          ) : (
            member.part && measurement(member, settings)
          )}
          <small>
            {member.input === 'voiced' ? t.mic : copy[member.input]} ·{' '}
            {member.ready ? copy.ready : copy.waiting}
          </small>
        </div>
        {edit && canControl && (
          <div className="member-controls">
            <select
              aria-label={t.part + ' ' + member.name}
              value={member.part}
              onChange={(event) =>
                setMember(member, {
                  part: event.target.value,
                  input: event.target.value ? member.input : 'off',
                })
              }
            >
              {member.id === 0 && <option value="">{copy.conduct}</option>}
              {demoScore.parts.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            {member.id !== 0 && (
              <button
                className="btn"
                aria-label={copy.remove + ' ' + member.name}
                onClick={() =>
                  update({ ...room, members: room.members.filter((item) => item.id !== member.id) })
                }
              >
                {copy.remove}
              </button>
            )}
          </div>
        )}
      </div>
    ));
  }

  return (
    <>
      <header className="topbar">
        <Brand />
        <ModeTabs mode={room.mode} onChange={canControl ? switchMode : undefined} />
        <div className="chips">
          <button className="chip" onClick={() => showLobby(true)}>
            {copy.party} · {room.members.length}
          </button>
        </div>
      </header>
      <main className="party-main">
        <div className="preview-tools">
          <label>
            {copy.view}
            <select value={view} onChange={(event) => setView(Number(event.target.value))}>
              {room.members.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.id ? copy.guest : copy.host}
                </option>
              ))}
            </select>
          </label>
          <button className="btn" onClick={toggleConnection}>
            {connected ? copy.disconnect : copy.reconnect}
          </button>
        </div>
        {!host && <p>{copy.managed}</p>}
        {!connected && <p role="status">{copy.lost}</p>}
        <div className="party-layout">
          <section id={room.mode + '-panel'} role="tabpanel" aria-labelledby={room.mode + '-tab'}>
            <h2>
              {local.name} · {host ? copy.host : copy.guest}
            </h2>
            {!practice && local.part && <Tuner member={local} settings={settings} />}
            {!practice && !local.part && <p>{copy.conduct}</p>}
            {practice && (
              <>
                <h3>
                  {demoScore.title} ·{' '}
                  {local.part
                    ? demoScore.parts.find((item) => item.id === part)?.name
                    : copy.conduct}
                </h3>
                <Notation
                  score={demoScore}
                  track={track}
                  settings={settings}
                  part={part}
                  position={position}
                  transpose={config.transpose}
                  seek={canControl ? (time) => configure({}, time) : undefined}
                />
                <div className="practice-controls">
                  <button
                    className="btn primary"
                    disabled={!canControl}
                    onClick={() => {
                      if (running) pause();
                      else {
                        player.play(position);
                        setRunning(true);
                      }
                    }}
                  >
                    {running ? t.pauseScore : t.playScore}
                  </button>
                  <label>
                    {t.loop}
                    <input
                      type="checkbox"
                      disabled={!canControl}
                      checked={config.loop}
                      onChange={(event) => configure({ loop: event.target.checked })}
                    />
                  </label>
                  <label>
                    {t.speed}
                    <select
                      value={config.speed}
                      disabled={!canControl}
                      onChange={(event) => configure({ speed: Number(event.target.value) })}
                    >
                      {[0.5, 0.75, 1, 1.25, 1.5].map((speed) => (
                        <option key={speed} value={speed}>
                          {speed * 100}%
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t.transpose}
                    <select
                      value={config.transpose}
                      disabled={!canControl}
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
                  max={track.duration}
                  step="any"
                  value={position}
                  disabled={!canControl}
                  onChange={(event) => configure({}, Number(event.target.value))}
                />
                {local.part && running && (
                  <output>
                    {target === null
                      ? t.rest
                      : local.input === 'voiced'
                        ? measurement({ ...local, midi: target }, settings)
                        : copy[local.input]}
                  </output>
                )}
                {local.part && reports[local.id] && (
                  <p>
                    {copy.report} · {reports[local.id]}
                  </p>
                )}
              </>
            )}
            <div className="practice-controls">
              <button
                className="btn"
                aria-pressed={local.ready}
                disabled={!connected}
                onClick={() => setMember(local, { ready: !local.ready })}
              >
                {copy.ready}
              </button>
              {local.part && (
                <button
                  className="btn"
                  aria-pressed={local.input !== 'off' && connected}
                  disabled={!connected}
                  onClick={() =>
                    setMember(local, { input: local.input === 'off' ? 'voiced' : 'off' })
                  }
                >
                  {t.mic}
                </button>
              )}
            </div>
          </section>
          <section className="party-roster panel">
            <h2>{copy.control}</h2>
            {roster(false)}
          </section>
        </div>
      </main>
      <Sheet open={selecting} onClose={() => setSelecting(false)} title={copy.choose}>
        <button
          className="btn primary"
          onClick={() => {
            setSelecting(false);
            update({ ...room, mode: 'practice', hasScore: true });
          }}
        >
          {demoScore.title}
        </button>
      </Sheet>
      <Sheet
        open={lobby}
        onClose={() => showLobby(false)}
        title={copy.party + ' · ' + roomCode}
        placement="side"
      >
        <div className="party-lobby">
          <p>{copy.preview}</p>
          {host && <Invitation />}
          {roster(true)}
          <div className="practice-controls">
            <button className="btn primary" onClick={() => showLobby(false)}>
              {copy.close}
            </button>
            <button className="btn" onClick={leave}>
              {host ? copy.end : copy.leave}
            </button>
          </div>
        </div>
      </Sheet>
    </>
  );
}

export function PartyPreview({ settings }: Props) {
  const { t, lang } = useI18n();
  const copy = labels[lang];
  const [mode, setMode] = useState<Mode>('tuner');
  const [room, setRoom] = useState<Room | null>(null);
  const [entry, setEntry] = useState(new URLSearchParams(location.search).has('room'));
  return (
    <div className="app party-preview">
      <div className="preview-label">{copy.preview}</div>
      {room ? (
        <Rehearsal room={room} update={setRoom} close={() => setRoom(null)} settings={settings} />
      ) : (
        <>
          <header className="topbar">
            <Brand />
            <ModeTabs mode={mode} onChange={setMode} />
            <div className="chips">
              <button className="chip" onClick={() => setEntry(true)}>
                {copy.party}
              </button>
            </div>
          </header>
          <main
            className="party-main"
            role="tabpanel"
            id={mode + '-panel'}
            aria-labelledby={mode + '-tab'}
          >
            <h2>{t[mode]}</h2>
            {mode === 'tuner' ? (
              <Tuner member={participants('', true)[0]} settings={settings} />
            ) : (
              <Notation
                score={demoScore}
                track={track}
                part="P1"
                position={0}
                transpose={0}
                settings={settings}
              />
            )}
          </main>
          <Sheet open={entry} onClose={() => setEntry(false)} title={copy.party}>
            <Entry
              mode={mode}
              open={(next) => {
                setEntry(false);
                setRoom(next);
              }}
            />
          </Sheet>
        </>
      )}
    </div>
  );
}
