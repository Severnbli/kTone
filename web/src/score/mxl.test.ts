// @vitest-environment node
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import { describe, expect, it, vi } from 'vitest';
import entries from './fixtures/entries.musicxml?raw';
import { importScore } from './import';
import { importMusicXml } from './musicxml';
import { importMxl } from './mxl';

async function archive(path: string, extra?: string) {
  const zip = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  await zip.add(
    'META-INF/container.xml',
    new TextReader(`<container><rootfiles><rootfile full-path="${path}"/></rootfiles></container>`),
  );
  await zip.add('other.xml', new TextReader('<wrong/>'));
  await zip.add('scores/entries.musicxml', new TextReader(entries));
  if (extra) await zip.add(extra, new TextReader('test'));
  return zip.close();
}

describe('compressed MusicXML', () => {
  it('uses the manifest and preserves the uncompressed score', async () => {
    const bytes = await archive('scores/entries.musicxml');
    expect(await importMxl(bytes)).toEqual(importMusicXml(new TextEncoder().encode(entries)));
  });

  it('rejects missing roots, unsafe paths and truncated archives', async () => {
    await expect(importMxl(await archive('missing.xml'))).rejects.toThrow('reference');
    const bytes = await archive('scores/entries.musicxml', '../outside.xml');
    await expect(importMxl(bytes)).rejects.toThrow(/Unsafe filename|archive entry/);
    await expect(importMxl(bytes.slice(0, 100))).rejects.toThrow();
  });

  it('bounds the declared expansion before reading data', async () => {
    const bytes = await archive('scores/entries.musicxml');
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const offset = data.getUint32(bytes.length - 6, true);
    data.setUint32(offset + 24, 31 * 1024 * 1024, true);
    await expect(importMxl(bytes)).rejects.toThrow();
  });

  it('terminates an unresponsive worker', async () => {
    vi.useFakeTimers();
    const terminate = vi.fn();
    vi.stubGlobal(
      'Worker',
      class {
        postMessage() {}
        terminate = terminate;
      },
    );
    try {
      const file = new File([entries], 'entries.xml');
      const result = expect(importScore(file)).rejects.toThrow('timed out');
      await vi.advanceTimersByTimeAsync(5000);
      await result;
      expect(terminate).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
