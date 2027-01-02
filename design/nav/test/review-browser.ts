import {existsSync} from 'node:fs';
import { chromium, expect } from '@playwright/test';
import { start } from './server.ts';
import { strict as assert } from 'node:assert';
async function development() {
  process.argv.push('--isolated-review-test');
  const { dev } = await import('astro');
  const instance = await dev({
    root: process.cwd(),
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
  });
  return { origin: 'http://127.0.0.1:' + instance.address.port, stop: () => instance.stop() };
}
const server = process.argv.includes('--dev')
  ? await development()
  : await start(
      'design/nav/dist/server/entry.mjs',
      undefined,
      '/viewer',
      'spoke',
      false,
      false,
      undefined,
      true,
    );
try {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const initial = page.waitForResponse((r) => r.url().endsWith('/viewer-reviews'), { timeout: 12000 });
    await page.goto(server.origin + '/viewer');
    const snapshot = await (await initial).json();
    assert.equal(snapshot.isolated, true, 'Refuse to write to the actual review store');
    assert.equal((await page.request.get(server.origin + '/viewer-reviews')).status(), 403);
    assert.equal(
      (
        await page.request.post(server.origin + '/viewer-reviews', {
          headers: {
            'sec-fetch-site': 'same-origin',
            'x-viewer': 'review',
            referer: server.origin + '/viewer',
            origin: 'https://invalid.example',
          },
          data: {},
        })
      ).status(),
      403,
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const dock = page.locator('#design-dock');
    const preview = page.frameLocator('#product');
    await expect(preview.locator('main')).toBeVisible();
    await page.locator('#review-open').click();
    await expect(dock.locator('h2')).toBeVisible();
    await dock.getByRole('button',{name:'Changes',exact:true}).press('Enter');
    await expect(dock.getByLabel('Filter changes')).toBeVisible();
    await dock.getByLabel('Filter changes').fill('copyright');
    await expect(dock.locator('.change-review .review-entry')).toHaveCount(1);
    const inspectChanges=process.argv.includes('--changes')||existsSync('test-results/288/evidence/review/index.json');
    if(inspectChanges){
      await dock.locator('.change-review .review-entry').click();
      for(const [mode,count] of [['Compare',2],['Diff',1],['Before',1],['After',1]] as const){
        await dock.getByRole('button',{name:mode,exact:true}).press('Enter');
        await expect(dock.locator('figure img')).toHaveCount(count);
        assert(await dock.locator('figure img').evaluateAll(async images=>{
          await Promise.all(images.map(img=>(img as HTMLImageElement).decode()));
          return images.every(img=>(img as HTMLImageElement).naturalWidth>0);
        }));
      }
      await dock.getByRole('button',{name:'Inspect component'}).click();
      await expect(dock.locator('.change-images.zoom')).toBeVisible();
      await dock.getByLabel('Leave this variant pending').check();
      await dock.getByRole('button',{name:'Accept shared change'}).click();
      const approval=page.getByRole('dialog',{name:'Confirm shared change'});
      await approval.getByLabel('Approval scope').selectOption('one');
      await expect(approval).toContainText('0 variants · 0 combinations');
      await expect(approval.getByRole('button',{name:'Confirm approval'})).toBeDisabled();
      await approval.getByRole('button',{name:'Cancel'}).click();
      const original=page.url();
      await page.setViewportSize({width:390,height:820});
      await dock.getByRole('button',{name:'Next representative'}).press('Enter');
      await expect(dock.locator('.change-review')).toContainText('2 / ');
      await dock.getByRole('button',{name:'Previous representative'}).press('Enter');
      await expect(dock.locator('.change-review')).toContainText('1 / ');
      assert.equal(original,page.url());
      await page.setViewportSize({width:1280,height:800});
    }
    await dock.getByRole('button',{name:'Screen',exact:true}).click();
    if (process.argv.includes('--with-evidence')) {
      await dock.getByLabel('Review status').selectOption('accepted');
      await expect(page.locator('#review-dialog')).toContainText('Fixture reviewer');
      await page.getByLabel('Apply to').selectOption('current theme');
      await page.locator('#review-submit').click();
      await expect(dock.getByLabel('Review status')).toHaveValue('in-review', { timeout: 15000 });
      await expect(dock).toContainText('3 of 6 previously approved');
      await dock.getByLabel('Review status').selectOption('accepted');
      await expect(page.getByLabel('Apply to')).toHaveValue('all six combinations');
      await page.locator('#review-submit').click();
      await expect(dock.getByLabel('Review status')).toHaveValue('accepted', { timeout: 15000 });
      await expect(dock).toContainText('6 of 6 previously approved');
    }
    await dock.getByRole('button', { name: 'Add feedback' }).click();
    await page.getByRole('textbox', { name: 'Feedback', exact: true }).fill('Adjust the heading <script>');
    if (!process.argv.includes('--with-evidence')) {
      const peer = await browser.newPage();
      await peer.goto(server.origin + '/viewer');
      await peer.locator('#review-open').click();
      await peer.getByLabel('Review status').selectOption('in-review');
      await expect(peer.getByLabel('Review status')).toHaveValue('in-review');
      await peer.close();
      await page.locator('#review-submit').click();
      await expect(page.locator('#review-error')).toContainText('Stale review');
      await expect(dock.locator('article')).toHaveCount(0);
      await expect(dock.getByLabel('Review status')).toHaveValue('in-review');
      await page.keyboard.press('Escape');
      await dock.getByRole('button', { name: 'Add feedback' }).click();
      await expect(page.getByRole('textbox', { name: 'Feedback', exact: true })).toHaveValue(
        'Adjust the heading <script>',
      );
    }
    await page.locator('#review-submit').click();
    await expect(dock.locator('article')).toContainText('Adjust the heading <script>');
    await page.reload();
    await expect(dock.locator('article')).toHaveCount(1);
    await expect(dock.getByLabel('Review status')).toHaveValue('changes-requested');
    await dock.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('textbox', { name: 'Feedback', exact: true }).fill('Adjust spacing');
    await page.locator('#review-submit').click();
    await expect(dock.locator('article p')).toHaveText('Adjust spacing');
    await dock.getByRole('button', { name: 'Resolve', exact: true }).click();
    await page.getByLabel('Implementation summary').fill('Updated');
    await page.getByLabel('Changed files', { exact: false }).fill('example.ts');
    await page.getByLabel('Verification and result').fill('Fixture checks passed');
    await page.locator('#review-submit').click();
    await expect(dock.getByLabel('Review status')).toHaveValue('ready-for-review');
    await expect(dock.locator('article')).toHaveCount(0);
    const link = preview.locator('main a[href]').first();
    const before = await page
      .locator('#product')
      .evaluate((e) => (e as HTMLIFrameElement).contentWindow!.location.href);
    await link.click({ modifiers: ['Control'] });
    await expect(page.locator('#review-dialog')).toBeVisible();
    await expect(page.locator('#design-outline')).toBeVisible();
    await page.getByRole('textbox', { name: 'Feedback', exact: true }).fill('Linked target');
    await page.keyboard.press('Control+Enter');
    await expect(dock.locator('article')).toContainText('Linked target');
    await dock.getByRole('button', { name: 'Locate', exact: true }).click();
    await expect(page.locator('#design-outline')).toBeVisible();
    assert.equal(
      await page.locator('#product').evaluate((e) => (e as HTMLIFrameElement).contentWindow!.location.href),
      before,
    );
    const pin = page.locator('.review-pin');
    await expect(pin).toBeVisible();
    await pin.click();
    await expect(dock.locator('article')).toBeFocused();
    await page.locator('#dock-close').click();
    await expect(pin).toHaveCount(0);
    await page.locator('#review-open').click();
    // A cancelled retarget must never repurpose the following comment.
    await dock.getByRole('button', { name: 'Reassociate' }).click();
    await page.keyboard.press('Escape');
    await link.click({ modifiers: ['Control'] });
    await expect(page.locator('#review-title')).toHaveText('Feedback');
    await page.getByRole('textbox', { name: 'Feedback', exact: true }).fill('Second target');
    await page.locator('#review-submit').click();
    await expect(dock.locator('article')).toHaveCount(2);
    const ids = await dock.locator('article').evaluateAll((rows) => rows.map((el) => el.id));
    const secondId = await dock.locator('article').filter({ hasText: 'Second target' }).getAttribute('id');
    const visited = new Set<string>();
    for (let step = 0; step < 2; step++) {
      await dock.getByRole('button', { name: 'Workflow', exact: true }).click();
      await dock.getByLabel('Review queue').selectOption('unresolved');
      await dock.getByRole('button', { name: 'Next in queue' }).click();
      await expect(dock.locator('article:focus')).toHaveCount(1);
      visited.add((await dock.locator('article:focus').getAttribute('id'))!);
    }
    assert.deepEqual(visited, new Set(ids));
    // Archive one item, follow its bookmark and edit it back into the active queue.
    const second = dock.locator('#' + secondId);
    await second.getByRole('button', { name: 'Withdraw' }).click();
    await page.locator('#review-submit').click();
    await expect(dock.locator('article')).toHaveCount(1);
    await dock.getByRole('button', { name: /Archive/ }).click();
    const permalink = await second.getByRole('link', { name: 'Permalink' }).getAttribute('href');
    await second.getByRole('link', { name: 'Permalink' }).click();
    await expect(second).toBeFocused();
    await page.goto('about:blank');
    await page.goto(new URL(permalink!, server.origin + '/viewer').href);
    await expect(second).toBeFocused();
    await second.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.locator('#design-outline')).toBeVisible();
    await page.getByRole('textbox', { name: 'Feedback', exact: true }).fill('Reopened via edit');
    await page.locator('#review-submit').click();
    await expect(second).toContainText('Reopened via edit');
    await expect(dock.locator('article')).toHaveCount(2);
    await page.evaluate(() => {
      location.hash = 'reviewed/dashboard-create-team-74a6dac9';
    });
    const create = preview.locator('[data-review-id="team.create.submit"]');
    await expect(create).toBeVisible();
    const teamName = preview.locator('[data-review-id="team.name"]');
    await teamName.fill('Private test input');
    // The upper panel wins hit testing even over an inaccessible background frame.
    await teamName.evaluate((input) => {
      const host = input.ownerDocument.createElement('section');
      host.id = 'stack-test';
      host.setAttribute('role', 'region');
      host.tabIndex = -1;
      host.style.cssText =
        'position:fixed;inset:20px auto auto 20px;width:260px;height:160px;z-index:9999;isolation:isolate';
      host.innerHTML =
        '<article data-review-id="inner-panel" style="position:absolute;z-index:5;left:30px;top:40px;width:130px;height:65px;background:white">Details</article>' +
        '<iframe sandbox="" title="Background" srcdoc="<p>Behind</p>" style="position:absolute;inset:0;z-index:1;width:100%;height:100%"></iframe>';
      input.ownerDocument.body.append(host);
    });
    const panel = preview.locator('[data-review-id="inner-panel"]');
    const outline = page.locator('#design-outline');
    await dock.getByRole('button', { name: 'Select element' }).click();
    await panel.hover();
    await expect(outline).toHaveAttribute('data-label', 'article · inner-panel');
    const measured = await panel.boundingBox();
    assert.ok(measured);
    const highlighted = await outline.boundingBox();
    assert.ok(highlighted);
    for (const k of ['x', 'y', 'width', 'height'] as const)
      assert.ok(Math.abs(highlighted[k] - measured[k]) < 1, 'Highlight ' + k);
    await panel.click();
    const choice = page.getByLabel('Selected element');
    await expect(choice.locator('option:checked')).toContainText('inner-panel');
    await choice.selectOption('1');
    await expect(outline).toHaveAttribute('data-label', /^region · /);
    await choice.selectOption('0');
    await expect(outline).toHaveAttribute('data-label', 'article · inner-panel');
    await page.keyboard.press('Escape');
    await preview.locator('#stack-test iframe').evaluate((el) => el.remove());
    await page.keyboard.down('Control');
    await panel.hover({ position: { x: 10, y: 10 } });
    await expect(outline).toHaveAttribute('data-label', 'article · inner-panel');
    await panel.click();
    await page.keyboard.up('Control');
    await expect(choice.locator('option:checked')).toContainText('inner-panel');
    await page.keyboard.press('Escape');
    await preview.locator('#stack-test').evaluate((el) => el.remove());
    // Same-origin nested documents, checkboxes and icons.
    await teamName.evaluate((el) => {
      const section = document.createElement('section');
      const frame = document.createElement('iframe');
      frame.id = 'nested-test';
      frame.srcdoc =
        '<form><button onclick="this.textContent=123"><span>Delete</span></button><input type="checkbox" aria-label="Check"><label for="reason">Reason</label><input disabled id="reason" value="hidden-value"></form>';
      section.append(frame);
      el.closest('main')!.prepend(section);
    });
    const nested = preview.frameLocator('#nested-test');
    const checkbox = nested.getByRole('checkbox');
    await checkbox.click({ modifiers: ['Control'] });
    await expect(checkbox).not.toBeChecked();
    await expect(page.locator('#review-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await nested.locator('button span').click({ modifiers: ['Control'] });
    await expect(page.getByLabel('Selected element').locator('option:checked')).toContainText('button');
    await page.keyboard.press('Escape');
    await expect(nested.locator('button')).toHaveText('Delete');
    await nested.locator('#reason').click({ force: true, modifiers: ['Control'] });
    await expect(page.locator('#review-dialog')).toContainText('Reason');
    await expect(page.locator('#review-dialog')).not.toContainText('hidden-value');
    await page.keyboard.press('Escape');
    await preview.locator('#nested-test').evaluate((el) => el.parentElement!.remove());

    const writes: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes('/preview/')) writes.push(r.url());
    });
    // Selection and display changes must never reset the product form.
    await page.locator('#review-toggle').click();
    for (const [viewport, width] of [
      ['desktop', 1440],
      ['tablet', 768],
      ['compact', 360],
    ] as const) {
      await page.locator('#viewport').selectOption(viewport);
      for (const name of ['light', 'dark']) {
        await page.locator('#theme').selectOption(name);
        await expect(preview.locator('html')).toHaveAttribute('data-theme', name);
        assert.equal(
          await preview.locator('body').evaluate((el) => el.ownerDocument.defaultView!.innerWidth),
          width,
        );
        await expect(teamName).toHaveValue('Private test input');
      }
    }
    await page.locator('#review-toggle').click();
    for (const width of [960, 768, 420, 320, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(dock).toBeVisible();
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        'Viewer overflow ' + width,
      );
      assert.equal(await teamName.evaluate((el) => el.ownerDocument.defaultView!.innerWidth), 360);
    }
    await dock.getByRole('button', { name: 'Select element' }).click();
    await create.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#review-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#review-dialog')).toBeHidden();
    await page.locator('#review-toggle').click();
    await page.locator('#viewport').selectOption('auto');
    await page.locator('#review-toggle').click();
    await create.click({ modifiers: ['Control'] });
    await expect(page.locator('#review-dialog')).toBeVisible();
    await page.getByRole('textbox', { name: 'Feedback', exact: true }).fill('Keep team context');
    await page.locator('#review-submit').click();
    await expect(dock.locator('article')).toContainText('Keep team context');
    await expect(teamName).toHaveValue('Private test input');
    await create.evaluate((el) => {
      el.textContent = 'A renamed action';
      el.parentElement!.prepend(el);
    });
    await dock.getByRole('button', { name: 'Locate', exact: true }).click();
    await expect(page.locator('#review-message')).toContainText('changed');
    await create.evaluate((el) => el.after(el.cloneNode(true)));
    await dock.getByRole('button', { name: 'Locate', exact: true }).click();
    await expect(page.locator('#review-message')).toContainText('Ambiguous');
    await create.evaluateAll((els) => els.forEach((el) => el.remove()));
    await dock.getByRole('button', { name: 'Locate', exact: true }).click();
    await expect(page.locator('#review-message')).toContainText('unavailable');
    assert.deepEqual(writes, []);
    await dock.getByRole('button', { name: 'All', exact: true }).click();
    const { catalog } = await import('../../viewer/catalog/index.ts');
    const { contexts } = await import('../../viewer/review.ts');
    assert.equal(await dock.locator('.review-entry').count(), contexts(catalog).length);
    await dock.getByRole('button', { name: 'Workflow', exact: true }).click();
    await dock.getByRole('button', { name: 'Next in queue' }).click();
    await expect(dock.getByLabel('Review status')).toHaveValue('unreviewed');
    for (const id of [
      'docs-756dcfcd',
      'keycloak-sign-in',
      'embed-support-platfolio-feedback-4ef6cd44',
      'dashboard-administration-apps-block-removal-6382a258',
    ]) {
      await page.evaluate((id) => {
        location.hash = 'reviewed/' + id;
      }, id);
      await expect(page.locator('#product')).toHaveAttribute('src', new RegExp('/' + id + '/'));
      await expect(dock.locator('h2')).toHaveText(catalog.screens[id]!.title);
      await dock.getByRole('button', { name: 'Add feedback' }).click();
      await expect(page.getByRole('textbox', { name: 'Feedback', exact: true })).toBeFocused();
      await page.keyboard.press('Escape');
    }
    // A number identifies a workflow membership, even when its URL is shared.
    await page.goto(server.origin + '/viewer#workspace-home');
    await expect(dock.locator('h2')).toHaveText('Returning to the hub');
    const position = page.locator('#review-number');
    const start = await position.inputValue();
    const ordered = contexts(catalog);
    assert.deepEqual(ordered[Number(start)-1], {workflow:'1.4',screen:'dashboard-ee4d911e'});
    const gap = await page.locator('#review').evaluate(header =>
      header.getBoundingClientRect().bottom - Math.max(...['#review-open','#review-toggle'].map(
        id => header.querySelector(id)!.getBoundingClientRect().bottom)));
    assert.ok(gap >= 8, 'Leave padding below collapsed controls');
    const handle = page.getByRole('separator',{name:'Resize design review'});
    for (const width of [1360,760]) {
      await page.setViewportSize({width,height:800});
      const side = width > 900;
      await expect(handle).toHaveAttribute('aria-orientation',side?'vertical':'horizontal');
      const box = (await handle.boundingBox())!;
      const x = box.x + box.width/2, y = box.y + box.height/2;
      const dimension = side?'width':'height';
      const before = (await dock.boundingBox())![dimension];
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x-(side?60:0),y-(side?0:60),{steps:6});
      await page.mouse.up();
      assert.ok((await dock.boundingBox())![dimension] > before+40);
      await handle.press(side?'ArrowRight':'ArrowDown');
      await expect(handle).toBeFocused();
    }
    await page.setViewportSize({width:1560,height:900});
    await page.locator('#next-screen').click();
    await expect(position).toHaveValue(String(Number(start)+1));
    await position.fill(start);
    await position.press('Enter');
    await expect(dock.locator('h2')).toHaveText('Returning to the hub');
    await dock.getByRole('button',{name:'Workflow',exact:true}).click();
    await dock.getByRole('button',{name:'Back to screen feedback'}).click();
    await preview.getByRole('link',{name:'Notifications',exact:true}).click();
    const back = dock.locator('#review-return');
    await expect(back).toContainText('Back to #'+start);
    await page.locator('#review-toggle').click();
    await page.locator('#theme').selectOption('dark');
    await back.click();
    await expect(position).toHaveValue(start);
    await expect(dock.getByRole('button',{name:'Add feedback'})).toBeVisible();
    await expect(preview.locator('html')).toHaveAttribute('data-theme','dark');
    await page.goto(server.origin + '/viewer#reviewed-workflow/41-find-the-app-or-issue-that-needs-attention/dashboard-ee4d911e');
    await expect(back).toBeVisible();
    await back.click();
    await expect(position).toHaveValue(start);
    await expect(dock.locator('h2')).toHaveText('Returning to the hub');
    if (process.argv.includes('--with-evidence')) {
      for (const scope of ['region','component']) {
        await preview.locator('[data-review-id="public.footer"]').click({modifiers:['Control']});
        const dialog = page.locator('#review-dialog');
        await dialog.locator('summary').click();
        await dialog.getByLabel('Scope').selectOption(scope);
        await expect(dialog).toContainText(scope==='region'?'footer · Applies to':'Public.footer · Applies to');
        await dialog.getByRole('textbox',{name:'Feedback',exact:true}).fill('Check footer '+scope);
        await page.locator('#review-submit').click();
        await expect(dock).toContainText('Check footer '+scope);
      }
    }
    if(inspectChanges){
      await dock.getByRole('button',{name:'Changes',exact:true}).click();
      await dock.getByLabel('Filter changes').fill('copyright');
      await dock.locator('.change-review .review-entry').click();
      await dock.getByRole('button',{name:'Request changes'}).click();
      await expect(page.locator('#review-dialog textarea').first()).toHaveValue(/^Footer copyright · /);
      await page.locator('#review-cancel').click();
    }
    const capture = await browser.newPage();
    await capture.goto(server.origin + '/viewer?capture=1#public-home');
    await expect(capture.locator('#design-outline')).toHaveCount(0);
    await expect(capture.locator('#design-dock')).toBeHidden();
    await capture.close();
    assert.deepEqual(errors, []);
    console.log('Isolated viewer review lifecycle passed');
  } finally {
    await browser.close();
  }
} finally {
  await server.stop();
}
