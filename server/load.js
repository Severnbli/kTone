// Run with node server/load.js [seconds]. Both endpoints run on loopback.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { createRoomServer } from './server.js';

const seconds = Number(process.argv[2] ?? 60);
assert(Number.isInteger(seconds) && seconds > 0 && seconds <= 3600);
const origin = 'https://ktone.test';
const { server, close } = createRoomServer(origin);
const clients = [];
const latencies = [];
let bytes = 0;
let code;
let revision;
let peakRss = 0;

async function connect(id) {
  const socket = new WebSocket('ws://127.0.0.1:' + server.address().port + '/party/ws', { origin });
  clients.push(socket);
  await once(socket, 'open');
  const joined = Promise.withResolvers();
  socket.on('message', (data) => {
    const message = JSON.parse(data);
    if (message.type === 'session') assert.equal(message.id, id);
    if (message.type === 'snapshot') joined.resolve(message);
    if (message.type !== 'pitch') return;
    bytes += data.length;
    latencies.push(performance.now() - message.samples[0].at);
  });
  socket.send(JSON.stringify(id
    ? { v: 1, type: 'join', name: String(id), code }
    : { v: 1, type: 'create', name: 'Host' }));
  ({ code, revision } = await joined.promise);
}

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  for (let id = 0; id < 32; id++) await connect(id);
  const start = performance.now();
  const cpu = process.cpuUsage();
  for (let sequence = 1; sequence <= seconds * 5; sequence++) {
    const at = performance.now();
    const samples = [{ input: 0, at, frequency: 440, level: 0.1, clarity: 0.9, state: 'voiced', part: '' }];
    const batch = JSON.stringify({ v: 1, type: 'pitch', revision, sequence, samples });
    for (const socket of clients) socket.send(batch);
    await delay(200);
    peakRss = Math.max(peakRss, process.memoryUsage.rss());
  }
  const elapsedMs = performance.now() - start;
  const usage = process.cpuUsage(cpu);
  latencies.sort((a, b) => a - b);
  console.log({
    elapsedMs, bytes, deliveries: latencies.length,
    p95Ms: latencies[Math.ceil(latencies.length * 0.95) - 1],
    peakRss, cpuMs: (usage.user + usage.system) / 1000,
  });
  assert.equal(latencies.length, seconds * 5 * clients.length ** 2);
  assert(clients.every(socket => socket.readyState === WebSocket.OPEN));
} finally {
  for (const socket of clients) socket.terminate();
  close();
}
