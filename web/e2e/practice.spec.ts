import { expect, test } from '@playwright/test';

import { fakeMicLaunchOptions } from './fakeMic';

test.use({
  launchOptions: fakeMicLaunchOptions('a440.wav'),
  serviceWorkers: 'allow',
  viewport: { width: 360, height: 640 },
});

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
  await page.getByRole('tab', { name: 'Практика' }).click();
  const file = page.getByLabel('Импорт MusicXML / MXL / MIDI / MuseScore');
  await expect(file).toBeEnabled();
  await file.setInputFiles('src/score/fixtures/entries.musicxml');
  await button('Сохранить').click();
  await expect(page.getByLabel('Партия')).toHaveValue('P1');
  await page.reload();
  await page.getByRole('tab', { name: 'Практика' }).click();
  await button('First entries').click();
  await page.getByLabel('Партия').selectOption('P2');
  await expect(page.getByLabel('Партия')).toHaveValue('P2');
});

test('plays the selected bar, follows the cursor and pauses with the microphone active', async ({
  page,
}) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByRole('tab', { name: 'Практика' }).click();
  const file = page.getByLabel('Импорт MusicXML / MXL / MIDI / MuseScore');
  await expect(file).toBeEnabled();
  await file.setInputFiles('src/score/fixtures/entries.musicxml');
  await button('Сохранить').click();
  await expect(page.getByText('фа♯¹')).toBeVisible();
  await page.getByText('Настройки воспроизведения').click();
  await expect(page.getByLabel('Скорость').locator('option[value="1.1"]')).toHaveText('110%');
  await page.getByLabel('Полутоны').selectOption('12');
  await expect(page.getByText('фа♯²')).toBeVisible();
  await page.getByLabel('Повтор').check();
  await page.getByLabel('С такта').selectOption({ value: '1' });
  await expect(page.getByText('Такт 2')).toBeVisible();
  await page.getByLabel('Без звука').check();
  await button('Микрофон').click();
  await expect(page.getByTestId('cents-gauge')).toBeVisible();
  await expect(page.getByTestId('note-name')).toHaveText('ля');
  await expect(button('Воспроизвести')).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('Позиция')).toBeInViewport({ ratio: 1 });
  await button('Воспроизвести').click();
  const position = page.getByLabel('Позиция');
  await expect.poll(async () => Number(await position.inputValue())).toBeGreaterThan(1.4);
  await page.getByRole('tab', { name: 'Тюнер' }).click();
  await expect(page.getByTestId('start-stop')).toHaveText('Начать');
  const paused = await position.inputValue();
  await page.getByRole('tab', { name: 'Практика' }).click();
  await expect(position).toHaveValue(paused);
  await button('Партитуры').click();
  await page.getByTestId('open-practice').click();
  await page.getByTestId('practice-reference').click();
  await expect(page.getByTestId('practice-status')).toHaveAttribute('data-phase', 'reference');
  await page.getByRole('tab', { name: 'Тюнер' }).click();
  await page.getByRole('tab', { name: 'Практика' }).click();
  await expect(page.getByTestId('practice-title')).toHaveCount(0);
  await button('First entries').click();
  await expect(position).toHaveValue(paused);
  await expect(page.getByLabel('Полутоны')).toHaveValue('12');
  await expect(button('Воспроизвести')).toBeVisible();
  await expect(button('Микрофон')).toHaveAttribute('aria-pressed', 'false');
  await page.getByText('Отчёт', { exact: false }).click();
  await expect(page.getByText(/Голос .*%/).first()).toBeVisible();
  await button('Удалить').click();
  await expect(page.getByText('Отчёт', { exact: false })).toHaveCount(0);
  const value = await position.inputValue();
  await expect(position).toHaveValue(value);
  await expect(page.getByText('Такт 2')).toBeVisible();
  await page.getByRole('tab', { name: 'Тюнер' }).click();
  await expect(page.getByTestId('start-stop')).toBeVisible();
});

test('scores steady A4 against both transposed notes and the selected part', async ({ page }) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByRole('tab', { name: 'Практика' }).click();
  const file = page.getByLabel('Импорт MusicXML / MXL / MIDI / MuseScore');
  await expect(file).toBeEnabled();
  await file.setInputFiles('src/score/fixtures/entries.musicxml');
  await button('Сохранить').click();
  await page.getByText('Настройки воспроизведения').click();
  await page.getByLabel('Полутоны').selectOption('2');
  await page.getByLabel('Без звука').check();
  await button('Микрофон').click();
  await expect(page.getByTestId('note-name')).toHaveText('ля');
  await button('Воспроизвести').click();

  // The upper part has G#4 for one beat and tied A4 for three beats.
  const report = page.locator('details').filter({ hasText: 'Отчёт · P1' });
  await report.locator('summary').click();
  const accuracy = /центов (\d+)%/;
  await expect(report.locator('p').filter({ hasText: '0.00 s' })).toContainText('центов 0%');
  await expect(report.locator('p').filter({ hasText: '0.67 s' })).toContainText('центов 100%');
  const summary = await report.locator('p').first().innerText();
  const percent = Number(summary.match(accuracy)?.[1]);
  // Allow for the initial center estimate and frame boundaries.
  expect(percent).toBeGreaterThanOrEqual(70);
  expect(percent).toBeLessThanOrEqual(85);
});

test('imports a MIDI file by signature and shows its part', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('tab', { name: 'Практика' }).click();
  const file = page.getByLabel('Импорт MusicXML / MXL / MIDI / MuseScore');
  await expect(file).toBeEnabled();
  await file.setInputFiles({
    name: 'line.mid',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from([
      77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 77, 84, 114, 107, 0, 0, 0, 11, 0, 144, 69,
      90, 96, 69, 0, 0, 255, 47, 0,
    ]),
  });
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByLabel('Партия')).toHaveValue('1 / 1');
  await expect(page.getByText('ля¹')).toBeVisible();
});

test('recovers from a broken score and plays in phone landscape', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByRole('tab', { name: 'Практика' }).click();
  const file = page.getByLabel('Импорт MusicXML / MXL / MIDI / MuseScore');
  await file.setInputFiles({
    name: 'broken.mid',
    mimeType: 'audio/midi',
    buffer: Buffer.from('MThd'),
  });
  await expect(page.getByRole('alert')).toBeVisible();
  await file.setInputFiles('src/score/fixtures/entries.musicxml');
  await button('Сохранить').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(button('Воспроизвести')).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('Позиция')).toBeInViewport({ ratio: 1 });
  await button('Воспроизвести').click();
  await expect
    .poll(async () => Number(await page.getByLabel('Позиция').inputValue()))
    .toBeGreaterThan(0);
  await button('Пауза').click();
  await expect(button('Воспроизвести')).toBeVisible();
});
