import { observationTime } from './instant.ts';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { start } from '../server.ts';
import { catalog } from '../../../viewer/catalog/index.ts';
import { timestamp } from '../../../fixtures/entities/world.ts';
import { inspect, compare } from './inspect.ts';
const browser = await chromium.launch({ args: ['--disable-partial-raster'] });
const screens = Object.entries(catalog.screens).filter(([, s]) =>
  ['access-rotate-key', 'access-issue'].includes(s.scenario!),
);
assert.equal(screens.length, 2);
const now = observationTime;
const dashboard = catalog.landings.workspace.screen;
screens.push([dashboard, catalog.screens[dashboard]!]);
const approved = process.argv.includes('--check-reference')
  ? JSON.parse(readFileSync('design/ui-approved.json', 'utf8')).cells
  : undefined;
async function capture(time?: number) {
  const site = await start(
    'design/nav/dist/server/entry.mjs',
    undefined,
    '/viewer',
    'spoke',
    false,
    false,
    time,
  );
  const samples = [];
  try {
    for (const [id, s] of screens) {
      const prefix = '/preview/' + randomUUID() + '/' + id;
      const page = await browser.newPage({
        timezoneId: 'UTC',
        locale: 'en-US',
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
        viewport: { width: 1440, height: 950 },
      });
      await page.route('**/*', (route) =>
        new URL(route.request().url()).origin === site.origin ? route.continue() : route.abort(),
      );
      await page.addInitScript('window.__name=fn=>fn');
      await page.clock.setFixedTime(new Date(timestamp));
      await page.goto(site.origin + prefix + s.url);
      await page.locator('astro-island[client="load"][ssr]').first().waitFor({ state: 'detached' });
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      if (id !== dashboard) {
        const expiry = await page.locator('input[name=expiresAt]').inputValue();
        assert.equal(expiry, new Date((time ?? now) + 7 * 86400000).toISOString().slice(0, 16));
      }
      for (const theme of ['light', 'dark'])
        for (const width of [1440, 768, 360]) {
          await page.setViewportSize({ width, height: 950 });
          await page.emulateMedia({ colorScheme: theme as 'light' | 'dark' });
          await page.evaluate((t) => {
            document.documentElement.dataset.theme = t;
          }, theme);
          samples.push({ id, width, theme, entry: await inspect(page, prefix) });
        }
      await page.close();
    }
    return samples;
  } finally {
    site.stop();
  }
}
try {
  const first = await capture(now);
  const offset = await capture(now + 60000);
  const second = await capture();
  for (const [i, { id, width, theme, entry }] of first.entries()) {
    const changes = compare(entry, offset[i]!.entry);
    const same = compare(entry, second[i]!.entry);
    console.log(
      id,
      width,
      theme,
      'offset',
      changes.map((x) => [x.path, x.field]),
      'same',
      same.map((x) => [x.path, x.field]),
    );
    const key = id + '/' + width + '/' + theme;
    if (approved)
      assert.equal(
        createHash('sha256').update(JSON.stringify(entry)).digest('hex'),
        approved[key].semantics,
        key,
      );
    if (id === dashboard) assert.deepEqual(changes, []);
    else
      assert.deepEqual(
        changes.map((x) => [x.path, x.field]),
        [['document', 'aria']],
      );
    assert.equal(same.length, 0);
    assert.deepEqual(second[i]!.entry, entry);
  }
} finally {
  await browser.close();
}
