import { expect, test } from '@playwright/test';

import { loadEnv } from 'vite';
import { resolveSiteUrl } from '../seo/site';
import { envDir } from '../vite.config';

const SITE = resolveSiteUrl(loadEnv('production', envDir, 'VITE_').VITE_SITE_URL);

test('the head carries title, description, canonical and link preview tags', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/^kTone – Тюнер для голоса и пение по нотам/);
  const title = await page.title();
  expect(title.length).toBeLessThanOrEqual(65);

  const description = await page.locator('meta[name="description"]').getAttribute('content');
  expect(description).toMatch(/^Тюнер для вокалистов/);
  expect(description?.length).toBeGreaterThan(120);
  expect(description?.length).toBeLessThanOrEqual(160);
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute(
    'content',
    /MusicXML.*MXL.*MIDI.*MuseScore/,
  );
  await expect(page.locator('meta[name="twitter:description"]')).toHaveAttribute(
    'content',
    /MusicXML.*MXL.*MIDI.*MuseScore/,
  );

  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${SITE}/`);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', `${SITE}/`);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    `${SITE}/og-image.png`,
  );
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    'content',
    'summary_large_image',
  );

  const jsonLd = await page.locator('script[type="application/ld+json"]').textContent();
  const data = JSON.parse(jsonLd ?? '');
  expect(data['@type']).toBe('WebApplication');
  expect(data.url).toBe(`${SITE}/`);
  expect(data.description).toBe(description);
  expect(data.featureList.join(' ')).toMatch(/MusicXML.*MXL.*MIDI.*MuseScore/);
  expect(data.featureList.join(' ')).toContain('центах');
  expect(data.sameAs).toBe('https://github.com/Severnbli/kTone');
  expect(data.isBasedOn['@type']).toBe('SoftwareSourceCode');
  expect(data.isBasedOn.codeRepository).toBe('https://github.com/Severnbli/kTone');
  expect(data.license).toContain('gpl-3.0');

  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest.name).toContain('пение по нотам');
  expect(manifest.description).toContain('MusicXML');
  // The preview image is served as a real PNG.
  const image = await page.request.get('/og-image.png');
  expect(image.ok()).toBe(true);
  expect(image.headers()['content-type']).toBe('image/png');
});

test('the static fallback is in the HTML and replaced by the app', async ({ page }) => {
  const html = await (await page.request.get('/')).text();
  expect(html).toContain('MusicXML, MXL, MIDI или MuseScore');
  expect(html).toContain('class="seo-fallback"');
  expect(html).toContain('<h1>kTone – тюнер для голоса и пение по нотам</h1>');
  expect(html).toContain('<a href="https://github.com/Severnbli/kTone">');

  await page.goto('/');
  await expect(page.getByTestId('start-stop')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Тюнер' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Практика' })).toBeVisible();
  await expect(page.locator('.note-hint')).toContainText('Начать');
  await expect(page.locator('.seo-fallback')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('kTone');
});

test('the fallback stays visible if the application script fails to load', async ({ page }) => {
  await page.route('**/assets/*.js', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'kTone – тюнер для голоса и пение по нотам',
  );
  await expect(page.locator('.seo-fallback li').first()).toBeVisible();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the fallback describes the app and asks for JavaScript', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'kTone – тюнер для голоса и пение по нотам',
    );
    await expect(page.locator('.seo-fallback li').first()).toBeVisible();
    // Chromium's disabled-JS emulation does not render <noscript> like a real
    // no-JS browser, so check the markup rather than its visibility.
    expect(await page.locator('.seo-fallback noscript').innerHTML()).toContain(
      'Для работы kTone нужен JavaScript',
    );
  });
});

test('robots.txt and sitemap.xml point at the site', async ({ request }) => {
  const robots = await request.get('/robots.txt');
  expect(await robots.text()).toContain(`Sitemap: ${SITE}/sitemap.xml`);
  const sitemap = await request.get('/sitemap.xml');
  expect(await sitemap.text()).toContain(`<loc>${SITE}/</loc>`);
});
