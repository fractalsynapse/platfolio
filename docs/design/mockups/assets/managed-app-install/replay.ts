import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { screens, workflow } from './states.ts';

const entry = new URL('../../viewer.html', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('../../regions/states.json', import.meta.url), 'utf8'));
const proof = resolve('test-results/mockup-viewer/managed-app-install');
await mkdir(proof, { recursive: true });
const variants = ['desktop-light', 'desktop-dark', 'compact-light', 'compact-dark'] as const;
const browser = await chromium.launch();
const suffix = (name: string) => 'managed-app-' + name;

try {
  for (const variant of variants) {
    const [size, theme] = variant.split('-');
    const width = size === 'compact' ? 360 : 1440;
    const page = await browser.newPage({ viewport: { width, height: 884 } });
    page.setDefaultTimeout(8000);
    const errors: string[] = [];
    const failingRequests: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('requestfailed', request => failingRequests.push(request.url()));
    const address = new URL(entry);
    address.search = new URLSearchParams({ theme: theme!, variant, native: '1' }).toString();
    const mockup = (id: string) => page.locator(`#product[data-state="reviewed/${id}"][data-capture-variant="${variant}"]`);
    const canvas = (id: string) => mockup(id).locator('canvas');
    const links = (id: string) => mockup(id).getByRole('navigation', { name: 'Mockup actions' }).getByRole('link');
    const open = async (state: string) => {
      const id = suffix(state);
      await page.evaluate(name => { location.hash = 'reviewed/' + name; }, id);
      await expect(canvas(id)).toBeVisible();
    };
    const click = async (label: string, expected: string) => {
      await page.locator('#product').getByRole('link', { name: label, exact: true }).click();
      await expect(canvas(suffix(expected))).toBeVisible();
    };
    const openResize = async () => {
      await open('resize-service');
      await click('Review memory change', 'resize-review');
      await click('Approve memory change', 'resize-verified');
      await click('Back to configuration', 'resize-service');
    };
    const control = (role: 'textbox' | 'combobox', name: string) =>
      page.locator('#product').getByRole(role, { name, exact: true });
    const readback = (name: string) => page.locator('#product').getByRole('status', { name, exact: true });
    const toolbar = page.getByRole('navigation', { name: 'Review controls', exact: true });
    const collapse = page.getByRole('button', { name: 'Collapse', exact: true });
    const expand = page.getByRole('button', { name: 'Expand', exact: true });
    const steps = page.getByRole('navigation', { name: 'Workflow navigation', exact: true });
    const previous = steps.getByRole('button', { name: 'Previous', exact: true });
    const next = steps.getByRole('button', { name: 'Next', exact: true });
    const directStates = new Set(['storage-missing', 'storage-choice', 'hosting-blocked', 'identity-blocked', 'rotation-retry']);
    address.hash = 'reviewed/' + suffix('resize-service');
    await page.goto(address.href);
    await openResize();
    address.hash = 'reviewed-workflow/' + workflow;
    await page.goto(address.href);
    await expect(canvas(suffix('catalog'))).toBeVisible();
    await expect(toolbar).toBeHidden();
    await expect(previous).toBeDisabled();
    const [previousBounds, nextBounds, expandBounds] = await Promise.all([
      previous.boundingBox(), next.boundingBox(), expand.boundingBox()
    ]);
    assert.ok(previousBounds && nextBounds && expandBounds, 'The arrows and Expand should be visible');
    assert.equal(previousBounds.y, expandBounds.y, 'Previous should align with Expand');
    assert.equal(nextBounds.y, expandBounds.y, 'Next should align with Expand');
    assert.ok(previousBounds.x + previousBounds.width <= nextBounds.x &&
      nextBounds.x + nextBounds.width <= expandBounds.x, 'The arrows should sit beside Expand');
    await next.click();
    await expect(canvas(suffix('treeseed-listing'))).toBeVisible();
    await expect(toolbar).toBeHidden();
    await expect(page).toHaveURL(new RegExp('/' + suffix('treeseed-listing') + '$'));
    await previous.click();
    await expect(canvas(suffix('catalog'))).toBeVisible();
    await expect(previous).toBeDisabled();
    await expand.click();
    await expect(steps).toBeHidden();
    await expect(toolbar.getByRole('combobox', { name: 'Region', exact: true })).toHaveCount(0);
    const numbered = await page.getByRole('combobox', { name: 'Workflow', exact: true })
      .locator('option').allTextContents();
    const row34 = numbered.findIndex(name => name.startsWith('3.4 '));
    const row35 = numbered.findIndex(name => name.startsWith('3.5 '));
    const row41 = numbered.findIndex(name => name.startsWith('4.1 '));
    assert.ok(row34 >= 0 && row34 < row35 && row35 < row41, 'Workflow 3.5 must appear between 3.4 and 4.1');
    const picker = page.getByRole('combobox', { name: 'Screen', exact: true });
    const filter = page.getByRole('searchbox', { name: 'Filter screens', exact: true });
    const groups = picker.locator('optgroup');
    assert.deepEqual(await groups.evaluateAll(elements => elements.map(group => group.getAttribute('label'))),
      ['Platforms catalog', 'TreeSeed installation', 'TreeDX installation', 'Starter template installation', 'Setup and recovery', 'App access', 'Shared Identity capacity', 'Storage and credentials']);
    assert.deepEqual(await picker.locator('optgroup[label="TreeSeed installation"] option').allTextContents(),
      ['App and target', 'Workspace services', 'Review deployment',
        'Deployment in progress', 'Deployment complete']);
    await filter.fill('configure deployment workspace services');
    await expect(groups).toHaveCount(1);
    await expect(groups.locator('option')).toHaveText('Workspace services');
    await expect(picker).toHaveValue('');
    await picker.selectOption({ label: 'Workspace services' });
    await expect(canvas(suffix('configure-services'))).toBeVisible();
    await expect(toolbar).toBeHidden();
    await expect(page.locator('#reference-state')).toContainText('Workspace services');
    await expand.click();
    await expect(filter).toHaveValue('configure deployment workspace services');
    await expect(picker).toHaveValue('reviewed-workflow/' + workflow + '/' + suffix('configure-services'));
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await expect(collapse).toHaveAttribute('aria-controls', 'review-controls');
    const expandedHeader = await page.locator('#review').boundingBox();
    await collapse.focus();
    await page.keyboard.press('Enter');
    await expect(expand).toBeFocused();
    await expect(expand).toHaveAttribute('aria-expanded', 'false');
    await expect(toolbar).toBeHidden();
    await expect(page.getByText('Platfolio mockup viewer', { exact: true })).toBeVisible();
    await expect(page.locator('#reference-details')).toContainText('/dashboard/teams/{teamSlug}/apps/new');
    await expect(page.locator('#reference-details')).toContainText('Draft');
    await expect(page.locator('#reference-details')).toBeVisible();
    await expect(page.locator('#reference-state')).toContainText('Workspace services');
    await expect(page.locator('#reference-state')).toBeVisible();
    const reviewHeader = page.locator('#review');
    const collapsedHeader = await reviewHeader.boundingBox();
    assert.ok(collapsedHeader && expandedHeader && collapsedHeader.height < expandedHeader.height,
      'Collapsing the controls should make room for the screen');
    await next.click();
    await expect(canvas(suffix('review'))).toBeVisible();
    await expect(toolbar).toBeHidden();
    const scrollHeader = await reviewHeader.boundingBox();
    assert.ok(scrollHeader, 'The collapsed toolbar should be present');
    await page.evaluate(() => window.scrollTo(0, 240));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(80);
    assert.equal((await reviewHeader.boundingBox())?.y, 0, 'The collapsed header should remain pinned while scrolling');
    for (const button of [previous, next, expand]) {
      const box = await button.boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= scrollHeader.height,
        'Every collapsed toolbar action should stay visible while scrolling');
    }
    const scrollBeforeExpand = await page.evaluate(() => window.scrollY);
    await expand.click();
    await expect(toolbar).toBeInViewport();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await collapse.click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollBeforeExpand);
    await expect(canvas(suffix('review'))).toBeVisible();
    await previous.click();
    await expect(canvas(suffix('configure-services'))).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expand.click();
    await expect(filter).toHaveValue('configure deployment workspace services');
    await click('Review deployment', 'review');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page.locator('#reference-details')).toContainText('/dashboard/changes/{planId}');
    await expect(page.locator('#reference-state')).toContainText('Review deployment');
    await expect(toolbar).toBeHidden();
    await click('Edit workspace services', 'configure-services');
    await expand.click();
    await expect(toolbar).toBeVisible();
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#reference-state')).toBeHidden();
    await expect(filter).toHaveValue('configure deployment workspace services');
    await expect(picker).toHaveValue('reviewed-workflow/' + workflow + '/' + suffix('configure-services'));
    await filter.fill('no-such-screen');
    await expect(picker).toBeDisabled();
    await expect(picker.locator('option')).toHaveText('No matching screens');
    await expect(canvas(suffix('configure-services'))).toBeVisible();
    const workflowPicker = page.getByRole('combobox', { name: 'Workflow', exact: true });
    const feedback = 'reviewed-workflow/94-reserve-feedback-credits-and-vote-on-proposals';
    const servicesLink = page.url();
    const servicesFrame = await canvas(suffix('configure-services')).elementHandle();
    await workflowPicker.selectOption(feedback);
    await expect(filter).toHaveValue('');
    await expect(toolbar).toBeVisible();
    await expect(picker).toHaveValue('');
    await expect(picker.locator('option:checked')).toHaveText('Choose a screen');
    await expect(canvas(suffix('configure-services'))).toBeVisible();
    assert.equal(page.url(), servicesLink, 'Changing workflow should leave the screen URL intact');
    assert.ok(await servicesFrame?.evaluate(node => node.isConnected), 'Changing workflow should keep the rendered frame');
    assert.ok(await groups.count() > 1, 'Other workflows should group screens by page');
    await filter.fill('proposal');
    assert.ok(await groups.locator('option').count() > 0, 'The other workflow can be filtered');
    assert.equal(await workflowPicker.inputValue(), feedback, 'Filtering should use the chosen workflow');
    const proposal = await groups.locator('option').first().getAttribute('value');
    assert.ok(proposal?.startsWith(feedback + '/'), 'The screen should belong to the chosen workflow');
    await picker.selectOption(proposal!);
    await expect(page.locator('#product[data-state="reviewed/' + proposal!.split('/').at(-1) + '"] canvas')).toBeVisible();
    await expect(toolbar).toBeHidden();

    await expand.click();
    await workflowPicker.selectOption('reviewed-workflow/' + workflow);
    await expect(filter).toHaveValue('');
    await picker.selectOption({ label: 'Browse Platforms' });
    await expect(canvas(suffix('catalog'))).toBeVisible();
    await expect(toolbar).toBeHidden();
    for (const { id } of screens) {
      await open(id.replace('managed-app-', ''));
      await expect(page.locator('#reference-details')).toContainText('Draft');
      const layer = canvas(id);
      await expect(layer).toHaveAttribute('width', String(width));
      const expected = manifest[id].actions[variant] as Array<{ label: string; target: string }>;
      await expect(links(id)).toHaveCount(expected.length);
      for (const { label, target } of expected) {
        await expect(mockup(id).getByRole('link', { name: label, exact: true })).toHaveAttribute('href', '#reviewed/' + target);
      }
      if (['managed-app-catalog', 'managed-app-review', 'managed-app-access', 'managed-app-hosting-repair'].includes(id)) {
        await layer.screenshot({ path: resolve(proof, variant + '-' + id + '.png'), animations: 'disabled', scale: 'css' });
      }
    }

    await expect(canvas(suffix('rotation-verified'))).toBeVisible();
    await expect(next).toBeDisabled();
    await previous.click();
    await expect(canvas(suffix('rotation-retry'))).toBeVisible();
    await expect(next).toBeEnabled();
    await expect(toolbar).toBeHidden();

    await open('catalog');
    await page.locator('#product').getByRole('link', { name: 'Integrations', exact: true }).click();
    await expect(canvas('dashboard-teams-workspace-marketplace-integrations-storefront-spoke-2c5b0e5e')).toBeVisible();
    await expand.click();
    await workflowPicker.selectOption('reviewed-workflow/' + workflow);
    await picker.selectOption({ label: 'Browse Platforms' });
    await expect(canvas(suffix('catalog'))).toBeVisible();
    await click('TreeDX', 'treedx-listing');
    await click('Releases', 'treedx-releases');
    await click('0.3.0', 'treedx-release');
    await click('Deploy', 'provider-configure');
    await control('textbox', 'App name').fill('Research Git');
    await control('combobox', 'Hosting connection').selectOption('railway-research');
    await click('Review TreeDX deployment', 'provider-review');
    await expect(readback('App name')).toHaveText('Research Git');
    await expect(readback('Hosting connection')).toHaveText('Railway · Research Sandbox');
    await click('Edit TreeDX configuration', 'provider-configure');
    await expect(control('textbox', 'App name')).toHaveValue('Research Git');
    await click('Platforms', 'catalog');
    await click('TreeSeed', 'treeseed-listing');
    await click('Releases', 'treeseed-releases');
    await click('0.0.9', 'treeseed-previous-release');
    await click('Back to releases', 'treeseed-releases');
    await click('0.1.0', 'treeseed-release');
    await click('Release verification', 'treeseed-release-verification');
    await click('Release verification', 'treeseed-release');
    await click('Deploy', 'install');
    await expect(control('textbox', 'App name')).toHaveValue('Research Library');
    await expect(control('combobox', 'Hosting connection').locator('option[value="server-lab"]')).toBeDisabled();
    await control('textbox', 'App name').fill('Field Library');
    await expect(control('textbox', 'Environment name')).toHaveCount(0);
    await expect(control('combobox', 'Deploy to')).toHaveValue('production');
    assert.deepEqual(await control('combobox', 'Deploy to').locator('option').allTextContents(), ['Production', 'Staging and Production']);
    await control('combobox', 'Deploy to').selectOption('production-staging');
    await control('combobox', 'Hosting connection').selectOption('railway-research');
    await click('0.1.0', 'treeseed-release');
    await click('Deploy', 'install');
    await expect(control('textbox', 'App name')).toHaveValue('Field Library');
    await expect(control('combobox', 'Hosting connection')).toHaveValue('railway-research');
    await click('Continue to workspace services', 'configure-services');
    await control('combobox', 'Identity service').selectOption('research-keycloak');
    await control('combobox', 'TreeDX service').selectOption('treedx-research');
    await control('textbox', 'First administrator').fill('reviewer@example.test');
    await expect(page.locator('#product').getByRole('link', { name: 'Find shared services', exact: true })).toHaveCount(0);
    await expect(control('combobox', 'TreeDX service')).toHaveValue('treedx-research');
    await expect(page.locator('#product').getByRole('link', { name: /connection inputs|PGHOST/i })).toHaveCount(0);
    await expect(control('textbox', 'HTTP readiness path')).toHaveCount(0);
    await click('Review deployment', 'review');
    await expect(page.locator('#product').getByRole('link', { name: 'Edit runtime settings', exact: true })).toHaveCount(0);
    for (const [name, value] of Object.entries({ 'App name': 'Field Library', Environments: 'Staging and Production',
      'Hosting connection': 'Railway · Research Sandbox', 'Identity service': 'Research Keycloak · Shared Identity app',
      'TreeDX service': 'Research TreeDX · Product Engineering', 'First administrator': 'reviewer@example.test' })) {
      await expect(readback(name)).toHaveText(value);
    }
    await click('Edit app and target', 'install');
    await expect(control('combobox', 'Deploy to')).toHaveValue('production-staging');
    await click('Workspace services', 'configure-services');
    await expect(control('combobox', 'Identity service')).toHaveValue('research-keycloak');
    await click('Review deployment', 'review');
    await click('Edit workspace services', 'configure-services');
    await control('textbox', 'First administrator').fill('owner@example.test');
    await click('Review deployment', 'review');
    await expect(readback('First administrator')).toHaveText('owner@example.test');
    await mockup(suffix('review')).locator('.reviewed-composition')
      .screenshot({ path: resolve(proof, variant + '-edited-review.png'), animations: 'disabled', scale: 'css' });
    await click('Approve and deploy', 'progress');
    await click('Check deployment status', 'ready');
    await click('Manage app access', 'access');
    await click('Invite app user', 'invite');
    await click('Send invitation', 'invited');
    await click('Back to app access', 'access');
    await click('Send reset link', 'reset-review');
    await click('Send reset link', 'reset-sent');
    await click('Back to app access', 'access');
    await click('Review removal', 'remove-review');
    await click('Remove app access', 'removed');
    await click('Back to app access', 'access');
    await click('View storage connection', 'dependencies');
    await click('Review credential rotation', 'rotation-review');
    await click('Approve rotation', 'rotation-verified');

    for (const first of directStates) {
      await expand.click();
      await page.getByRole('combobox', { name: 'Screen', exact: true }).selectOption({ value: 'reviewed-workflow/' + workflow + '/' + suffix(first) });
      await expect(canvas(suffix(first))).toBeVisible();
      if (first === 'storage-missing') {
        await click('View TreeDX release', 'treedx-release');
        await click('Deploy', 'provider-configure');
        await click('Review TreeDX deployment', 'provider-review');
        await click('Approve and deploy TreeDX', 'provider-ready');
        await click('Resume TreeSeed install', 'configure-services');
      } else if (first === 'storage-choice') {
        await click('Request Archives access', 'storage-wait');
        await click('Choose another service', 'configure-services');
      } else if (first === 'hosting-blocked') {
        await click('Repair Railway connection', 'hosting-repair');
        await click('Check replacement grant', 'hosting-restored');
        await click('Resume TreeSeed install', 'install');
      } else if (first === 'identity-blocked') {
        await click('Open Shared Identity setup', 'identity-setup');
        await click('Provision application realm', 'configure-services');
      } else {
        await click('Retry verification', 'rotation-verified');
      }
    }

    await open('starter-configure');
    await expect(control('textbox', 'Environment name')).toHaveCount(0);
    await control('combobox', 'GitHub repository').selectOption('product-engineering/research-web');
    await click('Review starter deployment', 'starter-review');
    await expect(readback('Source repository')).toHaveText('product-engineering/research-web');
    await expand.click();
    await page.getByRole('link', { name: 'Public home', exact: true }).click();
    await expect(page.locator('#product canvas[aria-label="Home /"]')).toBeVisible();
    await page.getByRole('link', { name: 'Workspace home', exact: true }).click();
    await expect(page.locator('#product canvas[aria-label="Returning to the hub"]')).toBeVisible();
    const bookmark = new URL(entry);
    bookmark.hash = 'reviewed/' + suffix('review') + '/' + variant;
    await page.goto(bookmark.href);
    await expect(canvas(suffix('review'))).toBeVisible();
    await expect(toolbar).toBeHidden();
    await expect(page.locator('#theme')).toHaveValue(theme!);
    await expect(page.locator('#viewport')).toHaveValue(size!);
    assert.deepEqual(errors, []);
    assert.deepEqual(failingRequests, []);
    console.log(variant + ': ' + screens.length + ' draft states, draft edits, review links, scroll restoration, and recovery paths verified.');
    await page.close();
  }

  const fitContext = await browser.newContext({ viewport: { width: 1100, height: 850 } });
  const fitPage = await fitContext.newPage();
  const fitted = new URL(entry);
  fitted.hash = 'reviewed-workflow/' + workflow + '/' + suffix('install');
  await fitPage.goto(fitted.href);
  const fitFrame = fitPage.locator('#product');
  await expect(fitFrame.locator('.reviewed-composition')).toHaveCSS('box-shadow', 'none');
  await fitFrame.getByRole('textbox', { name: 'App name', exact: true }).fill('Library draft');
  await fitFrame.getByRole('link', { name: 'Continue to workspace services', exact: true }).click();
  await fitFrame.getByRole('combobox', { name: 'TreeDX service', exact: true }).selectOption('treedx-research');
  await fitFrame.getByRole('link', { name: 'Review deployment', exact: true }).click();
  await expect(fitFrame.getByRole('status', { name: 'App name', exact: true })).toHaveText('Library draft');
  await expect(fitFrame.getByRole('status', { name: 'TreeDX service', exact: true })).toHaveText('Research TreeDX · Product Engineering');
  console.log('Browser-width view: scaled configuration controls and review still line up and work.');

  const controls = (page: typeof fitPage) => page.getByRole('navigation', { name: 'Review controls', exact: true });
  await expect(controls(fitPage)).toBeHidden();
  await fitPage.getByRole('button', { name: 'Expand', exact: true }).click();
  await fitPage.reload();
  await expect(fitFrame.locator('canvas')).toBeVisible();
  await expect(controls(fitPage)).toBeHidden();
  await expect(fitPage.getByRole('button', { name: 'Expand', exact: true })).toBeVisible();

  const bookmarkPage = await fitContext.newPage();
  const direct = new URL(entry);
  for (const old of ['reviewed-workflow/' + workflow + '/' + suffix('configure-runtime'),
    'reviewed/' + suffix('configure-database-inputs')]) {
    direct.hash = old;
    await bookmarkPage.goto(direct.href);
    await expect(bookmarkPage.locator('#product[data-state="reviewed/' + suffix('configure-services') + '"] canvas')).toBeVisible();
    await expect(bookmarkPage.locator('#product').getByRole('combobox', { name: 'Identity service', exact: true })).toBeVisible();
    await expect(bookmarkPage.locator('#product').getByRole('combobox', { name: 'TreeDX service', exact: true })).toBeVisible();
  }
  direct.hash = 'reviewed-workflow/' + workflow + '/' + suffix('dependencies');
  await bookmarkPage.goto(direct.href);
  const dependencies = bookmarkPage.locator('#product[data-state="reviewed/' + suffix('dependencies') + '"] canvas');
  await expect(dependencies).toBeVisible();
  await expect(controls(bookmarkPage)).toBeHidden();
  await expect(bookmarkPage.locator('#reference-state')).toContainText('Dependencies');
  await bookmarkPage.getByRole('button', { name: 'Expand', exact: true }).click();
  await bookmarkPage.reload();
  await expect(dependencies).toBeVisible();
  await expect(controls(bookmarkPage)).toBeHidden();
  await expect(bookmarkPage.getByRole('button', { name: 'Expand', exact: true })).toBeVisible();

  direct.hash = 'reviewed/' + suffix('configure-services') + '/compact-dark';
  await bookmarkPage.goto(direct.href);
  const mobilePreview = bookmarkPage.locator('#product[data-capture-variant="compact-dark"] .reviewed-composition');
  await expect(mobilePreview).not.toHaveCSS('box-shadow', 'none');
  const mobileBounds = await mobilePreview.boundingBox();
  assert.ok(mobileBounds && mobileBounds.width === 360, 'The wide viewer should show the full compact viewport');
  assert.equal(mobileBounds.x + mobileBounds.width / 2, 550, 'The compact frame should be centered');
  await mobilePreview.getByRole('combobox', { name: 'TreeDX service', exact: true }).selectOption('treedx-research');
  await mobilePreview.getByRole('link', { name: 'Review deployment', exact: true }).click();
  await expect(mobilePreview.getByRole('status', { name: 'TreeDX service', exact: true })).toHaveText('Research TreeDX · Product Engineering');
  await bookmarkPage.setViewportSize({ width: 360, height: 850 });
  assert.equal((await mobilePreview.boundingBox())?.width, 336, 'A compact viewer should leave room for the frame');
  direct.searchParams.set('capture', '1');
  direct.hash = 'reviewed/' + suffix('configure-services') + '/compact-dark';
  await bookmarkPage.goto(direct.href);
  await expect(mobilePreview).toHaveCSS('box-shadow', 'none');
  assert.equal((await mobilePreview.boundingBox())?.width, 360, 'Artwork captures should retain the full width');

  const gateway = await fitContext.newPage();
  await gateway.goto(entry.href);
  await expect(gateway.locator('#product[data-capture-source="light.webp"] canvas')).toBeVisible();
  await expect(controls(gateway)).toBeVisible();
  await gateway.getByRole('button', { name: 'Collapse', exact: true }).click();
  await gateway.reload();
  await expect(controls(gateway)).toBeVisible();
  await gateway.getByRole('combobox', { name: 'Theme', exact: true }).selectOption('dark');
  await gateway.getByRole('combobox', { name: 'Viewport', exact: true }).selectOption('compact');
  await gateway.reload();
  await expect(gateway.locator('#product[data-capture-variant="compact-dark"] canvas')).toBeVisible();
  await expect(gateway.locator('#theme')).toHaveValue('dark');
  await expect(gateway.locator('#viewport')).toHaveValue('compact');

  const preferencePage = await fitContext.newPage();
  const preferred = new URL(entry);
  preferred.hash = 'reviewed-workflow/' + workflow + '/' + suffix('review');
  await preferencePage.goto(preferred.href);
  await expect(preferencePage.locator('#product[data-capture-variant="compact-dark"] canvas')).toBeVisible();
  await expect(preferencePage.locator('#theme')).toHaveValue('dark');
  await expect(preferencePage.locator('#viewport')).toHaveValue('compact');
  const exact = new URL(entry);
  exact.hash = 'reviewed/' + suffix('review') + '/desktop-light';
  await preferencePage.goto(exact.href);
  await expect(preferencePage.locator('#product[data-capture-variant="desktop-light"] canvas')).toBeVisible();
  const capture = new URL(preferred);
  capture.searchParams.set('capture', '1');
  await preferencePage.goto(capture.href);
  await expect(preferencePage.locator('#product[data-capture-variant="desktop-light"] canvas')).toBeVisible();
  await preferencePage.goto(preferred.href);
  await expect(preferencePage.locator('#product[data-capture-variant="compact-dark"] canvas')).toBeVisible();
  await fitContext.close();
  console.log('Theme and viewport persist across reloads and direct screen links. Exact variants and captures preserve their appearance.');
  console.log('Controls default to expanded at the gateway and collapsed after selecting, reloading, or opening a direct screen link.');
} finally {
  await browser.close();
}
