import { importMusicXml } from './musicxml';
import { importMxl } from './mxl';

self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
  try {
    const bytes = new Uint8Array(event.data);
    const score =
      bytes[0] === 80 && bytes[1] === 75 ? await importMxl(bytes) : importMusicXml(bytes);
    self.postMessage({ score });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Score import failed' });
  }
};
