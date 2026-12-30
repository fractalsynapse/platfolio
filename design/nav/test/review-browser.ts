import { chromium, expect } from '@playwright/test';
import { start } from './server.ts';
import { strict as assert } from 'node:assert';
const server = await start(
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
    const dock = page.locator('#design-dock');
    const preview = page.frameLocator('#product');
    await expect(preview.locator('main')).toBeVisible();
    await page.locator('#review-open').click();
    await expect(dock.locator('h2')).toBeVisible();
    if (process.argv.includes('--with-evidence')) {
      await dock.getByLabel('Review status').selectOption('accepted');
      await expect(page.locator('#review-dialog')).toContainText('Fixture reviewer');
      await page.locator('#review-submit').click();
      await expect(dock.getByLabel('Review status')).toHaveValue('accepted', { timeout: 15000 });
      await expect(dock).toContainText('6 of 6 previously approved');
    }
    await dock.getByRole('button', { name: 'Add feedback' }).click();
    await page.getByRole('textbox', { name: 'Feedback', exact: true }).fill('Adjust the heading <script>');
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
    await page.evaluate(() => {
      location.hash = 'reviewed/dashboard-create-team-74a6dac9';
    });
    const create = preview.locator('[data-review-id="team.create.submit"]');
    await expect(create).toBeVisible();
    const teamName = preview.locator('[data-review-id="team.name"]');
    await teamName.fill('Private test input');
    const writes: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes('/preview/')) writes.push(r.url());
    });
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
    assert.deepEqual(errors, []);
    console.log('Isolated viewer review lifecycle passed');
  } finally {
    await browser.close();
  }
} finally {
  server.stop();
}
