import { useI18n } from '../i18n/context';
import { DroneIcon, ScoreIcon } from './icons';

export type Mode = 'tuner' | 'practice';

export function Brand() {
  const { t } = useI18n();
  return (
    <h1 className="brand">
      <img
        className="brand-logo"
        src="/icons/icon-192.png"
        alt={t.appTitle}
        width="32"
        height="32"
      />
      <span className="brand-word" aria-hidden="true">
        {t.appTitle}
      </span>
    </h1>
  );
}

export function ModeTabs({ mode, onChange }: { mode: Mode; onChange?: (mode: Mode) => void }) {
  const { t } = useI18n();
  return (
    <div className="mode-tabs" role="tablist" aria-label={t.mode}>
      {(['tuner', 'practice'] as const).map((item) => (
        <button
          type="button"
          key={item}
          role="tab"
          id={item + '-tab'}
          aria-controls={item + '-panel'}
          aria-selected={mode === item}
          disabled={!onChange}
          tabIndex={mode === item ? 0 : -1}
          onClick={() => onChange?.(item)}
          onKeyDown={(event) => {
            if (!onChange || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
              return;
            event.preventDefault();
            const next =
              event.key === 'Home'
                ? 'tuner'
                : event.key === 'End'
                  ? 'practice'
                  : item === 'tuner'
                    ? 'practice'
                    : 'tuner';
            onChange(next);
            document.getElementById(next + '-tab')?.focus();
          }}
        >
          {item === 'tuner' ? <DroneIcon /> : <ScoreIcon />}
          {t[item]}
        </button>
      ))}
    </div>
  );
}
