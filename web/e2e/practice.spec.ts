import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow', viewport: { width: 360, height: 640 } });

test('imports a local score offline and reopens it after reload', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');
  await context.setOffline(true);
  await page.reload();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Партитуры').click();
  const file = page.getByLabel('Импорт MusicXML / MXL');
  await expect(file).toBeEnabled();
  await file.setInputFiles('src/score/fixtures/entries.musicxml');
  await button('Сохранить').click();
  await expect(page.getByRole('combobox')).toHaveValue('P1');
  await page.reload();
  await button('Партитуры').click();
  await button('First entries').click();
  await page.getByRole('combobox').selectOption('P2');
  await expect(page.getByRole('combobox')).toHaveValue('P2');
});
