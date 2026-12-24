import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('../../../../../../../../../', import.meta.url));
const directory = dirname(fileURLToPath(import.meta.url));
const types = new Map([
  ['html', 'text/html'], ['js', 'text/javascript'], ['css', 'text/css'],
  ['png', 'image/png'], ['webp', 'image/webp'], ['ico', 'image/x-icon'], ['woff2', 'font/woff2'],
]);
const browser = await chromium.launch();
const server = createServer(async (req, res) => {
  const file = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  try {
    const type = types.get(file.split('.').at(-1));
    if (relative(root, file).startsWith('..') || !type) throw new Error('Invalid mockup asset');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': type }).end(data);
  } catch {
    if (!res.headersSent) res.writeHead(404);
    res.end();
  }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const mockup = 'http://127.0.0.1:' + server.address().port + '/' + relative(root, directory) + '/preview.html';
const artifacts = process.env.MOCKUP_CAPTURES;

try {
  for (const [size, viewport] of [['desktop', { width: 1440, height: 900 }], ['compact', { width: 360, height: 800 }]]) {
    for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport, colorScheme });
      try {
        const hub = await context.newPage();
        await hub.goto(mockup + '#server/ready');
        await hub.getByRole('heading', { name: 'Workspace access' }).waitFor();
        await capture(hub, 'ready', size, colorScheme);
        const [owner] = await Promise.all([
          context.waitForEvent('page'),
          hub.getByRole('link', { name: 'Show temporary password', exact: true }).click(),
        ]);
        await owner.getByRole('heading', { name: 'Private workspace first sign-in' }).waitFor();
        assert.match(hub.url(), /#server\/ready/);
        assert.equal(await owner.evaluate(() => window.opener), null);
        await capture(owner, 'disclosure', size, colorScheme);
        await owner.getByRole('link', { name: 'Sign in to private Platfolio' }).click();
        await owner.getByRole('link', { name: 'Preview required password change' }).click();
        const reviewed = owner.getByRole('img', { name: 'Reviewed Keycloak Choose a new password screen' });
        await reviewed.waitFor();
        await reviewed.evaluate(img => img.decode());
        const image = await reviewed.evaluate(img => img.currentSrc);
        await owner.getByRole('link', { name: 'Preview verified outcome' }).click();
        await owner.getByText('The owner replaced the temporary password.').waitFor();
        await capture(owner, 'complete', size, colorScheme);
        await owner.close();

        await hub.getByLabel('Screen').selectOption('blocked');
        await hub.getByText('First sign-in is waiting for verification', { exact: false }).waitFor();
        assert.equal(await hub.getByRole('link', { name: 'Show temporary password', exact: true }).count(), 0);
        await capture(hub, 'blocked', size, colorScheme);
        const [admin] = await Promise.all([
          context.waitForEvent('page'),
          hub.getByRole('link', { name: 'Show temporary admin password' }).click(),
        ]);
        await admin.getByText('admin', { exact: true }).waitFor();
        await admin.getByRole('link', { name: 'Open Identity console' }).click();
        await admin.getByRole('link', { name: 'Preview required password change' }).click();
        await admin.getByRole('link', { name: 'Preview verified outcome' }).click();
        await admin.getByRole('link', { name: 'Open Identity console', exact: false }).waitFor();
        await admin.getByRole('link', { name: 'Show temporary password', exact: true }).waitFor();
        await admin.close();

        await hub.getByLabel('Hosting').selectOption('railway');
        const [railway] = await Promise.all([
          context.waitForEvent('page'),
          hub.getByRole('link', { name: 'Show temporary password', exact: true }).click(),
        ]);
        await railway.getByRole('heading', { name: 'Private workspace first sign-in' }).waitFor();
        assert.match(hub.url(), /#railway\/ready/);
        assert.equal(await railway.evaluate(() => window.opener), null);
        await railway.getByRole('link', { name: 'Sign in to private Platfolio' }).click();
        await railway.getByRole('link', { name: 'Preview required password change' }).click();
        const sameReview = railway.getByRole('img', { name: 'Reviewed Keycloak Choose a new password screen' });
        await sameReview.evaluate(img => img.decode());
        assert.equal(await sameReview.evaluate(img => img.currentSrc), image);
        await hub.getByLabel('Screen').selectOption('review-update');
        await hub.getByRole('link', { name: 'Approve and update' }).click();
        await hub.getByRole('heading', { name: 'Workspace update verified' }).waitFor();
        await capture(hub, 'update-verified', size, colorScheme);
        await hub.getByLabel('Screen').selectOption('session-expired');
        const sessionScreen = hub.getByRole('img', { name: 'Reviewed Keycloak hub sign-in screen' });
        await sessionScreen.evaluate(img => img.decode());
        await hub.getByRole('link', { name: 'Preview return to the workspace review' }).click();
        await hub.getByRole('heading', { name: 'Review workspace update' }).waitFor();
        await capture(hub, 'review-update', size, colorScheme);
        console.log(size, colorScheme, 'owner and administrator, blocker, new tab, approval and expiry continuations');
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}

async function capture(page, state, size, theme) {
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (artifacts) await page.screenshot({ path: resolve(artifacts, [state, size, theme].join('-') + '.png'), fullPage: true });
}
