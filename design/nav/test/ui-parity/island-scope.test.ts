import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from '@playwright/test';
import { inspect } from './inspect.ts';
import { islandScopes } from './island-scope.ts';

test('Astro checkout paths change generated keys but retain distinct template identities', async () => {
  const local = await islandScopes();
  const moved = await islandScopes(new URL('file:///another-checkout/packages/ui/src/'));
  assert.notDeepEqual(Object.keys(local), Object.keys(moved));
  assert.deepEqual(Object.values(local), Object.values(moved));
  assert.equal(new Set(Object.values(local)).size, 6);
});

test('island fingerprints distinguish template and input changes and reject unknown scopes', async () => {
  const [first, second] = Object.keys(await islandScopes());
  assert.ok(first && second);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addInitScript('window.__name = fn => fn');
    await page.route('http://127.0.0.1/', route => route.fulfill({
      contentType: 'text/html', body: '<astro-island>Control</astro-island>',
    }));
    await page.goto('http://127.0.0.1/');
    async function fingerprint(props: Record<string, unknown>) {
      await page.locator('astro-island').evaluate((el, json) => el.setAttribute('props', json), JSON.stringify(props));
      const result = await inspect(page, '');
      const island = Object.values(result.nodes).find(n => n.structure.startsWith('astro-island'));
      assert.ok(island && island.controls.includes('input-schema='));
      return island.controls;
    }
    const original = await fingerprint({ [first]: true, field: 'name' });
    assert.notEqual(original, await fingerprint({ [second]: true, field: 'name' }));
    assert.notEqual(original, await fingerprint({ [first]: true, field: 1 }));
    assert.notEqual(original, await fingerprint({ [first]: true }));
    assert.notEqual(original, await fingerprint({ field: 'name' }));
    await assert.rejects(fingerprint({ [first]: true, [second]: true }), /Ambiguous Astro scope/);
    await assert.rejects(fingerprint({ 'data-astro-cid-unknown': true }), /Unregistered Astro/);
  } finally {
    await browser.close();
  }
});
