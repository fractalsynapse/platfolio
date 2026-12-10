import { expect, test } from '@playwright/test';
import { origin, signIn } from './team-fixture-sign-in.ts';

test.use({ ignoreHTTPSErrors: Boolean(process.env.PLAYWRIGHT_WORKSPACE_FIXTURE) });
test.skip(!['localhost', '127.0.0.1'].includes(new URL(origin).hostname), 'Uses local Compose operator fixtures.');

test('workspace domains use the reviewed hostname and keep DNS and HTTPS checks separate', async ({ page }, info) => {
  test.setTimeout(90_000);
  const domainSignIn = process.env.PLAYWRIGHT_WORKSPACE_FIXTURE === 'domain-sign-in';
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
  const complete = async () => {
    await expect(page).toHaveURL(/\/dashboard\/operations\//);
    await expect(page.getByRole('heading', { name: 'Domain check complete' })).toBeVisible();
    await page.getByRole('link', { name: 'View domains' }).click();
  };
  await page.getByRole('button', { name: 'Approve domain change' }).click();
  await complete();
  const records = page.getByRole('list', { name: 'Required DNS records' });
  await expect(records).toContainText('CNAME');
  await expect(records).toContainText('target.up.railway.app');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy CNAME value for workspace' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('target.up.railway.app');
  await page.getByRole('button', { name: 'Verify DNS and HTTPS' }).click();
  await complete();
  const checks = page.getByRole('list', { name: 'Domain checks' });
  await expect(checks.getByRole('listitem').filter({ hasText: 'DNS' })).toContainText('Verified');
  await expect(checks.getByRole('listitem').filter({ hasText: 'HTTPS' })).toContainText(domainSignIn ? 'Ready' : 'Check failed');
  await expect(checks).toContainText('Use the Railway address to sign in');
  if (domainSignIn) {
    await page.getByRole('button', { name: 'Review sign-in setup' }).click();
    await expect(page.getByText('Enable sign-in at workspace.example.com.')).toBeVisible();
    await page.getByRole('button', { name: 'Approve domain change' }).click();
    await complete();
    await expect(checks).toContainText('Waiting for sign-in');
    await expect(page.getByRole('link', { name: 'Sign in on custom address' })).toHaveAttribute('href', 'https://workspace.example.com/sign-in');
    await page.getByRole('button', { name: 'Verify sign-in' }).click();
    await complete();
    await expect(page.getByText('DNS, HTTPS, and local sign-in are verified. Platfolio links to this address.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Workspace address', exact: true })).toBeVisible();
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
      await panel.getByRole('button', { name: 'Verify DNS and HTTPS' }).click();
      await complete();
      await panel.getByRole('button', { name: 'Review activation' }).click();
      await page.getByRole('button', { name: 'Approve domain change' }).click();
      await complete();
      await expect(panel.getByRole('link', { name: 'https://' + hostname })).toBeVisible();
      await expect(page.getByRole('link', { name: 'https://workspace.example.com', exact: true })).toBeVisible();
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

