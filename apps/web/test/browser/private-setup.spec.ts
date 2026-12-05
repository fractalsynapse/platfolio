import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { githubFixtureCommit, githubFixtureRepo } from '../../../control-plane/test/fixtures-github-connection.ts';
import { draftCompose } from '../../../api/test/fixtures/compose-draft.ts';
import { identity, mailLink, mailpit, site } from './local-mail.ts';

test.skip(process.env.PLAYWRIGHT_PRIVATE_SETUP_FIXTURE !== '1', 'Requires the isolated Compose owner, Keycloak, and TLS Mailpit fixture.');

test('the first spoke owner verifies mail and resumes encrypted vault recovery after reload', async ({ page, request }, info) => {
  test.setTimeout(150_000);
  await page.goto(site + '/dashboard');
  await page.locator('#username').fill('owner@fixture.test');
  await page.locator('#password').fill('fixture-temporary-owner-password-0123456789');
  await page.locator('#kc-login').click();
  await page.locator('#password-new').fill('fixture-permanent-owner-password-9876543210');
  await page.locator('#password-confirm').fill('fixture-permanent-owner-password-9876543210');
  await page.locator('form input[type="submit"], form button[type="submit"]').first().click();
  await expect(page).toHaveURL(site + '/dashboard/setup');
  await expect(page.getByRole('heading', { name: 'Set up email' })).toBeVisible();

  async function submit(port: string) {
    await page.getByLabel('SMTP host').fill('mailpit');
    await page.getByLabel('Port', { exact: true }).fill(port);
    await page.getByLabel('Encryption').selectOption('starttls');
    await page.getByLabel('Username').fill('fixture-mail');
    await page.getByLabel('Password', { exact: true }).fill('fixture-relay-password');
    await page.getByLabel('From email').fill('notifications@fixture.test');
    await page.getByRole('button', { name: 'Verify and save relay' }).click();
    await expect(page).toHaveURL(/\/dashboard\/operations\/.+\?from=setup/);
  }
  await submit('1099');
  await expect.poll(async () => {
    await page.reload();
    return page.getByText('The relay did not send the verification email.', { exact: false }).count();
  }).toBe(1);
  await page.getByRole('link', { name: 'Return to setup' }).click();
  await expect(page.getByRole('heading', { name: 'Set up email' })).toBeVisible();
  await page.reload();

  await submit('1025');
  await expect.poll(async () => {
    await page.reload();
    return page.getByRole('heading', { name: 'Mail relay verified' }).count();
  }, { timeout: 20_000 }).toBe(1);
  await expect.poll(async () => {
    const result = await fetch(mailpit + '/api/v1/search?' + new URLSearchParams({ query: 'to:owner@fixture.test' }));
    const inbox = await result.json() as { messages: { Subject: string }[] };
    return inbox.messages.some(({ Subject }) => Subject === 'Platfolio SMTP test');
  }).toBe(true);
  await page.getByRole('link', { name: 'Return to setup' }).click();
  await expect(page.getByRole('heading', { name: 'Prepare secret storage' })).toBeVisible();
  const ownerKey = info.outputPath('owner-key.json');
  const [keyFile] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download owner key' }).click()]);
  await keyFile.saveAs(ownerKey);
  await page.getByLabel('I saved the owner key').check();
  await page.getByRole('button', { name: 'Initialize OpenBao' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\/.+\?from=setup/);
  await expect.poll(async () => {
    await page.reload();
    return page.getByRole('heading', { name: 'Recovery file ready' }).count();
  }, { timeout: 45_000 }).toBe(1);
  await page.getByRole('link', { name: 'Return to setup' }).click();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => localStorage.setItem('platfolio.theme', 'dark'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Save the vault recovery file' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const recovery = info.outputPath('encrypted-recovery.json');
  const [recoveryFile] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download recovery file' }).click()]);
  await recoveryFile.saveAs(recovery);
  await page.getByLabel('Saved owner key').setInputFiles(ownerKey);
  await page.getByLabel('Recovery file', { exact: true }).setInputFiles(recovery);
  await page.getByLabel('I saved the recovery file').check();
  await page.getByRole('button', { name: 'Verify secret storage' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\/.+\?from=setup/);
  await expect.poll(async () => {
    await page.reload();
    return page.getByRole('heading', { name: 'Secret storage verified' }).count();
  }, { timeout: 45_000 }).toBe(1);
  await page.getByRole('link', { name: 'Return to setup' }).click();
  await expect(page.getByRole('heading', { name: 'Connect services' })).toBeVisible();
  await expect(page.getByText('Hub team Fixture team')).toBeVisible();
  await page.getByRole('button', { name: 'Finish setup and connect later' }).click();
  await expect(page.getByRole('heading', { name: 'Your workspace is ready' })).toBeVisible();
  await page.getByRole('link', { name: 'Open private workspace' }).click();
  await page.getByRole('link', { name: 'Marketplace setup' }).click();
  await page.getByRole('checkbox', { name: /Connect to the Platfolio marketplace/ }).check();
  await page.getByRole('button', { name: 'Save marketplace choice' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\/.+\?from=setup/);
  await expect.poll(async () => {
    await page.reload();
    return page.getByText(/could not verify the marketplace/).count();
  }).toBe(1);
  await page.getByRole('link', { name: 'Return to setup' }).click();
  await expect(page.getByRole('checkbox', { name: /Connect to the Platfolio marketplace/ })).toBeChecked();
  await page.getByRole('button', { name: 'Retry marketplace connection' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\/.+\?from=setup/);
  await expect.poll(async () => {
    await page.reload();
    return page.getByRole('heading', { name: 'Marketplace connected' }).count();
  }, { timeout: 20_000 }).toBe(1);
  await page.getByRole('link', { name: 'Return to setup' }).click();
  await expect(page.getByText('Marketplace connected to Fixture team.')).toBeVisible();
  await page.goto(site + '/dashboard/administration');
  await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible();
  await expect(page.getByLabel('SMTP host')).toHaveValue('mailpit');
  await expect(page.getByLabel('Port', { exact: true })).toHaveValue('1025');
  await expect(page.getByLabel('Username')).toHaveValue('fixture-mail');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');

  const owner = 'owner@fixture.test';
  await page.goto(site + '/dashboard/account/emails');
  await page.getByRole('button', { name: 'Send verification link' }).click();
  await page.goto(await mailLink(owner, /verify/i));
  const confirmation = page.getByRole('link', { name: /verify email address|continue to platfolio/i });
  if (await confirmation.isVisible()) await confirmation.click();
  await expect(page.getByRole('heading', { name: 'Account updated' })).toBeVisible();
  await page.goto(site + '/dashboard/account/emails');
  await expect(page.getByRole('listitem').filter({ hasText: owner }).getByText('Verified', { exact: true })).toBeVisible();
  await page.goto(site + '/dashboard/account/password');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toHaveText('Check your email for a password reset link.');
  expect(new URL(await mailLink(owner, /reset|update your account/i)).origin).toBe(identity);

  await page.goto(site + '/dashboard');
  await page.locator('.workspace-list a[href^="/dashboard/teams/"]').first().click();
  await page.getByRole('navigation', { name: 'Team navigation' }).getByRole('link', { name: 'Connections' }).click();
  await page.getByRole('link', { name: 'Railway', exact: true }).click();
  const connection = page.url();
  await expect(page.getByText('local-fixture', { exact: true })).toBeVisible();
  let code = 'fixture-other-workspace';
  await page.route((url) => url.origin + url.pathname === connection, async (route) => {
    const request = route.request();
    if (request.method() !== 'POST' || new URLSearchParams(request.postData() ?? '').get('action') !== 'reconnect') {
      return route.continue();
    }
    // Run the real browser action and emulate the provider's consent screen locally.
    const prepared = await route.fetch({ maxRedirects: 0 });
    expect(prepared.status()).toBe(303);
    const consent = new URL(prepared.headers().location!);
    expect(consent.origin + consent.pathname).toBe('https://backboard.railway.com/oauth/auth');
    const target = new URL(consent.searchParams.get('redirect_uri')!);
    expect(target.hostname).toBe('127.0.0.1');
    expect(consent.searchParams.get('code_challenge_method')).toBe('S256');
    target.search = new URLSearchParams({ code, state: consent.searchParams.get('state')!, iss: consent.origin }).toString();
    await route.fulfill({ contentType: 'text/html',
      body: '<a href="' + target.href.replaceAll('&', '&amp;') + '">Authorize fixture workspace</a>' });
  });
  await page.getByRole('button', { name: 'Connect Railway' }).click();
  await page.getByRole('link', { name: 'Authorize fixture workspace' }).click();
  await expect(page).toHaveURL(connection + '?railway=retry');
  await expect(page.getByRole('status')).toContainText('Railway did not confirm access to this workspace.');
  code = 'fixture-approved-workspace';
  await page.getByRole('button', { name: 'Connect Railway' }).click();
  await page.getByRole('link', { name: 'Authorize fixture workspace' }).click();
  await expect(page).toHaveURL(connection + '?railway=connected');
  await expect(page.getByText(/Verified connection for/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reconnect Railway' })).toBeVisible();

  await page.getByRole('button', { name: 'Review disconnection' }).click();
  await expect(page.getByRole('heading', { name: 'Review Railway disconnection' })).toBeVisible();
  await expect(page.getByText(/Running deployments and their storage stay in Railway/)).toBeVisible();
  await page.getByRole('button', { name: 'Disconnect Railway' }).click();
  await expect(page.getByRole('heading', { name: 'Railway disconnected' })).toBeVisible();
  await expect(page.getByText('Spoke connection removed', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to connection' }).click();
  await expect(page).toHaveURL(connection);
  await expect(page.getByText(/Revoked connection for/)).toBeVisible();
  await page.getByRole('button', { name: 'Reconnect Railway' }).click();
  await page.getByRole('link', { name: 'Authorize fixture workspace' }).click();
  await expect(page).toHaveURL(connection + '?railway=connected');
  await expect(page.getByText(/Verified connection for/)).toBeVisible();

  const connections = connection.slice(0, -'/railway'.length);
  await page.goto(connections);
  await page.getByRole('link', { name: 'GitHub', exact: true }).click();
  const github = page.url();
  const githubStatePath = process.env.PLATFOLIO_TEST_GITHUB_STATE!;
  let githubState = '';
  const authTarget = 'https://github.com/organizations/platfolio-fixtures/settings/apps/new';
  await page.route((url) => url.origin + url.pathname === authTarget, async (route) => {
    expect(route.request().method()).toBe('POST');
    const form = new URLSearchParams(route.request().postData() ?? '');
    const manifest = JSON.parse(form.get('manifest') ?? '{}');
    expect(manifest).toMatchObject({ url: site, public: false, setup_url: github,
      default_permissions: { metadata: 'read', contents: 'write', workflows: 'write', actions: 'read' } });
    const callback = new URL(manifest.redirect_url);
    expect(callback.hostname).toBe('127.0.0.1');
    expect(callback.pathname).toBe('/api/v2/callbacks/integrations/github');
    githubState = new URL(route.request().url()).searchParams.get('state')!;
    expect(githubState).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await writeFile(githubStatePath, JSON.stringify({ state: githubState, installation: 'none' }), { mode: 0o600 });
    callback.search = new URLSearchParams({ state: githubState, code: 'ef'.repeat(20) }).toString();
    await route.fulfill({ contentType: 'text/html', body: '<a href="' + callback.href.replaceAll('&', '&amp;') + '">Create fixture App</a>' });
  });
  await page.getByLabel('GitHub account name').fill('platfolio-fixtures');
  await page.getByRole('button', { name: 'Connect GitHub', exact: true }).click();
  await page.getByRole('button', { name: 'Continue to GitHub' }).click();
  await page.getByRole('link', { name: 'Create fixture App' }).click();
  await expect(page).toHaveURL(github + '?github=registered');
  await expect(page.getByRole('button', { name: 'Choose repositories in GitHub' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'GitHub', exact: true })).toBeVisible();
  await page.route((url) => url.origin + url.pathname === github, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const prepared = await route.fetch({ maxRedirects: 0 });
    expect(prepared.status()).toBe(303);
    expect(prepared.headers().location).toBe('https://github.com/apps/platfolio-spoke-fixture/installations/new');
    await writeFile(githubStatePath, JSON.stringify({ state: githubState, installation: 'selected' }), { mode: 0o600 });
    await route.fulfill({ contentType: 'text/html', body: '<a href="' + github + '?installation_id=999">Return to private Platfolio</a>' });
  });
  await page.getByRole('button', { name: 'Choose repositories in GitHub' }).click();
  await page.getByRole('link', { name: 'Return to private Platfolio' }).click();
  await expect(page.getByText(/Verified connection for/)).toBeVisible();
  await expect(page.getByText('platfolio-fixtures/source-fixture', { exact: true })).toBeVisible();
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('navigation', { name: 'Team navigation' }).getByRole('link', { name: 'Apps', exact: true }).click();
  await page.getByRole('link', { name: 'Add app' }).click();
  await page.getByRole('link', { name: 'Import from GitHub' }).click();
  await page.getByLabel('App name', { exact: true }).fill('Compose from GitHub');
  await page.getByLabel('App URL name').fill('compose-from-github');
  await page.getByRole('combobox', { name: 'Repository', exact: true }).selectOption(githubFixtureRepo);
  await page.getByLabel('Commit SHA').fill(githubFixtureCommit);
  await page.getByLabel('Compose path').fill('infra/compose.yaml');
  await page.getByRole('button', { name: 'Inspect Compose' }).click();
  await expect(page.getByRole('heading', { name: 'Inspect Compose services' })).toBeVisible();
  await expect(page.getByText('infra/compose.yaml', { exact: true })).toBeVisible();
  await page.getByText('View supplied Compose', { exact: true }).click();
  await expect(page.locator('pre')).toContainText('# Selected GitHub file');
  const importedDraft = page.url();
  await page.goto(connections);
  await page.getByRole('link', { name: 'Container registry', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Container registry', exact: true })).toBeVisible();
  await expect(page.getByText('Included private registry', { exact: true })).toBeVisible();
  await expect(page.getByText('Pinned image pull pending', { exact: true })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Registry storage endpoint' })).toContainText('Verified');
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Connections' }).click();
  await page.getByRole('link', { name: 'Fixture team', exact: true }).click();
  const marketplace = page.url();
  await page.getByRole('button', { name: 'Review disconnection' }).click();
  await expect(page.getByRole('heading', { name: 'Review Marketplace disconnection' })).toBeVisible();
  await expect(page.getByText(/Previously acquired receipts and verified copies/)).toBeVisible();
  await page.getByRole('link', { name: 'Cancel', exact: true }).click();
  await expect(page).toHaveURL(marketplace);
  await expect(page.getByText(/Verified connection for/)).toBeVisible();
  await page.getByRole('button', { name: 'Review disconnection' }).click();
  await page.getByRole('button', { name: 'Disconnect Marketplace' }).click();
  await expect(page.getByRole('heading', { name: 'Marketplace disconnected' })).toBeVisible();
  await expect(page.getByText('Hub marketplace access revoked', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Marketplace disconnected' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to connection' }).click();
  await expect(page).toHaveURL(marketplace);
  await expect(page.getByRole('status')).toContainText('Installed apps and verified retained copies stay available');
  await page.goto(site + '/dashboard/setup');
  await expect(page.getByRole('heading', { name: 'Your workspace is ready' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open private workspace' })).toBeVisible();

  const renewed = await request.post(process.env.PLAYWRIGHT_MARKETPLACE_HUB + '/fixture/marketplace-reauthorization');
  expect(renewed.status(), await renewed.text()).toBe(200);
  const flow = await renewed.json() as { href: string };
  const handoff = new URL(flow.href);
  expect(handoff.origin).toBe('https://fixture-spoke.up.railway.app');
  expect(handoff.pathname).toBe('/dashboard/setup');
  await page.goto(site + handoff.pathname + handoff.search);
  await expect(page.getByRole('heading', { name: 'Reconnect marketplace' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm marketplace connection' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\/.+\?from=setup/);
  await expect.poll(async () => {
    await page.reload();
    return page.getByRole('heading', { name: 'Marketplace connected' }).count();
  }).toBe(1);
  await page.goto(marketplace);
  await expect(page.getByText(/Verified connection for/)).toBeVisible();

  await page.getByRole('navigation', { name: 'Team navigation' }).getByRole('link', { name: 'Marketplace', exact: true }).click();
  await page.getByRole('link', { name: 'Starter Web OCI', exact: true }).click();
  await page.getByRole('link', { name: 'Select release 0.1.0', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Acquire release' })).toBeVisible();
  await page.getByRole('button', { name: 'Acquire release' }).click();
  await expect(page.getByRole('link', { name: 'Prepare app' })).toBeVisible();
  const ociReceipt = page.url();
  await page.getByRole('link', { name: 'Prepare app' }).click();
  await page.getByLabel('App name', { exact: true }).fill('Starter Web OCI');
  await page.getByLabel('App URL name').fill('starter-web-oci');
  await page.getByRole('button', { name: 'Verify release images' }).click();
  await expect(page.getByRole('heading', { name: 'Acquired app prepared' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Release images verified.');
  await expect(page.getByText('Pinned release image')).toBeVisible();
  const browseMarketplace = () => page.getByRole('navigation', { name: 'Team navigation' })
    .getByRole('link', { name: 'Marketplace', exact: true }).click();
  await browseMarketplace();
  await page.getByRole('link', { name: 'Starter Web source', exact: true }).click();
  await page.getByRole('link', { name: 'Select release 0.1.0', exact: true }).click();
  await page.getByRole('button', { name: 'Acquire release' }).click();
  await page.getByRole('link', { name: 'Start from this release' }).click();
  await page.getByLabel('App name', { exact: true }).fill('Reviewed Starter Web');
  await page.getByLabel('App URL name').fill('reviewed-starter-web');
  await page.getByRole('combobox', { name: 'Destination repository', exact: true }).selectOption(githubFixtureRepo);
  await page.getByRole('button', { name: 'Review starter import' }).click();
  await expect(page.getByRole('heading', { name: 'Review starter import' })).toBeVisible();
  await expect(page.getByText(/Copy the released source from platfolio-fixtures\/starter-template at [a-f0-9]{40}/)).toBeVisible();
  await expect(page.getByText('Include .github/workflows/build.yaml.', { exact: true })).toBeVisible();
  await expect(page.getByText(/source-fixture · main/)).toBeVisible();
  await page.getByRole('button', { name: 'Approve and create project' }).click();
  await expect(page.getByRole('heading', { name: 'Starter repository ready' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open GitHub Actions' })).toHaveAttribute('href', 'https://github.com/' + githubFixtureRepo + '/actions');
  await page.getByRole('link', { name: 'Inspect Compose' }).click();
  await page.getByText('View supplied Compose', { exact: true }).click();
  await expect(page.locator('pre')).toContainText('# Source file is shown unchanged.');

  await page.goto(github);
  await page.getByRole('button', { name: 'Review disconnection' }).click();
  await expect(page.getByRole('heading', { name: 'Review GitHub disconnection' })).toBeVisible();
  await expect(page.getByText('Repository: platfolio-fixtures/source-fixture', { exact: true })).toBeVisible();
  await expect(page.getByText('App: Compose from GitHub uses ' + githubFixtureRepo, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Disconnect GitHub' }).click();
  await expect(page.getByRole('heading', { name: 'GitHub disconnected' })).toBeVisible();
  await expect(page.getByText('GitHub installation and spoke grant removed', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to connection' }).click();
  await expect(page.getByText(/Revoked connection for/)).toBeVisible();
  await page.goto(importedDraft);
  await page.getByText('View supplied Compose', { exact: true }).click();
  await expect(page.locator('pre')).toContainText('# Selected GitHub file');

  await page.goto(marketplace);
  // End disconnected so the fixture can rehearse offline recovery afterward.
  await page.getByRole('button', { name: 'Review disconnection' }).click();
  await page.getByRole('button', { name: 'Disconnect Marketplace' }).click();
  await expect(page.getByRole('heading', { name: 'Marketplace disconnected' })).toBeVisible();
  await page.goto(ociReceipt);
  await expect(page.getByRole('link', { name: 'Prepare app' })).toBeVisible();


  await page.goto(connections);
  await page.getByRole('navigation', { name: 'Team navigation' }).getByRole('link', { name: 'Apps', exact: true }).click();
  await page.getByRole('link', { name: 'Add app' }).click();
  await page.getByLabel('App name', { exact: true }).fill('Starter Web');
  await page.getByLabel('App URL name').fill('starter-web');
  await page.getByLabel('Compose file').setInputFiles({ name: 'compose.yaml', mimeType: 'text/yaml', buffer: Buffer.from(draftCompose) });
  await page.getByRole('button', { name: 'Inspect Compose' }).click();
  await expect(page.getByRole('heading', { name: 'Inspect Compose services' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('2 services found.');
  await expect(page.getByText('Container ports 8080')).toBeVisible();
  await expect(page.getByText('Inputs DATABASE_URL')).toBeVisible();
  const draft = page.url();
  await page.reload();
  await page.getByText('View supplied Compose', { exact: true }).click();
  await expect(page.locator('pre')).toContainText('# Source file is shown unchanged.');
  await page.getByRole('link', { name: 'View preparation' }).click();
  await expect(page.getByRole('heading', { name: 'App source prepared' })).toBeVisible();
  await page.getByRole('link', { name: 'Inspect Compose' }).click();
  await expect(page).toHaveURL(draft);
  await page.getByRole('button', { name: 'Configure environment' }).click();
  await expect(page.getByRole('heading', { name: 'Deployment configuration' })).toBeVisible();
  await expect(page.getByLabel('Original Compose source')).toContainText('# Source file is shown unchanged.');
  const settings = page.url();
  const otherTab = await page.context().newPage();
  await otherTab.goto(settings);
  const web = page.getByRole('group', { name: 'web', exact: true });
  const db = page.getByRole('group', { name: 'db', exact: true });
  await web.getByLabel('Public access').selectOption('https');
  await web.getByLabel('Container port').selectOption('8080');
  await web.getByLabel('Source for DATABASE_URL').selectOption('db:connection_url');
  await db.getByLabel('Runtime').selectOption('managed_postgres');
  await db.getByLabel('Storage for data').selectOption('new');
  await page.getByRole('button', { name: 'Save hosting settings' }).click();
  await expect(page.getByRole('status')).toContainText('Hosting settings saved for production.');
  await page.goto(settings);
  await expect(web.getByLabel('Public access')).toHaveValue('https');
  await expect(web.getByLabel('Source for DATABASE_URL')).toHaveValue('db:connection_url');
  await expect(db.getByLabel('Runtime')).toHaveValue('managed_postgres');
  await expect(page.getByLabel('Original Compose source')).toContainText('# Source file is shown unchanged.');
  await otherTab.getByRole('button', { name: 'Save hosting settings' }).click();
  await expect(otherTab.getByRole('alert')).toContainText('Reload before saving again.');
  await otherTab.close();


});
