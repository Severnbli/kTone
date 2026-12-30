import { randomBytes, randomInt } from 'node:crypto';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const maxMembers = 32;
const idleMs = 15 * 60_000;
const graceMs = 30_000;

function roomCode() {
  return Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

function send(socket, message) {
  if (socket.bufferedAmount > 64 * 1024) {
    socket.terminate();
    return;
  }
  socket.send(JSON.stringify({ v: 1, ...message }));
}

export class Rooms {
  rooms = new Map();
  sessions = new Map();

  constructor(now = () => performance.now()) {
    this.now = now;
  }

  publish(room) {
    room.revision++;
    const members = [...room.members.values()].map(({ id, name, ready, socket }) => ({
      id,
      name,
      ready,
      connected: !!socket,
      host: id === 0,
    }));
    const snapshot = {
      type: 'snapshot',
      code: room.code,
      revision: room.revision,
      members,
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
      room = { code, members: new Map(), revision: 0, nextId: 0 };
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
      room,
    };
    room.members.set(member.id, member);
    this.sessions.set(member.token, member);
    return this.attach(socket, member);
  }

  attach(socket, member) {
    member.socket = socket;
    member.room.activity = this.now();
    send(socket, { type: 'session', id: member.id, token: member.token });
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

  action(member, message) {
    const { room, id } = member;
    if (message.type === 'ready' && typeof message.ready === 'boolean') {
      member.ready = message.ready;
    } else if (message.type === 'leave' || (id === 0 && message.type === 'end')) {
      if (id === 0) {
        this.end(room);
        return true;
      }
      this.remove(member);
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
      for (const member of room.members.values()) {
        if (!member.socket && member.expires <= now) {
          this.remove(member);
          this.publish(room);
        }
      }
    }
  }
}
