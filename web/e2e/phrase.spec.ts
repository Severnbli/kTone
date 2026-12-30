import { expect, test } from '@playwright/test';
import { fakeMicLaunchOptions } from './fakeMic';

test.use({ launchOptions: fakeMicLaunchOptions('a440.wav'), serviceWorkers: 'allow' });

test('a singer can listen, record, review and compare two takes offline', async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await context.setOffline(true);
  await page.reload();
  const writes: string[] = [];
  page.on('request', (request) => {
    if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.url());
  });

  // Enter from an active tuner so the exercise has to acquire its own microphone.
  await page.getByTestId('start-stop').click();
  await expect(page.getByTestId('note-name')).toHaveText('ля');
  await page.getByRole('tab').nth(1).click();
  await page.getByTestId('open-practice').click();
  await expect(page.getByTestId('practice-title')).toBeVisible();
  const status = page.getByTestId('practice-status');
  await page.getByTestId('practice-reference').click();
  await expect(status).toHaveAttribute('data-phase', 'reference');
  await expect(status).toHaveAttribute('data-phase', 'idle');
  for (const n of [1, 2]) {
    await page.getByTestId('practice-record').click();
    await expect(status).toHaveAttribute('data-phase', 'recording');
    await expect(page.getByTestId(`practice-curve-${n}`)).toHaveAttribute('d', /M.+L/);
    await page.getByTestId(`practice-replay-${n}`).click();
    await expect(status).toHaveAttribute('data-phase', 'replay');
    await expect(status).toHaveAttribute('data-phase', 'idle');
  }
  // A steady pitch produces a horizontal SVG path with a zero-height bounding box.
  await expect(page.getByTestId('practice-chart')).toBeVisible();
  for (const n of [1, 2]) {
    await expect(page.getByTestId(`practice-curve-${n}`)).toHaveAttribute('d', /M.+L/);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect(writes).toEqual([]);

  await page.getByTestId('practice-exit').click();
  await page.getByRole('tab').first().click();
  await expect(page.getByTestId('start-stop')).toHaveText('Начать');
  await page.getByTestId('start-stop').click();
  await expect(page.getByTestId('note-name')).toHaveText('ля');
  await page.getByRole('tab').nth(1).click();
  await page.getByTestId('open-practice').click();
  await expect(page.getByTestId('practice-take-1')).toHaveCount(0);
  await page.getByTestId('practice-exit').click();
  await expect(page.getByTestId('open-practice')).toBeFocused();
});
