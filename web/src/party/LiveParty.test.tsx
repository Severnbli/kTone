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
