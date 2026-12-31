import { once } from 'node:events';
import { chromium, expect } from '@playwright/test';
import { preview } from 'vite';
import { createRoomServer } from '../../server/server.js';

const origin = 'http://127.0.0.1:4173';
const rooms = createRoomServer(origin);
let site;
let browser;

async function singer(name, frequencies) {
  const page = await browser.newPage({
    serviceWorkers: 'allow',
    viewport: frequencies.length === 2 ? { width: 1280, height: 800 } : { width: 390, height: 844 },
  });
  await page.addInitScript((tones) => {
    localStorage.setItem('ktone.settings.v1', JSON.stringify({ lang: 'en', naming: 'letter' }));
    // Replace only the microphone boundary. The app still splits and analyzes the stream.
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = new AudioContext();
      const output = audio.createMediaStreamDestination();
      output.channelCount = tones.length;
      const channels = audio.createChannelMerger(tones.length);
      channels.connect(output);
      tones.forEach((frequency, index) => {
        const oscillator = audio.createOscillator();
        oscillator.frequency.value = frequency;
        oscillator.connect(channels, 0, index);
        oscillator.start();
      });
      await audio.resume();
      return output.stream;
    };
  }, frequencies);
  await page.goto(origin);
  await page.waitForFunction(
    async () => !!(await navigator.serviceWorker.getRegistration()),
    null,
    {
      timeout: 10000,
    },
  );
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 });
  await page.goto(invitation);
  await expect(page.getByLabel('Display name')).toBeVisible();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.getByLabel('Display name').fill(name);
  await page.getByRole('button', { name: name === 'Host' ? 'Create room' : 'Join' }).click();
  await expect(page.getByText('Participants')).toBeVisible();
  return page;
}

let invitation = origin + '/party.html';
try {
  rooms.server.listen(0, '127.0.0.1');
  await once(rooms.server, 'listening');
  site = await preview({
    preview: {
      host: '127.0.0.1',
      proxy: { '/party/ws': { target: 'ws://127.0.0.1:' + rooms.server.address().port, ws: true } },
    },
  });
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const host = await singer('Host', [440, 523.25]);
  await host.locator('.invite summary').click();
  invitation = await host.locator('.invite a').evaluate((link) => link.href);
  // Drop the guest's upstream socket so the server releases the session before retry.
  const connection = once(rooms.server, 'upgrade');
  const guest = await singer('Alex', [392]);
  const [, guestSocket] = await connection;
  const other = await singer('Sam', [329.63]);
  const pages = [host, guest, other];
  await host.locator('#shared-score').selectOption('demo');
  for (const [name, part] of [
    ['Host', 'P1'],
    ['Alex', 'P1'],
    ['Sam', 'P2'],
  ]) {
    const assignment = host.getByLabel('Part ' + name);
    await assignment.selectOption(part);
    await expect(assignment).toHaveValue(part);
  }
  await host.getByLabel('Channels').selectOption('2');
  await host.getByLabel('Part 2').selectOption('P2');
  for (const page of pages) {
    await page.getByRole('button', { name: 'Ready' }).click();
    await page.getByRole('button', { name: 'Start · Microphone' }).click();
  }
  await expect(host.locator('.member').getByText('Ready')).toHaveCount(3);
  for (const page of pages) {
    const readings = page.locator('.party-reading');
    await expect(readings).toHaveCount(4);
    for (const note of [/Upper .*A4/, /Lower .*C5/, /Upper .*G4/, /Lower .*E4/]) {
      await expect(readings.filter({ hasText: note })).toBeVisible();
    }
  }
  console.log('Four distinct readings reached all three clients');
  await host.getByRole('button', { name: 'Play' }).click();
  for (const page of pages) {
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
    await expect
      .poll(async () => Number(await page.getByLabel('Position').inputValue()))
      .toBeGreaterThan(0);
  }
  await host.getByRole('button', { name: 'Pause' }).click();
  for (const page of pages) {
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
    await expect(page.getByLabel('Position')).toHaveValue(
      await host.getByLabel('Position').inputValue(),
    );
  }

  guestSocket.destroy();
  await expect(guest.getByRole('status')).toHaveText('Disconnected');
  await expect(guest.getByRole('button', { name: 'Start · Microphone' })).toBeVisible();
  await expect(guest.locator('.party-inputs .party-reading')).toHaveCount(0);
  await expect(host.locator('.member')).toHaveCount(3);
  await expect(host.getByLabel('Part Alex')).toHaveValue('P1');
  await guest.getByRole('button', { name: 'Start · Microphone' }).click();
  await expect(host.locator('.party-reading').filter({ hasText: /Upper .*G4/ })).toBeVisible();
  await host.getByRole('button', { name: 'End room' }).click();
  await expect(guest.getByLabel('Display name')).toBeVisible();
  console.log('Shared transport, reconnect and room closure passed');
} finally {
  await browser?.close();
  site?.httpServer.close();
  rooms.close();
}
