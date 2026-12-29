// Attribute semantic drift in the domain banner. Read-only diagnostic.
// Neither the capture nor its reference is replaced by the counterfactual.
import { execFileSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { start } from '../server.ts';
import { settledInputs } from './ready.ts';
import { inspect } from './inspect.ts';
import { inputs } from './evidence.ts';
import { catalog } from '../../../viewer/catalog/index.ts';
import { timestamp } from '../../../fixtures/entities/world.ts';
const root = (process.argv[2] ?? 'test-results/ui-parity') + '/';
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const reference = JSON.parse(
  execFileSync('git', ['show', '83d5b64e0:design/ui-approved.json'], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  }),
).cells;
const candidate = read(root + 'candidate.json');
const signature = inputs();
const { regression } = await import('./readiness.ts');
const changes = regression(reference, candidate);
const keys = Object.keys(changes);
assert.ok(keys.length);
const design = await start('design/nav/dist/server/entry.mjs', undefined, '/viewer');
const browser = await chromium.launch();
const verified: string[] = [];
try {
  for (const id of new Set(keys.map((key) => key.split('/')[0]!))) {
    const screen = catalog.screens[id]!;
    assert.ok(screen.url?.endsWith('/domains'), id);
    const prefix = '/preview/' + randomUUID() + '/' + id;
    const p = await browser.newPage({
      viewport: { width: 1440, height: 950 },
      locale: 'en-US',
      timezoneId: 'UTC',
      reducedMotion: 'reduce',
      colorScheme: 'light',
      serviceWorkers: 'block',
    });
    await p.route('**/*', (r) =>
      new URL(r.request().url()).origin === design.origin ? r.continue() : r.abort(),
    );
    await p.addInitScript('window.__name = fn => fn');
    await p.clock.setFixedTime(new Date(timestamp));
    await p.goto(design.origin + prefix + screen.url);
    await settledInputs(p, screen.scenario!);
    await p.locator('astro-island[client="load"][ssr]').first().waitFor({ state: 'detached' });
    const heading = p.locator('.domain-status-banner .domain-host');
    assert.equal(await heading.count(), 1);
    const hash = async () =>
      createHash('sha256')
        .update(JSON.stringify(await inspect(p, prefix)))
        .digest('hex');
    const replace = async (tag: string) =>
      heading.evaluate((el, tag) => {
        const node = document.createElement(tag);
        for (const a of el.attributes) node.setAttribute(a.name, a.value);
        node.append(...el.childNodes);
        el.replaceWith(node);
      }, tag);
    for (const width of [1440, 768, 360])
      for (const theme of ['light', 'dark'] as const) {
        const key = id + '/' + width + '/' + theme;
        assert.deepEqual(changes[key], ['semantics'], key);
        assert.equal(candidate[key].pixels, reference[key].pixels, key);
        await p.setViewportSize({ width, height: 950 });
        await p.emulateMedia({ colorScheme: theme });
        await p.evaluate(async (theme) => {
          document.documentElement.dataset.theme = theme;
          document.body.getBoundingClientRect();
          await document.fonts.ready;
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }, theme);
        assert.equal(await heading.evaluate((el) => el.localName), 'h2');
        assert.equal(await hash(), candidate[key].semantics, 'Fresh domain heading ' + key);
        await replace('h3');
        assert.equal(await hash(), reference[key].semantics, 'Prior domain heading ' + key);
        await replace('h2');
        assert.equal(await hash(), candidate[key].semantics, 'Restore domain heading ' + key);
        verified.push(key);
      }
    await p.close();
  }
  assert.equal(verified.length, keys.length);
  assert.equal(signature, inputs());
  writeFileSync(root + 'domain-heading.json', JSON.stringify({ signature, verified }, null, 2));
  console.log(verified.length, 'cells explained exactly by the domain heading level. All pixels unchanged.');
} finally {
  await browser.close();
  design.stop();
}
