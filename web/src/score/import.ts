import type { Score } from './model';

export async function importScore(file: File): Promise<Score> {
  if (file.size > 10 * 1024 * 1024) throw new Error('File too large');
  const bytes = await file.arrayBuffer();
  const worker = new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' });
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<Score>((resolve, reject) => {
      deadline = setTimeout(() => reject(new Error('Score import timed out')), 5000);
      worker.onmessage = ({ data }: MessageEvent<{ score: Score } | { error: string }>) => {
        if ('error' in data) reject(new Error(data.error));
        else resolve(data.score);
      };
      worker.onerror = worker.onmessageerror = () => {
        reject(new Error('Score worker failed'));
      };
      worker.postMessage(bytes, [bytes]);
    });
  } finally {
    clearTimeout(deadline);
    worker.terminate();
  }
}
