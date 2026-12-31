import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { Rooms } from './rooms.js';
import { createRoomServer, roomOrigin } from './server.js';

const origin = 'https://ktone.test';

test('derives the allowed origin from the configured site URL', () => {
  assert.equal(roomOrigin('https://ktone.test/tuner/'), origin);
  assert.equal(roomOrigin('http://localhost:5173/'), 'http://localhost:5173');
  assert.throws(() => roomOrigin('http://ktone.test'));
  assert.throws(() => roomOrigin(''));
});

async function setup(t) {
  let now = 0;
  const rooms = new Rooms(() => now);
  const { server, close } = createRoomServer(origin, rooms);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(close);
  const url = 'ws://127.0.0.1:' + server.address().port + '/party/ws';

  async function connect(message) {
    const socket = new WebSocket(url, { origin });
    const queue = [];
    socket.on('message', (data) => queue.push(JSON.parse(data)));
    await once(socket, 'open');
    function send(body) {
      socket.send(JSON.stringify({ v: 1, ...body }));
    }
    async function next() {
      if (!queue.length) await once(socket, 'message');
      return queue.shift();
    }
    send(message);
    return { socket, send, next };
  }

  const host = await connect({ type: 'create', name: 'Mira' });
  const session = await host.next();
  const { code } = await host.next();
  const join = () => connect({ type: 'join', name: 'Alex', code });
  const advance = (ms) => {
    now += ms;
    rooms.expire();
  };
  return { host, session, join, connect, advance, url };
}

test('reconnect preserves identity and removal revokes access', { timeout: 5000 }, async (t) => {
  const { host, session, join, connect } = await setup(t);
  const guest = await join();
  const { id, token } = await guest.next();
  const snapshot = await guest.next();
  assert.notEqual(token, session.token);
  assert.deepEqual(await host.next(), snapshot);
  assert.doesNotMatch(JSON.stringify(snapshot), /token/);
  guest.send({ type: 'ready', ready: true });
  assert.equal((await host.next()).members[1].ready, true);
  guest.socket.terminate();
  assert.equal((await host.next()).members[1].connected, false);
  const resumed = await connect({ type: 'resume', token });
  assert.equal((await resumed.next()).id, id);
  assert.equal((await resumed.next()).members.length, 2);
  assert.equal((await host.next()).members[1].ready, false);
  host.send({ type: 'remove', id });
  assert.equal((await host.next()).members.length, 1);
  const denied = await connect({ type: 'resume', token });
  assert.equal((await once(denied.socket, 'close'))[0], 1008);
});

test(
  'guests cannot end rooms and host loss has a bounded grace period',
  { timeout: 5000 },
  async (t) => {
    const { host, join, connect, session, advance } = await setup(t);
    const guest = await join();
    await host.next();
    guest.send({ type: 'end' });
    assert.equal((await once(guest.socket, 'close'))[0], 1008);
    assert.equal((await host.next()).members[1].connected, false);
    host.socket.terminate();
    await once(host.socket, 'close');
    const denied = await join();
    assert.equal((await once(denied.socket, 'close'))[0], 1008);
    advance(30_000);
    const expired = await connect({ type: 'resume', token: session.token });
    assert.equal((await once(expired.socket, 'close'))[0], 1008);
  },
);

test(
  'rejects incompatible versions, unknown fields and cross-origin upgrades',
  { timeout: 5000 },
  async (t) => {
    const { connect, url, host, advance } = await setup(t);
    for (const message of [
      { v: 2, type: 'create', name: 'Sam' },
      { type: 'create', name: 'Sam', host: true },
      { type: 'create', name: ' ' },
    ]) {
      const { socket } = await connect(message);
      assert.equal((await once(socket, 'close'))[0], 1008);
    }
    const foreign = new WebSocket(url, { origin: 'https://other.test' });
    await once(foreign, 'error');
    const closed = once(host.socket, 'close');
    advance(900_000);
    await closed;
  },
);

test(
  'host resumes within grace and ends the room for all members',
  { timeout: 5000 },
  async (t) => {
    const { host, session, connect, join, advance } = await setup(t);
    const guest = await join();
    await host.next();
    await guest.next();
    await guest.next();
    host.socket.terminate();
    assert.equal((await guest.next()).members[0].connected, false);
    advance(29_000);
    const resumed = await connect({ type: 'resume', token: session.token });
    assert.equal((await resumed.next()).id, 0);
    assert.equal((await resumed.next()).members.length, 2);
    const closed = once(guest.socket, 'close');
    resumed.send({ type: 'end' });
    assert.equal((await closed)[0], 1000);
    const denied = await join();
    assert.equal((await once(denied.socket, 'close'))[0], 1008);
  },
);

