import { useI18n } from '../i18n/context';
import { isolation, type Session } from './isolation';

export function CalibrationPanel({
  count,
  session,
  change,
}: {
  count: number;
  session?: Session;
  change: (next?: Session) => void;
}) {
  const { lang, t } = useI18n();
  const ru = lang === 'ru';
  const complete = session?.solo.length === count;
  const recording = !!session?.batches;
  const singer = (session?.solo.length ?? 0) + 1;
  return (
    <div className="party-calibration">
      {!session && (
        <p>
          {ru
            ? 'Поднесите микрофон ближе и направьте его в сторону от других певцов.'
            : 'Keep the mic close and point it away from other singers.'}
        </p>
      )}
      {session && !complete && (
        <p role="status">
          {!session.noise.length
            ? ru
              ? 'Соблюдайте тишину 2 секунды.'
              : 'Keep the room quiet for 2 seconds.'
            : ru
              ? 'Поёт только участник у микрофона ' +
                singer +
                '. Пойте 2 секунды с обычной громкостью.'
              : 'Only singer ' + singer + ' sings. Use your usual pitch and volume for 2 seconds.'}
          {recording && (ru ? ' Измерение…' : ' Measuring…')}
        </p>
      )}
      {session?.failed && (
        <p role="alert">
          {ru
            ? 'Проверьте уровень, шум и перегрузку. Отключите автоматическую регулировку усиления и повторите.'
            : 'Check noise, level and clipping. Turn off automatic gain control and retry.'}
        </p>
      )}
      {complete &&
        session.noise.map((noise, i) => {
          const db = isolation(session, i);
          const quality =
            db >= 15
              ? ru
                ? 'Хорошо'
                : 'Good'
              : db >= 8
                ? ru
                  ? 'Средне'
                  : 'Marginal'
                : ru
                  ? 'Плохо'
                  : 'Poor';
          const level = (value: number) => Math.round(20 * Math.log10(Math.max(value, 0.000001)));
          return (
            <p key={i}>
              {t.mic} {i + 1} · {quality} · {Math.round(db)} dB ·{' '}
              {ru ? 'Шум / голос' : 'Noise / voice'} {level(noise)} / {level(session.solo[i][i])}{' '}
              dBFS
            </p>
          );
        })}
      {complete && session.noise.some((_, i) => isolation(session, i) < 15) && (
        <p>
          {ru
            ? 'Переставьте микрофоны и повторите калибровку.'
            : 'Reposition the microphones and recalibrate.'}
        </p>
      )}
      {!recording && (
        <button
          className="btn"
          onClick={() =>
            change(
              !session || complete
                ? { noise: [], solo: [] }
                : { ...session, batches: [], failed: false },
            )
          }
        >
          {!session || complete ? (ru ? 'Калибровка' : 'Calibrate') : ru ? 'Измерить' : 'Measure'}
        </button>
      )}
      {session && !complete && (
        <button className="btn" onClick={() => change()}>
          {ru ? 'Отмена' : 'Cancel'}
        </button>
      )}
    </div>
  );
}
