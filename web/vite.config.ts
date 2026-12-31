/// <reference types="vitest" />
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { precacheServiceWorker } from './sw/precache';
import { siteFiles } from './seo/site';

// Build information for the settings "About" section.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};
export const envDir = fileURLToPath(new URL('../', import.meta.url));

export function webConfig(mode: string, directory = envDir) {
  const env = loadEnv(mode, directory, 'VITE_');
  const liveParty = env.VITE_PARTY_LIVE === 'true';
  const gitSha =
    process.env.GITHUB_SHA ||
    spawnSync('git', ['rev-parse', 'HEAD'], {
      cwd: directory,
      encoding: 'utf8',
    }).stdout;
  const revision = gitSha?.trim().slice(0, 7) || 'dev';

  return {
    envDir: directory,
    plugins: [react(), siteFiles(), precacheServiceWorker()],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __GIT_SHA__: JSON.stringify(revision),
    },
    build: {
      rollupOptions: {
        input: liveParty ? ['index.html', 'party.html'] : 'index.html',
      },
    },
    server: {
      host: true,
      port: 5173,
      proxy: liveParty
        ? {
            '/party/ws': { target: process.env.KTONE_ROOMS_URL ?? 'ws://127.0.0.1:8787', ws: true },
          }
        : undefined,
    },
    preview: { port: 4173, strictPort: true },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}', 'sw/**/*.test.ts', 'seo/**/*.test.ts'],
    },
  };
}

export default defineConfig(({ mode }) => webConfig(mode));
