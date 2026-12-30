import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nProvider';
import { DEFAULT_SETTINGS } from '../settings';
import { demoScore } from './demo';
import { LiveParty } from './LiveParty';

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

it('rejects a score with extra data before rendering it', () => {
  const socket = join();
  socket.receive({ type: 'score', scoreRevision: 1, score: { ...demoScore, audio: 'unexpected' } });
  expect(socket.close).toHaveBeenCalled();
  expect(screen.getByRole('alert')).toBeVisible();
});
