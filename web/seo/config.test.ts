// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { webConfig } from '../vite.config';

it('always builds Party and only proxies live rooms when enabled', () => {
  const root = mkdtempSync(join(tmpdir(), 'ktone-env-'));
  try {
    writeFileSync(join(root, '.env'), 'VITE_PARTY_LIVE=true\n');
    vi.stubEnv('VITE_PARTY_LIVE', undefined);
    vi.stubEnv('GITHUB_SHA', 'abcdef1234');
    const settings = webConfig('production', root);
    expect(settings.build.rollupOptions.input).toContain('party.html');
    expect(settings.define.__GIT_SHA__).toBe('"abcdef1"');
    vi.stubEnv('VITE_PARTY_LIVE', 'false');
    const disabled = webConfig('production', root);
    expect(disabled.build.rollupOptions.input).toEqual(settings.build.rollupOptions.input);
    expect(disabled.server.proxy).toBeUndefined();
    expect(settings.server.proxy).toHaveProperty('/party/ws');
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});
