import { compileScore, type Score } from './model';

const maxBytes = 50 * 1024 * 1024;
const maxScores = 100;
const storeName = 'scores';

interface Entry {
  id: number;
  name: string;
  bytes: number;
  score: Score;
}

async function openLibrary() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ktone-scores', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, { keyPath: 'id', autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore, result: (value: T) => void) => void,
): Promise<T> {
  const db = await openLibrary();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      let value: T;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error ?? new Error('Score library full'));
      operation(tx.objectStore(storeName), (result) => {
        value = result;
      });
    });
  } finally {
    db.close();
  }
}

export function listScores() {
  return transaction<Pick<Entry, 'id' | 'name'>[]>('readonly', (store, result) => {
    const entries: Pick<Entry, 'id' | 'name'>[] = [];
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return result(entries);
      const { id, name } = cursor.value as Entry;
      entries.push({ id, name });
      cursor.continue();
    };
  });
}

export async function saveScore(name: string, score: Score) {
  name = name.trim();
  if (!name || name.length > 128) throw new Error('Invalid score name');
  score = structuredClone(score);
  compileScore(score);
  const bytes = new TextEncoder().encode(JSON.stringify({ name, score })).length;
  return transaction<number>('readwrite', (store, result) => {
    // Count and insert in one transaction so simultaneous imports share the limit.
    let total = bytes;
    let count = 0;
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (total > maxBytes || count >= maxScores) return store.transaction.abort();
      if (cursor) {
        total += (cursor.value as Entry).bytes;
        count++;
        cursor.continue();
      } else {
        const insert = store.add({ name, score, bytes });
        insert.onsuccess = () => result(Number(insert.result));
      }
    };
  });
}

export async function loadScore(id: number) {
  const entry = await transaction<Entry | undefined>('readonly', (store, result) => {
    const request = store.get(id);
    request.onsuccess = () => result(request.result);
  });
  if (!entry) throw new Error('Score not found');
  compileScore(entry.score);
  return entry.score;
}

export function removeScore(id: number) {
  return transaction<void>('readwrite', (store, result) => {
    store.delete(id);
    result();
  });
}