test('rejects oversized frames and disconnects excessive senders', { timeout: 5000 }, async (t) => {
  const { connect, host } = await setup(t);
  const oversized = await connect({ type: 'create', name: 'a'.repeat(1024) });
  assert.equal((await once(oversized.socket, 'close'))[0], 1009);
  const closed = once(host.socket, 'close');
  for (let i = 0; i < 160; i++) host.send({ type: 'ready', ready: true });
  assert.equal((await closed)[0], 1006);
});

const score = {
  version: 1,
  title: 'Duet',
  parts: [{ id: 'a', name: 'Upper' }],
  measures: [
    {
      number: '1',
      duration: 40320,
      attributes: [],
      tempi: [],
      events: [
        {
          id: 'n',
          part: 'a',
          voice: '1',
          staff: 1,
          onset: 0,
          duration: 40320,
          midi: 69,
        },
      ],
    },
  ],
};

test(
  'host shares a score once, assigns a part and pauses on disconnect',
  { timeout: 5000 },
  async (t) => {
    const { host, join, advance, session, connect } = await setup(t);
    host.send({ type: 'score', score });
    const frame = await host.next();
    assert.deepEqual(frame.score, score);
    assert.equal((await host.next()).transport.playing, false);
    const guest = await join();
    const { id } = await guest.next();
    assert.deepEqual(await guest.next(), frame);
    await guest.next();
    await host.next();
    host.send({ type: 'assign', id, part: 'a', scoreRevision: 1 });
    assert.equal((await guest.next()).members[1].part, 'a');
    host.send({
      type: 'transport',
      scoreRevision: 1,
      position: 0.5,
      speed: 2,
      transpose: 1,
      playing: true,
      loop: true,
    });
    const scheduled = await guest.next();
    assert.equal(scheduled.transport.playing, true);
    assert.equal(scheduled.transport.startedAt, scheduled.now + 2000);
    advance(3000);
    host.socket.terminate();
    const paused = await guest.next();
    assert.equal(paused.transport.position, 0.5);
    assert.equal(paused.transport.playing, false);
    const resumed = await connect({ type: 'resume', token: session.token });
    await resumed.next();
    assert.deepEqual(await resumed.next(), frame);
    assert.equal((await resumed.next()).members[1].part, 'a');
    guest.send({ type: 'score', score });
    assert.equal((await once(guest.socket, 'close'))[0], 1008);
  },
);

test('rejects malformed scores and stale transport', { timeout: 5000 }, async (t) => {
  for (const change of [
    { attributes: [{ part: 'missing', staff: 1, onset: 0 }] },
    { repeatCount: 100001 },
    { events: [{ ...score.measures[0].events[0], tieStart: true }] },
    { audio: 'unexpected' },
    { duration: Number.MAX_SAFE_INTEGER },
  ]) {
    const { host } = await setup(t);
    host.send({
      type: 'score',
      score: { ...score, measures: [{ ...score.measures[0], ...change }] },
    });
    assert.equal((await once(host.socket, 'close'))[0], 1008);
  }
  const { host } = await setup(t);
  host.send({ type: 'score', score });
  await host.next();
  await host.next();
  host.send({
    type: 'transport',
    scoreRevision: 0,
    position: 0,
    speed: 1,
    transpose: 0,
    playing: true,
    loop: false,
  });
  assert.equal((await once(host.socket, 'close'))[0], 1008);
});

test('finishes at the score boundary and limits revisions', { timeout: 5000 }, async (t) => {
  const { host, advance } = await setup(t);
  for (let revision = 1; revision <= 3; revision++) {
    host.send({ type: 'score', score });
    assert.equal((await host.next()).scoreRevision, revision);
    await host.next();
  }
  host.send({
    type: 'transport',
    scoreRevision: 3,
    position: 1,
    speed: 1,
    transpose: 0,
    playing: true,
    loop: false,
  });
  await host.next();
  advance(3000);
  const { transport } = await host.next();
  assert.equal(transport.playing, false);
  assert.equal(transport.position, 2);
  host.send({ type: 'score', score });
  assert.equal((await once(host.socket, 'close'))[0], 1008);
});

