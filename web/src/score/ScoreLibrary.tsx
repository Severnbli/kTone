import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/context';
import { importScore } from './import';
import { listScores, loadScore, removeScore, saveScore } from './library';
import type { Score } from './model';

export function Library({
  onOpen,
  onDelete,
}: {
  onOpen: (id: number, score: Score) => void;
  onDelete: (id: number) => void;
}) {
  const { t } = useI18n();
  const [entries, setEntries] = useState<Awaited<ReturnType<typeof listScores>>>([]);
  const [draft, setDraft] = useState<Score | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<number | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    listScores()
      .then(
        (items) => {
          if (mounted.current) setEntries(items);
        },
        () => {
          if (mounted.current) setError(t.libraryFailed);
        },
      )
      .finally(() => {
        if (mounted.current) setBusy(false);
      });
    return () => {
      mounted.current = false;
    };
  }, [t]);
  async function run(action: () => Promise<void>, message = t.libraryFailed) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (reason) {
      setError(
        message === t.importFailed && reason instanceof Error
          ? message + ' – ' + reason.message
          : message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="score-library">
      {error && <p role="alert">{error}</p>}
      {draft ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const id = await saveScore(name, draft);
              if (mounted.current) onOpen(id, { ...draft, title: name.trim() });
            });
          }}
        >
          <label>
            {t.scoreName}
            <input
              required
              maxLength={128}
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={busy}
            />
          </label>
          <button className="btn" disabled={busy || !name.trim()}>
            {t.saveScore}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => setDraft(null)}>
            {t.cancel}
          </button>
        </form>
      ) : (
        <>
          <label className="import-score">
            <span>{t.importScore}</span>
            <input
              type="file"
              accept=".musicxml,.xml,.mxl,.mid,.midi,.mscz,.mscx"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file)
                  void run(async () => {
                    const score = await importScore(file);
                    setName((score.title.trim() || file.name).slice(0, 128));
                    setDraft(score);
                  }, t.importFailed);
              }}
            />
          </label>
          {!entries.length && !busy && !error && <p className="empty-library">{t.emptyLibrary}</p>}
          {entries.map((entry) => (
            <div key={entry.id} className="score-entry">
              <button
                className="btn open-score"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const score = await loadScore(entry.id);
                    if (mounted.current) onOpen(entry.id, { ...score, title: entry.name });
                  })
                }
              >
                <span>{entry.name}</span>
                <span aria-hidden="true">›</span>
              </button>
              {deleting === entry.id ? (
                <>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await removeScore(entry.id);
                        onDelete(entry.id);
                        setEntries((items) => items.filter((item) => item.id !== entry.id));
                        setDeleting(null);
                      })
                    }
                  >
                    {t.deleteScore}
                  </button>
                  <button className="btn" disabled={busy} onClick={() => setDeleting(null)}>
                    {t.cancel}
                  </button>
                </>
              ) : (
                <button
                  className="btn"
                  disabled={busy}
                  aria-label={t.deleteScore + ' ' + entry.name}
                  onClick={() => setDeleting(entry.id)}
                >
                  {t.deleteScore}
                </button>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
