import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MicError } from '../audio/mic';
import { I18nProvider } from '../i18n/I18nProvider';
import { DEFAULT_SETTINGS } from '../settings';
import { playReference, playTake, recordTake, type Take } from './audio';
import { PhrasePractice } from './PhrasePractice';

vi.mock('./audio', () => ({ playReference: vi.fn(), playTake: vi.fn(), recordTake: vi.fn() }));

const take: Take = {
  samples: Float32Array.of(0.1, 0.2),
  sampleRate: 48000,
  points: [
    { time: 0.05, midi: 62 },
    { time: 0.07, midi: 62.2 },
    { time: 0.08, midi: null },
    { time: 0.09, midi: 65 },
  ],
};

function setup() {
  const onExit = vi.fn();
  const view = render(
    <I18nProvider lang="en">
      <PhrasePractice
        settings={{ ...DEFAULT_SETTINGS, a4Hz: 442, micDeviceId: 'usb' }}
        onExit={onExit}
      />
    </I18nProvider>,
  );
  return { ...view, onExit };
}

describe('Repeat the phrase', () => {
  beforeEach(() => vi.resetAllMocks());

  it('focuses the heading, plays the reference, and cancels playback on exit', () => {
    vi.mocked(playReference).mockImplementation(() => new Promise(() => {}));
    const { onExit } = setup();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Play reference' }));
    const [referenceHz, signal, onStart] = vi.mocked(playReference).mock.calls[0];
    expect(referenceHz).toBe(442);
    expect(screen.queryByTestId('practice-playhead')).toBeNull();
    act(() => onStart?.());
    expect(screen.getByTestId('practice-playhead')).toBeInTheDocument();
    expect(screen.getByTestId('practice-record')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Back to library' }));
    expect(signal.aborted).toBe(true);
    expect(onExit).toHaveBeenCalledOnce();
  });

  it('shows the cue after permission and ignores late completion after cancellation', async () => {
    let resolve!: (take: Take) => void;
    vi.mocked(recordTake).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    setup();
    fireEvent.click(screen.getByTestId('practice-record'));
    const [options, signal] = vi.mocked(recordTake).mock.calls[0];
    expect(options).toMatchObject({ a4Hz: 442, deviceId: 'usb', leadIn: 1 });
    expect(screen.getByRole('status')).toHaveAttribute('data-phase', 'permission');
    act(() => options.onReady?.());
    expect(screen.getByRole('status')).toHaveTextContent('Get ready');
    expect(screen.queryByTestId('practice-playhead')).toBeNull();
    act(() => options.onStart?.());
    expect(screen.getByRole('status')).toHaveTextContent('Sing now');
    expect(screen.getByTestId('practice-playhead')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel recording' }));
    expect(signal.aborted).toBe(true);
    await act(async () => {
      resolve(take);
    });
    expect(screen.queryByTestId('practice-take-1')).toBeNull();
    expect(screen.getByRole('button', { name: 'Record' })).toBeEnabled();
  });

  it('keeps the latest two takes, plots silence as a gap and replays each retained recording', async () => {
    const silent = { ...take, points: [{ time: 0.05, midi: null }] };
    vi.mocked(recordTake)
      .mockResolvedValueOnce(take)
      .mockResolvedValueOnce(silent)
      .mockResolvedValueOnce(take);
    vi.mocked(playTake).mockResolvedValue();
    setup();
    for (let number = 1; number <= 3; number++) {
      await act(async () => {
        fireEvent.click(screen.getByTestId('practice-record'));
      });
      expect(screen.getByTestId(`practice-take-${number}`)).toBeInTheDocument();
    }
    expect(screen.queryByTestId('practice-take-1')).toBeNull();
    expect(screen.getByTestId('practice-curve-2')).toHaveAttribute('d', '');
    expect(screen.getByTestId('practice-take-2')).toHaveTextContent('No pitch detected');
    expect(screen.getByTestId('practice-curve-3').getAttribute('d')?.match(/M/g)).toHaveLength(2);
    await act(async () => {
      fireEvent.click(screen.getByTestId('practice-replay-2'));
    });
    expect(playTake).toHaveBeenCalledWith(silent, expect.any(AbortSignal), expect.any(Function));
  });

  it('ends the singing cue while a completed take is being analyzed', async () => {
    let resolve!: (audio: Take) => void;
    vi.mocked(recordTake).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    setup();
    fireEvent.click(screen.getByTestId('practice-record'));
    const [callbacks] = vi.mocked(recordTake).mock.calls[0];
    act(() => callbacks.onStart?.());
    expect(screen.getByTestId('practice-playhead')).toBeInTheDocument();
    act(() => callbacks.onCaptured?.());
    expect(screen.queryByTestId('practice-playhead')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Plotting your pitch');
    await act(async () => {
      resolve(take);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Recording ready');
  });

  it('stops on background, releases pending audio on unmount and allows retry after a denied microphone', async () => {
    vi.mocked(recordTake)
      .mockRejectedValueOnce(new MicError('denied'))
      .mockImplementation(() => new Promise(() => {}));
    const view = setup();
    fireEvent.click(screen.getByTestId('practice-record'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Microphone access denied');
    fireEvent.click(screen.getByTestId('practice-record'));
    expect(screen.queryByRole('alert')).toBeNull();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    hidden.mockRestore();
    expect(vi.mocked(recordTake).mock.calls[1][1].aborted).toBe(true);
    expect(screen.getByRole('status')).toHaveTextContent('Practice paused');
    fireEvent.click(screen.getByTestId('practice-record'));
    view.unmount();
    expect(vi.mocked(recordTake).mock.calls[2][1].aborted).toBe(true);
  });

  it('keeps takes across a tab switch and clears them when a cached page is restored', async () => {
    vi.mocked(recordTake).mockResolvedValue(take);
    setup();
    await act(async () => {
      fireEvent.click(screen.getByTestId('practice-record'));
    });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    hidden.mockReturnValue(false);
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    hidden.mockRestore();
    expect(screen.getByTestId('practice-take-1')).toBeInTheDocument();
    act(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    act(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    expect(screen.queryByTestId('practice-take-1')).toBeNull();
    expect(screen.queryByTestId('practice-curve-1')).toBeNull();
    expect(screen.getByRole('button', { name: 'Record' })).toBeEnabled();
  });
});
