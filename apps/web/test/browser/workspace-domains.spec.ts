import { expect, test } from '@playwright/test';
import { origin, signIn } from './team-fixture-sign-in.ts';

test.use({ ignoreHTTPSErrors: Boolean(process.env.PLAYWRIGHT_WORKSPACE_FIXTURE) });
test.skip(!['localhost', '127.0.0.1'].includes(new URL(origin).hostname), 'Uses local Compose operator fixtures.');

test('workspace domains use the reviewed hostname and keep DNS and HTTPS checks separate', async ({ page }, info) => {
  test.setTimeout(120_000);
  const domainReconnect = process.env.PLAYWRIGHT_WORKSPACE_FIXTURE === 'domain-reconnect';
  const domainSignIn = process.env.PLAYWRIGHT_WORKSPACE_FIXTURE === 'domain-sign-in' || domainReconnect;
  test.skip(process.env.PLAYWRIGHT_WORKSPACE_FIXTURE !== 'domains' && !domainSignIn, 'Uses the saved workspace and the local Railway DNS fixture.');
  await signIn(page, 'adrian');
  await page.goto(origin + '/dashboard/teams/p3-' + info.project.name);
  await page.getByRole('link', { name: /^fixture-workspace-/ }).click();
  const workspace = page.url();
  const installer = page.getByRole('definition').filter({ hasText: /^Platfolio build/ });
  const installed = await installer.innerText();
  await page.getByRole('link', { name: 'Manage domains' }).click();
  await page.getByLabel('Hostname', { exact: true }).fill('workspace.example.com');
  await page.getByRole('button', { name: 'Review domain', exact: true }).click();
  await page.getByRole('button', { name: 'Reconnect Railway' }).click();
  await page.getByRole('link', { name: 'Authorize local workspace' }).click();
  await expect(page).toHaveURL(workspace + '/domains');
  await page.getByLabel('Hostname', { exact: true }).fill('workspace.example.com');
  await page.getByRole('button', { name: 'Review domain', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review domain change' })).toBeVisible();
  await expect(page.getByText('Keep the workspace available at https://staged-fixture-site.up.railway.app.')).toBeVisible();
  const complete = () => expect(page).toHaveURL(workspace + '/domains', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Approve domain change' }).click();
  await complete();
  const records = page.getByRole('list', { name: 'Required DNS records' });
  await expect(records).toContainText('CNAME');
  await expect(records).toContainText('target.up.railway.app');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy CNAME value for workspace' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('target.up.railway.app');
  await expect(page.getByRole('button', { name: 'Check DNS now' })).toHaveCount(1);
  const addresses = page.locator('details').filter({ hasText: 'Current service URLs' });
  await expect(page.locator('main details')).toHaveCount(1);
  await expect(addresses.locator('a').first()).toBeHidden();
  await addresses.locator('summary').press('Enter');
  await expect(addresses.getByRole('link', { name: 'https://staged-fixture-site.up.railway.app', exact: true })).toBeVisible();
  await addresses.locator('summary').press('Enter');
  const checks = page.getByRole('list', { name: 'Domain checks' });
  await expect(checks.getByRole('listitem').filter({ hasText: 'DNS' })).toContainText('Verified', { timeout: 20_000 });
  await complete();
  await expect(checks.getByRole('listitem').filter({ hasText: 'HTTPS' })).toContainText(domainSignIn ? 'Ready' : 'Check failed');
  await expect(checks).toContainText('Waiting for activation');
  if (domainSignIn) {
    await page.getByRole('button', { name: 'Review activation' }).click();
    await expect(page.getByText('Enable sign-in at workspace.example.com.')).toBeVisible();
    await page.getByRole('button', { name: 'Approve domain change' }).click();
    await complete();
    await expect(checks).toContainText('Waiting for sign-in');
    await expect(page.getByRole('link', { name: 'Sign in on custom address' })).toHaveAttribute('href', 'https://workspace.example.com/sign-in?purpose=verify-workspace-domain');
    await expect(checks.getByRole('listitem').filter({ hasText: 'Sign-in' })).toContainText('Verified', { timeout: 20_000 });
    await expect(page.getByText(/Railway authorization is needed/)).toHaveCount(0);
    await complete();
    await expect(page.locator('main a[href="https://staged-fixture-site.up.railway.app"]')).toHaveCount(0);
    await addresses.locator('summary').click();
    await expect(page.getByRole('link', { name: 'https://workspace.example.com', exact: true })).toBeVisible();
    await page.goto(workspace);
    await expect(page.getByRole('link', { name: 'Open private workspace' })).toHaveAttribute('href', 'https://workspace.example.com');
    await page.goto(workspace + '/domains');
    await page.screenshot({ path: info.outputPath('workspace-domain-verified.png'), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const [service, label] of [['api', 'API'], ['identity', 'Identity'], ['registry', 'Registry']]) {
      const hostname = service + '.workspace.example.com';
      await page.getByLabel('Service', { exact: true }).selectOption(service!);
      await page.getByLabel('Hostname', { exact: true }).fill(hostname);
      await page.getByRole('button', { name: 'Review domain', exact: true }).click();
      await page.getByRole('button', { name: 'Approve domain change' }).click();
      await complete();
      const panel = page.locator('section.workspace-block').filter({ has: page.getByRole('heading', { name: label!, exact: true }) });
      const checkDns = page.getByRole('button', { name: 'Check DNS now' });
      if (domainReconnect && service === 'registry') {
        await expect(page.getByText('Railway authorization is needed. Use Check DNS now to reconnect.')).toBeVisible({ timeout: 20_000 });
        await checkDns.click();
        await page.getByRole('link', { name: 'Authorize local workspace' }).click();
        await complete();
        await expect(panel.getByRole('listitem').filter({ hasText: 'DNS' })).toContainText('Verified');
      } else {
        await checkDns.click();
      }
      if (service === 'registry') {
        await expect(panel.getByRole('listitem').filter({ hasText: 'Endpoint' })).toContainText('Check failed');
        await expect(panel.getByText(/The endpoint did not respond as expected/)).toBeVisible();
      }
      await panel.getByRole('button', { name: 'Review activation' }).click({ timeout: 20_000 });
      await page.getByRole('button', { name: 'Approve domain change' }).click();
      await complete();
      await expect(panel.getByText('Active', { exact: true })).toBeVisible();
      await expect(page.locator('[data-domain-probe] h2')).toHaveText(['Site', label!]);
      await addresses.locator('summary').click();
      await expect(addresses.getByRole('link', { name: 'https://' + hostname })).toBeVisible();
      await expect(panel.locator('a[href$=".up.railway.app"]')).toHaveCount(0);
      await expect(addresses.getByRole('link', { name: 'https://workspace.example.com', exact: true })).toBeVisible();
      await panel.getByRole('button', { name: 'Review removal' }).click();
      await page.getByRole('button', { name: 'Approve domain change' }).click();
      await complete();
      await expect(panel).toHaveCount(0);
    }
  }
  await page.getByRole('button', { name: 'Review removal' }).click();
  if (domainSignIn) await expect(page.getByText('Revoke the custom callback before removing the hostname.')).toBeVisible();
  await page.getByRole('button', { name: 'Approve domain change' }).click();
  await complete();
  await expect(page.getByRole('heading', { name: 'Add a custom domain' })).toBeVisible();
  await page.getByRole('link', { name: /^fixture-workspace-/ }).click();
  await expect(installer).toHaveText(installed);
  await expect(page.getByRole('link', { name: 'Open private workspace' })).toHaveAttribute('href', 'https://staged-fixture-site.up.railway.app');
});

