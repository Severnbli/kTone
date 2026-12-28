import { readMusicXml } from './musicxml';
import { readMuseScore } from './museScore';
import { parseXml } from './xml';
import { importMidi } from './midi';
import { importMxl } from './mxl';

self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  try {
    const bytes = new Uint8Array(event.data);
    const score =
      bytes[0] === 77 && bytes[1] === 84 && bytes[2] === 104 && bytes[3] === 100
        ? importMidi(bytes)
        : bytes[0] === 80 && bytes[1] === 75
          ? await importMxl(bytes)
          : readScore(bytes);
    self.postMessage({ score });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Score import failed' });
  }
};

function readScore(bytes: Uint8Array) {
  const root = parseXml(bytes);
  return root.name === 'museScore' ? readMuseScore(root) : readMusicXml(root);
}
