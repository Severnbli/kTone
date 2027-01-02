import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider';
import { DEFAULT_SETTINGS } from '../settings';
import { fakeWakeLock } from '../test/fakes';
import { demoScore } from './demo';
import { capture } from './capture';
import { LiveParty } from './LiveParty';

vi.mock('./capture', () => ({ capture: vi.fn() }));

class Socket {
  static OPEN = 1;
  readyState = 1;
  send = vi.fn();
  close = vi.fn();
  onopen!: () => void;
  onmessage!: (event: { data: string }) => void;
  onclose!: (event: { code: number }) => void;
  receive(message: object) {
    act(() => this.onmessage({ data: JSON.stringify({ v: 1, ...message }) }));
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function join() {
  const socket = new Socket();
  vi.stubGlobal(
    'WebSocket',
    Object.assign(
      function () {
        return socket;
      },
      { OPEN: Socket.OPEN },
    ),
  );
  render(
    <I18nProvider lang="en">
      <LiveParty settings={{ ...DEFAULT_SETTINGS, lang: 'en' }} />
    </I18nProvider>,
  );
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Alex' } });
  fireEvent.change(screen.getByLabelText('Room code'), { target: { value: 'abcdefghjk' } });
  fireEvent.click(screen.getByRole('button', { name: 'Join' }));
  socket.onopen();
  expect(socket.send).toHaveBeenCalledWith(
    JSON.stringify({ v: 1, type: 'join', name: 'Alex', code: 'ABCDEFGHJK' }),
  );
  socket.receive({ type: 'session', token: 'private', id: 1 });
  return socket;
}

it('follows the host score and resumes the same guest after a network failure', () => {
  const socket = join();
  socket.receive({ type: 'score', scoreRevision: 1, score: demoScore });
  socket.receive({
    type: 'snapshot',
    revision: 1,
    scoreRevision: 1,
    now: 100,
    code: 'ABCDEFGHJK',
    mode: 'practice',
    members: [{ id: 1, name: 'Alex', ready: false, connected: true, part: 'P2' }],
    transport: { position: 0.5, speed: 1, transpose: 0, loop: false, playing: false, startedAt: 0 },
  });
  expect(screen.getByText('Lower')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
  expect(screen.getByLabelText('Position')).toHaveValue('0.5');
  fireEvent.click(screen.getByRole('button', { name: 'Ready' }));
  expect(socket.send).toHaveBeenLastCalledWith(
    JSON.stringify({ v: 1, type: 'ready', ready: true }),
  );
  vi.useFakeTimers();
  act(() => socket.onclose({ code: 1006 }));
  act(() => vi.advanceTimersByTime(500));
  socket.onopen();
  expect(socket.send).toHaveBeenLastCalledWith(
    JSON.stringify({ v: 1, type: 'resume', token: 'private' }),
  );
});

it('keeps the guest screen awake only during connected playback', async () => {
  const wake = fakeWakeLock();
  vi.stubGlobal('navigator', { wakeLock: wake.api });
  const socket = join();
  socket.receive({ type: 'score', scoreRevision: 1, score: demoScore });
  const snapshot = {
    type: 'snapshot',
    scoreRevision: 1,
    now: 100,
    code: 'ABCDEFGHJK',
    mode: 'practice',
    members: [{ id: 1, name: 'Alex', ready: false, connected: true, part: 'P2' }],
  };
  const transport = {
    position: 0,
    speed: 1,
    transpose: 0,
    loop: true,
    playing: true,
    startedAt: 100,
  };
  socket.receive({ ...snapshot, revision: 1, transport });
  await act(async () => {});
  expect(wake.held()).toBe(1);
  socket.receive({ ...snapshot, revision: 2, transport: { ...transport, playing: false } });
  expect(wake.held()).toBe(0);
  socket.receive({ ...snapshot, revision: 3, transport });
  await act(async () => {});
  expect(wake.held()).toBe(1);
  act(() => socket.onclose({ code: 1006 }));
  expect(wake.held()).toBe(0);
});

it('rejects a score with extra data before rendering it', () => {
  const socket = join();
  socket.receive({ type: 'score', scoreRevision: 1, score: { ...demoScore, audio: 'unexpected' } });
  expect(socket.close).toHaveBeenCalled();
  expect(screen.getByRole('alert')).toBeVisible();
});

it('keeps the active microphone across score sharing and stops it on disconnect', async () => {
  vi.useFakeTimers();
  const socket = join();
  const member = { id: 1, name: 'Alex', ready: false, connected: true, part: '' };
  const snapshot = { type: 'snapshot', code: 'ABCDEFGHJK', now: 100, members: [member] };
  socket.receive({ ...snapshot, revision: 1, scoreRevision: 0, mode: 'tuner' });
  const sample = {
    input: 0,
    at: performance.now(),
    frequency: 440,
    level: 0.2,
    clarity: 1,
    state: 'voiced' as const,
    part: '',
  };
  vi.mocked(capture).mockImplementation(
    async (_settings, _device, _channels, _first, _signal, emit) => {
      emit(sample);
      return 'mic';
    },
  );
  vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices: async () => [] } });
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Start · Microphone' })),
  );
  const signal = vi.mocked(capture).mock.calls[0][4];
  socket.receive({ type: 'score', scoreRevision: 1, score: demoScore });
  socket.receive({
    ...snapshot,
    revision: 2,
    scoreRevision: 1,
    mode: 'practice',
    members: [{ ...member, part: 'P1' }],
    transport: { position: 0, speed: 1, transpose: 0, loop: false, playing: false, startedAt: 0 },
  });
  act(() => vi.advanceTimersByTime(200));
  expect(signal.aborted).toBe(false);
  expect(JSON.parse(socket.send.mock.calls.at(-1)![0])).toMatchObject({
    type: 'pitch',
    revision: 2,
    samples: [{ part: 'P1', frequency: 440 }],
  });
  act(() => socket.onclose({ code: 1006 }));
  expect(signal.aborted).toBe(true);
});

