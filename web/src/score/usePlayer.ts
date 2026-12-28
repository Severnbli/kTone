import { useCallback, useEffect, useRef, useState } from 'react';
import { resumeContext } from '../audio/lifecycle';
import { Player, Synth, type Playback } from './player';
import type { Timeline, beats } from './timeline';

export function usePlayer(track: Timeline, grid: ReturnType<typeof beats>, config: Playback) {
  const session = useRef<{ context: AudioContext; player: Player } | null>(null);
  const [position, setPosition] = useState(0);
  const [running, setRunning] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState(false);
  const [starting, setStarting] = useState(false);

  function sync(player: Player) {
    setPosition(player.position);
    setRunning(player.running);
    setCountdown(player.countdown);
  }
  useEffect(() => {
    const player = session.current?.player;
    if (player) {
      player.configure(config, player.position, grid);
      sync(player);
    } else setPosition((value) => (value < config.from || value > config.to ? config.from : value));
  }, [config, grid]);
  useEffect(() => {
    if (!running) return;
    const { context, player } = session.current!;
    function pause() {
      player.pause();
      sync(player);
    }
    function interrupt() {
      if (context.state !== 'running' || document.hidden) pause();
    }
    const timer = setInterval(() => {
      player.pump();
      sync(player);
    }, 25);
    document.addEventListener('visibilitychange', interrupt);
    context.addEventListener('statechange', interrupt);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', interrupt);
      context.removeEventListener('statechange', interrupt);
    };
  }, [running]);
  useEffect(
    () => () => {
      const current = session.current;
      session.current = null;
      current?.player.pause();
      void current?.context.close();
    },
    [],
  );

  async function toggle() {
    setError(false);
    if (session.current?.player.running) {
      session.current.player.pause();
      sync(session.current.player);
      return;
    }
    setStarting(true);
    try {
      if (!session.current) {
        const context = new AudioContext();
        session.current = { context, player: new Player(new Synth(context), track, grid, config) };
        session.current.player.configure(config, position);
      }
      const current = session.current;
      const ready = await resumeContext(current.context);
      if (session.current !== current || document.hidden) return;
      if (!ready) {
        setError(true);
        return;
      }
      current.player.play(current.player.position);
      sync(current.player);
    } catch {
      session.current?.player.pause();
      setError(true);
    } finally {
      setStarting(false);
    }
  }
  function seek(time: number) {
    const player = session.current?.player;
    if (player) {
      player.configure(config, time);
      sync(player);
    } else setPosition(time);
  }
  const observe = useCallback(() => session.current?.player.observation(), []);
  return { observe, position, running, countdown, error, starting, toggle, seek };
}
