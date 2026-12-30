import { validSamples } from '../web/src/party/pitch.ts';
import { randomBytes, randomInt } from 'node:crypto';
import { maxScoreBytes, sharedTimeline } from '../web/src/score/shared.ts';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const maxMembers = 32;
const idleMs = 15 * 60_000;
const graceMs = 30_000;

function roomCode() {
  return Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

const queuedScores = new WeakMap();
const controlBudget = 64 * 1024;

function send(socket, message) {
  const frame = JSON.stringify({ v: 1, ...message });
  const allowance = queuedScores.get(socket) ?? 0;
  if (socket.bufferedAmount + Buffer.byteLength(frame) > controlBudget + allowance) {
    return socket.terminate();
  }
  socket.send(frame);
}

function sendScore(socket, frame) {
  if (queuedScores.has(socket) || socket.bufferedAmount > controlBudget) {
    return socket.terminate();
  }
  // The score and its snapshot are sent together, before the socket can drain.
  queuedScores.set(socket, Buffer.byteLength(frame) + 10);
  socket.send(frame, () => queuedScores.delete(socket));
}

export class Rooms {
  rooms = new Map();
  sessions = new Map();

  constructor(now = () => performance.now()) {
    this.now = now;
  }

  pause(room) {
    const transport = room.transport;
    if (!transport?.playing) return;
    const now = this.now();
    const elapsed = (Math.max(0, now - transport.startedAt) * transport.speed) / 1000;
    const position = transport.position + elapsed;
    transport.position = transport.loop
      ? position % room.duration
      : Math.min(position, room.duration);
    transport.playing = false;
    transport.startedAt = now;
  }

  share(room, score) {
    const now = this.now();
    room.uploads = room.uploads.filter((time) => now - time < 60_000);
    if (room.uploads.length >= 3) return false;
    room.uploads.push(now);
    let duration;
    try {
      if (Buffer.byteLength(JSON.stringify(score)) > maxScoreBytes) return false;
      duration = sharedTimeline(score).duration;
    } catch {
      return false;
    }
    room.scoreRevision++;
    room.score = score;
    room.duration = duration;
    room.mode = 'practice';
    room.transport = {
      position: 0,
      speed: 1,
      transpose: 0,
      playing: false,
      loop: false,
      startedAt: now,
    };
    room.frame = JSON.stringify({
      v: 1,
      type: 'score',
      scoreRevision: room.scoreRevision,
      score,
    });
    for (const member of room.members.values()) {
      member.ready = false;
      member.part = '';
      if (member.socket) sendScore(member.socket, room.frame);
    }
    return true;
  }

  control(room, message) {
    const { position, speed, transpose, playing, loop, scoreRevision } = message;
    if (
      room.mode !== 'practice' ||
      scoreRevision !== room.scoreRevision ||
      !Number.isFinite(position) ||
      position < 0 ||
      position > room.duration ||
      (playing && position === room.duration) ||
      !Number.isFinite(speed) ||
      speed < 0.5 ||
      speed > 2 ||
      !Number.isInteger(transpose) ||
      Math.abs(transpose) > 12 ||
      typeof playing !== 'boolean' ||
      typeof loop !== 'boolean'
    )
      return false;
    room.transport = {
      position,
      speed,
      transpose,
      playing,
      loop,
      startedAt: this.now() + (playing && !room.transport.playing ? 2000 : 0),
    };
    return true;
  }

  finishIfEnded(room) {
    const transport = room.transport;
    if (!transport?.playing || transport.loop) return false;
    const elapsed = (this.now() - transport.startedAt) * transport.speed / 1000;
    if (transport.position + elapsed < room.duration) return false;
    this.pause(room);
    return true;
  }

  publish(room) {
    this.finishIfEnded(room);
    room.revision++;
    const members = [...room.members.values()].map(({ id, name, ready, socket, part }) => ({
      id,
      name,
      ready,
      part,
      connected: !!socket,
      host: id === 0,
    }));
    const snapshot = {
      type: 'snapshot',
      code: room.code,
      revision: room.revision,
      members,
      mode: room.mode,
      scoreRevision: room.scoreRevision,
      transport: room.transport,
      now: this.now(),
    };
    for (const member of room.members.values()) {
      if (member.socket) send(member.socket, snapshot);
    }
  }

  enter(socket, message) {
    const { type, name, code, token } = message;
    if (type === 'resume') {
      const member = this.sessions.get(token);
      if (!member || member.socket || member.expires <= this.now()) return;
      return this.attach(socket, member);
    }
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 32 ||
      /[\p{Cc}\p{Cf}]/u.test(name)
    )
      return;
    let room;
    if (type === 'create') {
      if (this.rooms.size >= 100) return;
      let code;
      do {
        code = roomCode();
      } while (this.rooms.has(code));
      room = {
        code,
        members: new Map(),
        revision: 0,
        nextId: 0,
        scoreRevision: 0,
        uploads: [],
        mode: 'tuner',
      };
      this.rooms.set(code, room);
    } else if (type === 'join') {
      room = this.rooms.get(code);
      if (!room?.members.get(0)?.socket || room.members.size >= maxMembers) return;
    } else {
      return;
    }
    const member = {
      id: room.nextId++,
      name: name.trim(),
      token: randomBytes(32).toString('base64url'),
      ready: false,
      part: '',
      room,
    };
    room.members.set(member.id, member);
    this.sessions.set(member.token, member);
    return this.attach(socket, member);
  }

  attach(socket, member) {
    member.socket = socket;
    member.sequence = 0;
    member.timestamps = new Map();
    member.forwarded = undefined;
    member.room.activity = this.now();
    send(socket, { type: 'session', id: member.id, token: member.token });
    if (member.room.frame) sendScore(socket, member.room.frame);
    this.publish(member.room);
    return member;
  }

  remove(member) {
    this.sessions.delete(member.token);
    member.room.members.delete(member.id);
    member.socket?.close(1000);
    member.socket = undefined;
  }

  end(room) {
    this.rooms.delete(room.code);
    for (const member of room.members.values()) this.remove(member);
  }

  pitch(member, { sequence, revision, samples }) {
    const { room } = member;
    const now = this.now();
    if (!Number.isSafeInteger(sequence) || sequence <= (member.sequence ?? 0) ||
        !Number.isSafeInteger(revision) || revision > room.revision ||
        !Array.isArray(samples) || samples.length > 4) return false;
    if (revision !== room.revision) return true;
    if (!validSamples(samples, room.score)) return false;
    const timestamps = new Map(member.timestamps);
    for (const {input,at,part} of samples) {
      if (at <= (timestamps.get(input) ?? -Infinity) || at < now - 2000 || at > now + 250 ||
          (input === 0 && part !== member.part)) return false;
      timestamps.set(input, at);
    }
    member.sequence = sequence;
    member.timestamps = timestamps;
    if (now - (member.forwarded ?? -Infinity) < 100 && samples.length)
      return true;
    member.forwarded = now;
    room.activity = now;
    for (const target of room.members.values()) {
      if (target.socket && target.socket.bufferedAmount < 16384)
        send(target.socket, { type: 'pitch', id: member.id, revision, sequence, samples });
    }
    return true;
  }

  action(member, message) {
    const { room, id } = member;
    if (message.type === 'pitch') return this.pitch(member, message);
    if (message.type === 'ping') {
      if (!Number.isFinite(message.sent) || message.sent < 0) return false;
      send(member.socket, { type: 'pong', sent: message.sent, now: this.now() });
      return true;
    }
    if (message.type === 'ready' && typeof message.ready === 'boolean') {
      member.ready = message.ready;
    } else if (message.type === 'leave' || (id === 0 && message.type === 'end')) {
      if (id === 0) {
        this.end(room);
        return true;
      }
      this.remove(member);
    } else if (id === 0 && message.type === 'score') {
      if (!this.share(room, message.score)) return false;
    } else if (id === 0 && message.type === 'transport') {
      if (!this.control(room, message)) return false;
    } else if (id === 0 && message.type === 'mode') {
      if (message.mode !== 'tuner' && !(message.mode === 'practice' && room.score)) return false;
      this.pause(room);
      room.mode = message.mode;
    } else if (id === 0 && message.type === 'assign') {
      const target = room.members.get(message.id);
      if (
        !target ||
        !room.score ||
        message.scoreRevision !== room.scoreRevision ||
        (message.part !== '' && !room.score.parts.some((part) => part.id === message.part))
      )
        return false;
      target.part = message.part;
      target.ready = false;
    } else if (id === 0 && message.type === 'remove' && message.id !== 0) {
      const target = room.members.get(message.id);
      if (!target) return false;
      this.remove(target);
    } else {
      return false;
    }
    room.activity = this.now();
    this.publish(room);
    return true;
  }

  disconnect(member, socket) {
    if (member?.socket !== socket) return;
    member.socket = undefined;
    member.ready = false;
    if (member.id === 0) this.pause(member.room);
    member.expires = this.now() + graceMs;
    this.publish(member.room);
  }

  expire() {
    const now = this.now();
    for (const room of this.rooms.values()) {
      if (room.activity + idleMs <= now || room.members.get(0).expires <= now) {
        this.end(room);
        continue;
      }
      if (this.finishIfEnded(room)) this.publish(room);
      for (const member of room.members.values()) {
        if (!member.socket && member.expires <= now) {
          this.remove(member);
          this.publish(room);
        }
      }
    }
  }
}
