import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from '@playwright/test';
import { initialControls } from '../../../fixtures/runtime/controls.ts';
import { settledInputs } from './ready.ts';

test('ballot focus scrolls to the team editor link after pending layout resources finish', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 768, height: 950 } });
    const path = '/proposals/guided-custom-domains?ballot=edit';
    const init = initialControls('', 'priorities-edit', path);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() === 'image') {
        await pending;
        return route.fulfill({ contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1200"/>' });
      }
      return route.fulfill({ contentType: 'text/html', body:
        '<!doctype html><script>window.__name=f=>f;' + init + '</script>' +
        '<main style="overflow:auto;height:600px;overflow-anchor:none"><img src="/pending" style="display:block">' +
        '<a href="/dashboard/teams/harbor-studio/projects/platfolio/priorities">Team priorities</a></main>' });
    });
    await page.goto('http://127.0.0.1' + path, { waitUntil: 'domcontentloaded' });
    release();
    await page.waitForLoadState('load');
    await settledInputs(page, 'priorities-edit');
    assert.ok(await page.locator('a').evaluate((input) => {
      const rect = input.getBoundingClientRect();
      return input === document.activeElement && rect.bottom <= input.parentElement!.getBoundingClientRect().bottom;
    }), 'Approved entry must expose the focused team editor link after layout');
  } finally {
    await browser.close();
  }
});
