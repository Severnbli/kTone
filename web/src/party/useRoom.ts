import { validSamples, type Sample } from './pitch';
import { RoomClock } from './clock';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Mode } from '../components/ModeTabs';
import type { Score } from '../score/model';
import { maxScoreBytes, sharedTimeline } from '../score/shared';

export type Entry = { name: string; code?: string };
export type Member = { id: number; name: string; ready: boolean; connected: boolean; part: string };
export type Transport = {
  position: number;
  speed: number;
  transpose: number;
  playing: boolean;
  loop: boolean;
};
export type Snapshot = {
  code: string;
  members: Member[];
  mode: Mode;
  scoreRevision: number;
  revision: number;
  now: number;
  transport?: Transport & { startedAt: number };
};
export type Shared = { score: Score; track: ReturnType<typeof sharedTimeline>; revision: number };

function validSnapshot(room: Snapshot, shared: Shared | undefined, id: number | undefined) {
  if (
    !Number.isSafeInteger(room.revision) ||
    !Number.isFinite(room.now) ||
    !/^[A-Z2-9]{10}$/.test(room.code) ||
    !Array.isArray(room.members) ||
    room.members.length > 32 ||
    !room.members.some((member) => member.id === id) ||
    !room.members.every(
      (member) =>
        Number.isSafeInteger(member.id) &&
        typeof member.name === 'string' &&
        member.name.length <= 32 &&
        typeof member.ready === 'boolean' &&
        typeof member.connected === 'boolean' &&
        (member.part === '' || shared?.score.parts.some((part) => part.id === member.part)),
    )
  )
    return false;
  if (room.mode !== 'tuner' && room.mode !== 'practice') return false;
  const transport = room.transport;
  if (!shared) return room.mode === 'tuner' && transport === undefined;
  return (
    !!transport &&
    Number.isFinite(transport.startedAt) &&
    transport.startedAt <= room.now + 2000 &&
    Number.isFinite(transport.position) &&
    transport.position >= 0 &&
    transport.position <= shared.track.duration &&
    Number.isFinite(transport.speed) &&
    transport.speed >= 0.5 &&
    transport.speed <= 2 &&
    Number.isInteger(transport.transpose) &&
    Math.abs(transport.transpose) <= 12 &&
    typeof transport.loop === 'boolean' &&
    typeof transport.playing === 'boolean'
  );
}

export function useRoom(entry: Entry, exit: (failed: boolean) => void) {
  const socket = useRef<WebSocket>();
  const [room, setRoom] = useState<Snapshot>();
  const [shared, setShared] = useState<Shared>();
  const [id, setId] = useState<number>();
  const [connected, setConnected] = useState(false);
  const [readings, setReadings] = useState<Map<number, Sample[]>>(new Map());
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    let token = '';
    let retry = 0;
    let timer: number;
    let disposed = false;
    function connect() {
      const ws = new WebSocket(new URL('/party/ws', location.href));
      socket.current = ws;
      let revision = 0;
      let members = new Set<number>();
      const sequences = new Map<number, number>();
      const clock = new RoomClock();
      let probe: number;
      let sent = -1;
      let samples = 0;
      function ping() {
        if (ws.readyState !== WebSocket.OPEN) return;
        sent = performance.now();
        ws.send(JSON.stringify({ v: 1, type: 'ping', sent }));
      }
      let pending: Shared | undefined;
      let memberId: number | undefined;
      ws.onopen = () => {
        const request = token
          ? { type: 'resume', token }
          : { type: entry.code ? 'join' : 'create', ...entry };
        ws.send(JSON.stringify({ v: 1, ...request }));
      };
      ws.onmessage = ({ data }) => {
        try {
          const message = JSON.parse(data);
          if (message.v !== 1 || typeof data !== 'string') throw new Error();
          if (
            message.type === 'session' &&
            memberId === undefined &&
            typeof message.token === 'string' &&
            Number.isInteger(message.id)
          ) {
            token = message.token;
            memberId = message.id;
            ping();
          } else if (
            message.type === 'pong' &&
            sent >= 0 &&
            message.sent === sent &&
            Number.isFinite(message.now)
          ) {
            setOffset(clock.sample(sent, performance.now(), message.now));
            sent = -1;
            probe = window.setTimeout(ping, ++samples < 4 ? 150 : 5000);
          } else if (
            message.type === 'pitch' &&
            message.revision === revision &&
            Number.isSafeInteger(message.id) &&
            members.has(message.id) &&
            Number.isSafeInteger(message.sequence) &&
            message.sequence > (sequences.get(message.id) ?? 0) &&
            validSamples(message.samples, pending?.score)
          ) {
            sequences.set(message.id, message.sequence);
            setReadings((previous) => new Map(previous).set(message.id, message.samples));
          } else if (
            message.type === 'score' &&
            Number.isSafeInteger(message.scoreRevision) &&
            message.scoreRevision > (pending?.revision ?? 0)
          ) {
            if (new TextEncoder().encode(JSON.stringify(message.score)).length > maxScoreBytes)
              throw new Error();
            const track = sharedTimeline(message.score);
            pending = { score: message.score, track, revision: message.scoreRevision };
          } else if (
            message.type === 'snapshot' &&
            message.revision > revision &&
            message.scoreRevision === (pending?.revision ?? 0) &&
            validSnapshot(message, pending, memberId)
          ) {
            revision = message.revision;
            members = new Set(
              message.members.filter((m: Member) => m.connected).map((m: Member) => m.id),
            );
            for (const id of sequences.keys()) if (!members.has(id)) sequences.delete(id);
            setReadings(new Map());
            setId(memberId);
            setShared(pending);
            setRoom((previous) => {
              if (
                previous &&
                JSON.stringify(previous.transport) === JSON.stringify(message.transport)
              )
                return { ...message, transport: previous.transport };
              return message;
            });
            if (!samples) setOffset(message.now - performance.now());
            setConnected(true);
            retry = 0;
          } else {
            throw new Error();
          }
        } catch {
          ws.close(1000);
          exit(true);
        }
      };
      ws.onclose = ({ code }) => {
        clearTimeout(probe);
        if (disposed) return;
        setConnected(false);
        if (token && code === 1006 && retry < 6) {
          timer = window.setTimeout(connect, 500 * 2 ** retry++);
        } else {
          exit(code !== 1000);
        }
      };
    }
    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      socket.current?.close();
    };
  }, [entry, exit]);

  const send = useCallback((message: object) => {
    if (socket.current?.readyState === WebSocket.OPEN)
      socket.current.send(JSON.stringify({ v: 1, ...message }));
  }, []);
  return { room, shared, id, connected, offset, send, readings };
}
