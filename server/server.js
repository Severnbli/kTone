import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { maxScoreBytes } from '../web/src/score/shared.ts';
import { Rooms } from './rooms.js';

const fields = new Map([
  ['pitch', ['sequence', 'revision', 'samples']],
  ['ping', ['sent']],
  ['create', ['name']],
  ['join', ['name', 'code']],
  ['resume', ['token']],
  ['score', ['score']],
  ['assign', ['id', 'part', 'scoreRevision']],
  ['mode', ['mode']],
  ['transport', ['scoreRevision', 'position', 'speed', 'transpose', 'playing', 'loop']],
  ['ready', ['ready']],
  ['remove', ['id']],
  ['leave', []],
  ['end', []],
]);

function parse(data, binary) {
  if (binary) return;
  const message = JSON.parse(data.toString());
  const keys = fields.get(message?.type);
  if (
    message?.v === 1 &&
    keys &&
    Object.keys(message).length === keys.length + 2 &&
    keys.every((key) => Object.hasOwn(message, key))
  )
    return message;
}

export function roomOrigin(siteUrl) {
  const url = URL.parse(siteUrl);
  if (!url || (url.protocol !== 'https:' && url.origin !== 'http://localhost:5173')) {
    throw new Error('Set VITE_SITE_URL to the HTTPS site URL or http://localhost:5173');
  }
  return url.origin;
}

export function createRoomServer(origin, rooms = new Rooms()) {
  const server = createServer((request, response) => response.writeHead(404).end());
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: maxScoreBytes + 64,
    perMessageDeflate: false,
  });
  const attempts = new Map();
  server.on('upgrade', (request, socket, head) => {
    const ip = request.socket.remoteAddress;
    if (
      request.url !== '/party/ws' ||
      request.headers.origin !== origin ||
      sockets.clients.size >= 256 ||
      (attempts.get(ip) ?? 0) >= 60
    )
      return socket.destroy();
    attempts.set(ip, (attempts.get(ip) ?? 0) + 1);
    sockets.handleUpgrade(request, socket, head, (client) => {
      let member;
      let messages = 0;
      let alive = true;
      const deadline = setTimeout(() => client.terminate(), 5000);
      client.on('error', () => client.terminate());
      client.on('pong', () => {
        alive = true;
      });
      client.on('close', () => {
        clearTimeout(deadline);
        rooms.disconnect(member, client);
      });
      client.on('message', (data, binary) => {
        if (++messages > 160 || (member && member.socket !== client)) return client.terminate();
        let message;
        try {
          message = parse(data, binary);
          if (data.length > 1024 && message?.type !== 'score') return client.close(1009);
        } catch {
          return client.close(1008);
        }
        if (!message) return client.close(1008);
        if (!member) {
          member = rooms.enter(client, message);
          if (!member) return client.close(1008);
          clearTimeout(deadline);
        } else if (!rooms.action(member, message)) {
          client.close(1008);
        }
      });
      client.heartbeat = () => {
        messages = 0;
        if (!alive) return client.terminate();
        alive = false;
        client.ping();
      };
    });
  });
  const heartbeat = setInterval(() => {
    rooms.expire();
    for (const client of sockets.clients) client.heartbeat();
  }, 10_000);
  const reset = setInterval(() => attempts.clear(), 60_000);
  function close() {
    clearInterval(heartbeat);
    clearInterval(reset);
    for (const client of sockets.clients) client.terminate();
    sockets.close();
    server.close();
  }
  return { server, close };
}
