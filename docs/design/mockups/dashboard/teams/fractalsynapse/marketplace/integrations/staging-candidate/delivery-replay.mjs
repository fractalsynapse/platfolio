import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const preview = new URL('./preview.html', import.meta.url);
const browser = await chromium.launch();
try {
  for (const [width, height] of [[1440, 1000], [360, 820]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    try {
      await context.route('https://workspace.example.test/**', route =>
        route.fulfill({ body: 'Rehearsal workspace fixture', contentType: 'text/plain' }));
      const page = await context.newPage();
      for (const theme of ['light', 'dark']) {
        await page.goto(new URL('#scheduled-' + theme, preview).href);
        await page.getByRole('heading', { name: 'Staging delivery', exact: true }).waitFor();
        await page.getByRole('link', { name: 'View rollout status' }).click();
        await page.getByRole('heading', { name: 'Staging delivery verified' }).waitFor();
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
        const [destination] = await Promise.all([
          page.waitForEvent('popup'),
          page.getByRole('link', { name: 'Open rehearsal workspace' }).click(),
        ]);
        await destination.getByText('Rehearsal workspace fixture').waitFor();
        assert.equal(await destination.evaluate(() => window.opener), null);
        assert.match(page.url(), /#finished-/);
        await destination.close();
        if (process.argv.includes('--captures')) {
          await page.screenshot({ path: fileURLToPath(new URL('./finished-' + width + '-' + theme + '.png', preview)), fullPage: true });
        }
        await page.getByRole('link', { name: 'Automatic delivery blocked' }).click();
        await page.getByRole('heading', { name: 'Staging delivery paused' }).waitFor();
        await page.getByText('Runner cp3 · No readiness observation', { exact: false }).waitFor();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        if (process.argv.includes('--captures')) {
          await page.screenshot({ path: fileURLToPath(new URL('./paused-' + width + '-' + theme + '.png', preview)), fullPage: true });
        }
      }
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
