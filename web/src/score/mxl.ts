import { Uint8ArrayReader, ZipReader, type FileEntry } from '@zip.js/zip.js';
import { importMuseScore } from './museScore';
import { importMusicXml } from './musicxml';
import { children, parseXml } from './xml';

const maxExpanded = 30 * 1024 * 1024;
const manifestPath = 'META-INF/container.xml';

async function readEntry(entry: FileEntry) {
  const bytes = new Uint8Array(entry.uncompressedSize);
  let length = 0;
  await entry.getData(
    new WritableStream<Uint8Array>({
      write(chunk) {
        if (length + chunk.length > bytes.length) throw new Error('Excessive archive expansion');
        bytes.set(chunk, length);
        length += chunk.length;
      },
    }),
  );
  if (length !== bytes.length) throw new Error('Truncated archive entry');
  return bytes;
}

export async function importMxl(bytes: Uint8Array) {
  if (
    bytes.length > 10 * 1024 * 1024 ||
    bytes[0] !== 80 ||
    bytes[1] !== 75 ||
    bytes[2] !== 3 ||
    bytes[3] !== 4
  ) {
    throw new Error('Invalid or oversized MXL');
  }
  const reader = new ZipReader(new Uint8ArrayReader(bytes), {
    useWebWorkers: false,
    checkCrc32: true,
    checkOverlappingEntry: true,
    strictness: 'strict',
  });
  const files = new Map<string, FileEntry>();
  const names = new Set<string>();
  let total = 0;
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      const name = entry.filename;
      const segments = name.replace(/\/$/, '').split('/');
      if (
        names.size >= 128 ||
        names.has(name) ||
        name.length > 1024 ||
        /[\\:\0]/.test(name) ||
        segments.some((part) => !part || part === '..' || part === '.') ||
        entry.symlink ||
        entry.encrypted ||
        /\.(zip|mxl|mscz|jar|7z)$/i.test(name)
      ) {
        throw new Error('Unsupported archive entry');
      }
      names.add(name);
      total += entry.uncompressedSize;
      if (!Number.isSafeInteger(total) || total > maxExpanded) throw new Error('Archive too large');
      if (!entry.directory) files.set(name, entry);
    }
    const manifest = files.get(manifestPath);
    if (!manifest || manifest.uncompressedSize > 65536)
      throw new Error('Missing or oversized MXL manifest');
    const container = parseXml(await readEntry(manifest));
    const roots = children(container, 'rootfiles')[0];
    const candidates = roots ? children(roots, 'rootfile') : [];
    const native = candidates.filter((item) => item.attributes['full-path']?.endsWith('.mscx'));
    if (native.length > 1) throw new Error('Ambiguous MuseScore archive');
    const file = native[0] ?? candidates[0];
    const path = file?.attributes['full-path'];
    const type = file?.attributes['media-type'];
    const score = path && files.get(path);
    if (
      container.name !== 'container' ||
      !score ||
      path === manifestPath ||
      (!native.length && type && type !== 'application/vnd.recordare.musicxml+xml')
    ) {
      throw new Error('Invalid MXL score reference');
    }
    const bytes = await readEntry(score);
    return native.length ? importMuseScore(bytes) : importMusicXml(bytes);
  } finally {
    await reader.close();
  }
}
