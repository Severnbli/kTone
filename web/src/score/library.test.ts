// @vitest-environment node
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import entries from './fixtures/entries.musicxml?raw';
import { listScores, loadScore, removeScore, saveScore } from './library';
import { importMusicXml } from './musicxml';

const score = importMusicXml(new TextEncoder().encode(entries));

describe('local score library', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stores named scores across connections and removes them by ID', async () => {
    const id = await saveScore(' Duet ', score);
    expect(await listScores()).toEqual([{ id, name: 'Duet' }]);
    expect(await loadScore(id)).toEqual(score);
    await removeScore(id);
    expect(await listScores()).toEqual([]);
    await expect(loadScore(id)).rejects.toThrow('not found');
  });

  it('rejects invalid names and scores before saving', async () => {
    await expect(saveScore(' ', score)).rejects.toThrow('name');
    await expect(saveScore('Test', { ...score, parts: [] })).rejects.toThrow();
    expect(await listScores()).toEqual([]);
  });

  it('enforces the count limit across simultaneous imports without losing saved scores', async () => {
    const id = await saveScore('First', score);
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, () => saveScore('Duet', score)),
    );
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(await listScores()).toHaveLength(100);
    expect(await loadScore(id)).toEqual(score);
  });
});
