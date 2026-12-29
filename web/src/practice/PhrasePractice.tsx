import { useCallback, useEffect, useRef, useState } from 'react';
import { MicError } from '../audio/mic';
import { MicIcon, PlayIcon, StopIcon } from '../components/icons';
import { useI18n } from '../i18n/context';
import { isAndroidApp } from '../platform';
import type { Settings } from '../settings';
import { playReference, playTake, recordTake } from './audio';
import { PhraseChart, type NumberedTake } from './PhraseChart';
import { practiceStrings } from './strings';
import './phrase.css';

type Phase = 'idle' | 'reference' | 'permission' | 'prepare' | 'recording' | 'analyzing' | 'replay';

export function PhrasePractice({
  settings,
  onExit,
  onPlayback,
}: {
  settings: Settings;
  onExit: () => void;
  onPlayback?: (running: boolean) => void;
}) {
  const { lang, t } = useI18n();
  const s = practiceStrings[lang];
  const heading = useRef<HTMLHeadingElement>(null);
  const operation = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [playingTake, setPlayingTake] = useState<number | null>(null);
  const [playbackStarted, setPlaybackStarted] = useState(false);
  const [message, setMessage] = useState<'finished' | 'interrupted' | null>(null);
  const [error, setError] = useState('');
  const [takes, setTakes] = useState<NumberedTake[]>([]);
  const capturing = phase === 'permission' || phase === 'prepare' || phase === 'recording';

  useEffect(() => {
    if (phase === 'idle' || phase === 'analyzing') return;
    onPlayback?.(true);
    return () => onPlayback?.(false);
  }, [phase, onPlayback]);

  const stop = useCallback(() => {
    operation.current?.abort();
    operation.current = null;
    setPhase('idle');
    setPlayingTake(null);
    setPlaybackStarted(false);
    setMessage(null);
  }, []);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    const pause = () => {
      if (operation.current) {
        stop();
        setMessage('interrupted');
      }
    };
    const visibilityChanged = () => {
      if (document.hidden) pause();
    };
    const leavePage = () => {
      // A document restored from the back-forward cache keeps its React state.
      stop();
      setTakes([]);
      setError('');
    };
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('pagehide', leavePage);
    return () => {
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('pagehide', leavePage);
      operation.current?.abort();
      operation.current = null;
    };
  }, [stop]);

  async function run(kind: 'record' | 'play', take?: NumberedTake) {
    if (operation.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    operation.current = controller;
    setError('');
    setMessage(null);
    const markPlaybackStart = () => {
      if (!signal.aborted) setPlaybackStarted(true);
    };
    try {
      if (kind === 'record') {
        setPhase('permission');
        const audio = await recordTake(
          {
            a4Hz: settings.a4Hz,
            deviceId: settings.micDeviceId,
            lowRange: settings.lowRange,
            leadIn: 1,
            onReady: () => {
              if (!signal.aborted) setPhase('prepare');
            },
            onStart: () => {
              if (!signal.aborted) setPhase('recording');
            },
            onCaptured: () => {
              if (!signal.aborted) setPhase('analyzing');
            },
          },
          signal,
        );
        if (!signal.aborted) {
          setTakes((old) => [{ number: (old[0]?.number ?? 0) + 1, audio }, ...old.slice(0, 1)]);
          setMessage('finished');
        }
      } else if (take) {
        setPhase('replay');
        setPlayingTake(take.number);
        await playTake(take.audio, signal, markPlaybackStart);
      } else {
        setPhase('reference');
        await playReference(settings.a4Hz, signal, markPlaybackStart);
      }
    } catch (failure) {
      if (!signal.aborted) {
        if (failure instanceof MicError) {
          setError(
            {
              denied: isAndroidApp() ? t.micDeniedAndroid : t.micDenied,
              unsupported: t.micUnsupported,
              notFound: t.micNotFound,
              error: s.captureError,
            }[failure.code],
          );
        } else {
          setError(kind === 'record' ? s.captureError : s.playbackError);
        }
        controller.abort();
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setPhase('idle');
        setPlayingTake(null);
        setPlaybackStarted(false);
      }
    }
  }

  const status = {
    idle: message ? s[message] : '',
    permission: s.permission,
    prepare: s.prepare,
    recording: s.recording,
    analyzing: s.analyzing,
    reference: s.referencePlaying,
    replay: `${s.replaying} · ${s.take} ${playingTake}`,
  }[phase];

  return (
    <main className="phrase-screen">
      <div className="phrase-content">
        <header className="phrase-header">
          <button
            type="button"
            className="btn phrase-back"
            data-testid="practice-exit"
            onClick={() => {
              stop();
              onExit();
            }}
          >
            <span aria-hidden="true">‹</span>
            {s.back}
          </button>
          <h1 ref={heading} tabIndex={-1} data-testid="practice-title">
            {t.repeatPhrase}
          </h1>
          <p>{s.instructions}</p>
        </header>
        <PhraseChart
          settings={settings}
          takes={takes}
          showCursor={phase === 'recording' || playbackStarted}
        />
        <div className="phrase-actions">
          <button
            type="button"
            className="btn"
            data-testid="practice-reference"
            disabled={phase !== 'idle' && phase !== 'reference'}
            onClick={() => (phase === 'reference' ? stop() : void run('play'))}
          >
            {phase === 'reference' ? <StopIcon /> : <PlayIcon />}
            {phase === 'reference' ? s.stopListening : s.listen}
          </button>
          <button
            type="button"
            className="btn phrase-record"
            data-testid="practice-record"
            disabled={phase !== 'idle' && !capturing}
            onClick={() => (capturing ? stop() : void run('record'))}
          >
            {capturing ? <StopIcon /> : <MicIcon />}
            {capturing ? s.cancel : takes.length ? s.repeat : s.record}
          </button>
        </div>
        <div
          className="phrase-status"
          data-phase={phase}
          data-testid="practice-status"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {status}
        </div>
        {error && (
          <p className="phrase-error" role="alert">
            {error}
          </p>
        )}
        {takes.length > 0 && (
          <section className="phrase-takes">
            <h2>{s.takes}</h2>
            <ul>
              {takes.map((take, i) => {
                const playing = playingTake === take.number;
                const label = `${s.take} ${take.number}`;
                return (
                  <li key={take.number} data-testid={`practice-take-${take.number}`}>
                    <i
                      className={`phrase-key ${i === 0 ? 'current' : 'previous'}`}
                      aria-hidden="true"
                    />
                    <div>
                      <strong>{label}</strong>
                      {!take.audio.points.some(({ midi }) => midi !== null) && (
                        <small>{s.noPitch}</small>
                      )}
                    </div>
                    <button
                      className="btn phrase-replay"
                      type="button"
                      disabled={phase !== 'idle' && !playing}
                      aria-label={`${playing ? s.stop : s.play} · ${label}`}
                      data-testid={`practice-replay-${take.number}`}
                      onClick={() => (playing ? stop() : void run('play', take))}
                    >
                      {playing ? <StopIcon /> : <PlayIcon />}
                      {playing ? s.stop : s.play}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        <p className="phrase-privacy">{s.privacy}</p>
      </div>
    </main>
  );
}