it('calibrates inputs separately and withholds bleed from the room and score', async () => {
  vi.useFakeTimers();
  const socket = join();
  socket.receive({ type: 'score', scoreRevision: 1, score: demoScore });
  socket.receive({
    type: 'snapshot',
    revision: 1,
    scoreRevision: 1,
    mode: 'practice',
    now: 0,
    code: 'ABCDEFGHJK',
    members: [{ id: 1, name: 'Alex', ready: false, connected: true, part: 'P1' }],
    transport: { position: 1.5, speed: 1, transpose: 0, loop: true, playing: true, startedAt: 0 },
  });
  vi.mocked(capture).mockResolvedValue('mic');
  vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices: async () => [] } });
  fireEvent.change(screen.getByLabelText('Channels'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Part 2'), { target: { value: 'P2' } });
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Start · Microphone' })),
  );
  const emit = vi.mocked(capture).mock.calls.at(-1)![5];
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  function tick(levels: number[], count: number, clipped = false) {
    act(() => {
      for (let n = 0; n < count; n++) {
        levels.forEach((level, input) =>
          emit(
            {
              input,
              level,
              at: performance.now(),
              part: '',
              clarity: 1,
              frequency: level > 0.001 ? 196 : 0,
              state: level > 0.001 ? 'voiced' : 'silent',
            },
            clipped,
          ),
        );
        vi.advanceTimersByTime(200);
      }
    });
  }
  click('Calibrate');
  click('Measure');
  tick([0.001, 0.001], 10);
  click('Measure');
  tick([0.1, 0.01], 10, true);
  expect(screen.getByRole('alert')).toHaveTextContent('clipping');
  click('Measure');
  tick([0.1, 0.01], 10);
  click('Measure');
  tick([0.01, 0.1], 10);
  expect(screen.getAllByText(/Good · 20 dB/)).toHaveLength(2);
  tick([0.1, 0.01], 1);
  expect(screen.getByText(/Likely bleed/)).toBeVisible();
  expect(JSON.parse(socket.send.mock.calls.at(-1)![0])).toMatchObject({
    type: 'pitch',
    samples: [{ state: 'voiced' }, { state: 'uncertain', frequency: 0 }],
  });
  expect(screen.queryByText(/Microphone 2 · In-tune/)).toBeNull();
  tick([0.1, 0.1], 1);
  expect(screen.getByText(/Lower .*Uncertain/)).toBeVisible();
  tick([0.1, 0.1], 1);
  expect(screen.getByText(/Lower .*sol3 0 ¢/)).toBeVisible();
  expect(screen.getByText(/Microphone 2 · In-tune samples .*1\/1/)).toBeVisible();
  click('Stop · Microphone');
  expect(screen.queryByText(/Good · 20 dB/)).toBeNull();
});

it('waits for peer evidence before grading a matching pitch on another device', async () => {
  vi.useFakeTimers();
  const socket = join();
  socket.receive({ type: 'score', scoreRevision: 1, score: demoScore });
  socket.receive({
    type: 'snapshot',
    revision: 1,
    scoreRevision: 1,
    mode: 'practice',
    now: performance.now(),
    code: 'ABCDEFGHJK',
    members: [
      { id: 0, name: 'Host', ready: false, connected: true, part: 'P1' },
      { id: 1, name: 'Alex', ready: false, connected: true, part: 'P2' },
    ],
    transport: { position: 1.5, speed: 1, transpose: 0, loop: true, playing: true, startedAt: 0 },
  });
  vi.mocked(capture).mockResolvedValue('mic');
  vi.stubGlobal('navigator', { mediaDevices: { enumerateDevices: async () => [] } });
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Start · Microphone' })),
  );
  const emit = vi.mocked(capture).mock.calls.at(-1)![5];
  const sample = {
    input: 0,
    at: performance.now(),
    frequency: 196,
    level: 0.1,
    clarity: 1,
    state: 'voiced' as const,
    part: 'P2',
  };
  act(() => {
    emit(sample);
    vi.advanceTimersByTime(200);
  });
  socket.receive({
    type: 'pitch',
    id: 0,
    revision: 1,
    sequence: 1,
    samples: [{ ...sample, part: 'P1' }],
  });
  act(() => vi.advanceTimersByTime(200));
  expect(screen.getByText(/Lower .*Uncertain/)).toBeVisible();
  expect(screen.queryByText(/In-tune samples/)).toBeNull();
});
