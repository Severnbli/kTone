import { expect, test } from '@playwright/test';
import { loadEnv } from 'vite';
import { envDir } from '../vite.config';

test.use({ serviceWorkers: 'allow' });

test('the installed app checks the live Party switch for each invitation', async ({ page }) => {
  const response = await page.request.get('/party-config.json');
  expect(response.headers()['cache-control']).toBe('no-store');
  const env = loadEnv('production', envDir, 'VITE_');
  expect(await response.json()).toBe(env.VITE_PARTY_LIVE === 'true');
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const invitation = '/party.html?room=ABCDEFGHJK';
  await page.route('**/party-config.json', (route) => route.fulfill({ json: true }));
  await page.goto(invitation);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.getByLabel('Код комнаты')).toHaveValue('ABCDEFGHJK');
  await expect(page.getByRole('button', { name: 'Создать комнату' })).toBeVisible();

  await page.route('**/party-config.json', (route) => route.fulfill({ json: false }));
  await page.reload();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'kTone' })).toBeVisible();
});