test('a queued large score leaves room for its snapshot and bounds further writes', () => {
  const rooms = new Rooms();
  const frames = [];
  const socket = {
    bufferedAmount: 0,
    send(frame) {
      this.bufferedAmount += Buffer.byteLength(frame);
      frames.push(JSON.parse(frame).type);
    },
    terminate() {
      this.terminated = true;
    },
  };
  const host = rooms.enter(socket, { type: 'create', name: 'Host' });
  const large = structuredClone(score);
  large.measures[0].events = Array.from({ length: 100 }, (_, id) => ({
    ...score.measures[0].events[0],
    id: String(id),
    lyric: 'a'.repeat(1024),
  }));
  rooms.action(host, { type: 'score', score: large });
  assert.deepEqual(frames, ['session', 'snapshot', 'score', 'snapshot']);
  assert.equal(socket.terminated, undefined);
  rooms.action(host, { type: 'score', score: large });
  assert.equal(socket.terminated, true);
  assert.equal(frames.filter((type) => type === 'score').length, 1);
});

test('clock probes do not advance room state and pausing before start holds position', async (t) => {
  const { host, advance } = await setup(t);
  host.send({type:'ping',sent:42});
  assert.deepEqual(await host.next(),{v:1,type:'pong',sent:42,now:0});
  host.send({type:'score',score});
  await host.next();
  await host.next();
  host.send({type:'transport',scoreRevision:1,position:1,speed:1,transpose:0,playing:true,loop:false});
  await host.next();
  advance(500);
  host.send({type:'mode',mode:'tuner'});
  assert.equal((await host.next()).transport.position,1);
});

test('binds multiple pitch samples to the sender and rejects replay', async t=>{
  const {host,join}=await setup(t);
  const guest=await join();
  const {id}=await guest.next();
  const {revision}=await guest.next();
  await host.next();
  const sample={input:0,at:0,frequency:440,level:0.1,clarity:0.9,state:'voiced',part:''};
  const pitch={type:'pitch',sequence:1,revision,samples:[sample,{...sample,input:1,frequency:330}]};
  guest.send(pitch);
  assert.deepEqual(await host.next(),{v:1,id,...pitch});
  guest.send(pitch);
  assert.equal((await once(guest.socket,'close'))[0],1008);
});

test('drops superseded pitch batches and rejects bad timestamps and input identities', async t=>{
  const {host,join}=await setup(t);
  await join();
  const {revision}=await host.next();
  const sample={input:0,at:0,frequency:440,level:0.1,clarity:0.9,state:'voiced',part:''};
  host.send({type:'pitch',sequence:1,revision:revision-1,samples:[sample]});
  host.send({type:'ping',sent:0});
  assert.equal((await host.next()).type,'pong');
  host.send({type:'pitch',sequence:2,revision,samples:[{...sample,at:251}]});
  assert.equal((await once(host.socket,'close'))[0],1008);
});

test('a full room rejects a new guest and releases capacity after expiry', { timeout: 5000 }, async (t) => {
  const { host, join, advance } = await setup(t);
  let guest;
  for (let i = 1; i < 32; i++) {
    guest = await join();
    assert.equal((await guest.next()).id, i);
    await host.next();
  }
  const denied = await join();
  assert.equal((await once(denied.socket, 'close'))[0], 1008);
  guest.socket.terminate();
  await host.next();
  advance(30_000);
  assert.equal((await host.next()).members.length, 31);
  const replacement = await join();
  assert.equal((await replacement.next()).id, 32);
  advance(15 * 60_000);
  await once(host.socket, 'close');
});

test('malformed batches disconnect only their sender', { timeout: 5000 }, async (t) => {
  const { host, join } = await setup(t);
  const sample = { input: 0, at: 0, frequency: 440, level: 0.1, clarity: 0.9, state: 'voiced', part: '' };
  for (const samples of [
    [null],
    [sample, sample],
    [{ ...sample, input: 4 }],
    [{ ...sample, at: -2001 }],
    [{ ...sample, clarity: 1.01 }],
    [{ ...sample, part: 'unknown' }],
    [{ ...sample, frequency: 440, audio: 'raw' }],
  ]) {
    const guest = await join();
    const { revision } = await host.next();
    guest.send({ type: 'pitch', sequence: 1, revision, samples });
    assert.equal((await once(guest.socket, 'close'))[0], 1008);
    assert.equal((await host.next()).members.at(-1).connected, false);
  }
  host.send({ type: 'ping', sent: 0 });
  assert.equal((await host.next()).type, 'pong');
});
