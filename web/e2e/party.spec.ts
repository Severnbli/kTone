import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

test('an installed solo app opens the live Party invitation with its room code', async ({
  page,
}) => {
  test.skip(process.env.VITE_PARTY_LIVE !== '1', 'Party is opt-in');
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.goto('/party.html?room=ABCDEFGHJK');
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.getByLabel('Код комнаты')).toHaveValue('ABCDEFGHJK');
  await expect(page.getByRole('button', { name: 'Создать комнату' })).toBeVisible();
});
