import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { openSection } from './section-link.ts';

const origin = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173').origin;
const mailpit = new URL(process.env.PLAYWRIGHT_MAILPIT_ORIGIN ?? 'http://localhost:8025').origin;
test.use({ ignoreHTTPSErrors: Boolean(process.env.PLAYWRIGHT_WORKSPACE_FIXTURE) });
test.skip(!['localhost', '127.0.0.1'].includes(new URL(origin).hostname), 'Uses local Compose operator fixtures.');

async function signIn(page: Page, username: string) {
  await page.goto(origin + '/sign-in');
  await page.locator('#username').fill(username);
  await page.locator('#password').fill('platfolio-dev-only');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/dashboard');
}

async function createTeam(page: Page, slug = 'workspace-' + randomUUID().slice(0, 12)) {
  const displayName = 'Local studio ' + slug.slice(-8);
  await page.getByRole('link', { name: 'Create team', exact: true }).first().click();
  await page.getByLabel('Team name', { exact: true }).fill(displayName);
  await page.getByLabel('Team address', { exact: true }).fill(slug);
  await page.getByRole('button', { name: 'Create team', exact: true }).click();
  const destination = origin + '/dashboard/teams/' + slug;
  await expect(page).toHaveURL(destination);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
  await expect(page.getByRole('navigation', { name: 'Team path' })).toContainText(displayName);
  return { destination, displayName };
}

test('the hub menu links to invitations, integrations, and owner-only mail administration', async ({ page, browser }) => {
  await signIn(page, 'adrian');
  const menu = page.getByLabel('Menu', { exact: true });
  const destinations = page.getByRole('navigation', { name: 'Menu destinations' });
  await menu.focus();
  await menu.press('Enter');
  await destinations.getByRole('link', { name: 'Invitations' }).click();
  await expect(page.getByRole('heading', { name: 'Invitations' })).toBeVisible();
  await menu.click();
  await destinations.getByRole('link', { name: 'Integrations' }).click();
  await expect(page).toHaveURL(origin + '/integrations');
  await page.goto('/dashboard/account/emails');
  await menu.click();
  await destinations.getByRole('link', { name: 'Administration' }).click();
  await expect(page.getByRole('heading', { name: 'Mail relay' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verify and save relay' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const ordinary = await browser.newPage();
  try {
    await signIn(ordinary, 'hire');
    await ordinary.getByLabel('Menu', { exact: true }).click();
    await expect(ordinary.getByRole('link', { name: 'Administration' })).toHaveCount(0);
    expect((await ordinary.goto(origin + '/dashboard/administration'))?.status()).toBe(404);
  } finally {
    await ordinary.close();
  }
});

test('a marketplace release resumes its deployment handoff after sign-in', async ({ page }) => {
  const release = '/marketplace/starter-web/releases/0.1.0';
  await page.goto(origin + release);
  await page.getByRole('link', { name: 'Deploy', exact: true }).click();
  await page.locator('#username').fill('adrian');
  await page.locator('#password').fill('platfolio-dev-only');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + release + '/deploy');
  await expect(page.getByRole('heading', { name: 'Choose a private workspace' })).toBeVisible();
  await expect(page.getByRole('complementary').filter({ hasText: 'Selected release' })).toContainText('Starter Web 0.1.0');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  const forbidden = await page.goto(origin + release + '/deploy?workspace=https%3A%2F%2Foutside.example.test');
  expect(forbidden?.status()).toBe(404);
  await expect(page.getByRole('alert')).toContainText('That workspace isn’t available.');
  await page.getByRole('link', { name: 'Run private Platfolio', exact: true }).last().click();
  await page.getByRole('link', { name: 'Deploy private Platfolio', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Choose a team to launch private Platfolio' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Return to the selected release', exact: true })).toHaveAttribute('href', release + '/deploy');
});

test('a team created from the dashboard is visible to its owner and hidden from another operator', async ({ page, browser }) => {
  await signIn(page, 'adrian');
  const { destination, displayName } = await createTeam(page);
  await page.goto(origin + '/dashboard');
  await page.getByRole('link', { name: displayName, exact: true }).first().click();
  await expect(page).toHaveURL(destination);

  const outside = await browser.newContext();
  try {
    const visitor = await outside.newPage();
    await signIn(visitor, 'hire');
    const result = await visitor.goto(destination);
    expect(result?.status()).toBe(404);
    await expect(visitor.getByText(displayName, { exact: true })).toHaveCount(0);
  } finally {
    await outside.close();
  }
});

test('the hub team offers private workspace launch and hides the form from an unrelated operator', async ({ page, browser }) => {
  await signIn(page, 'adrian');
  const { destination } = await createTeam(page);
  const launch = page.getByRole('link', { name: 'Launch private workspace' });
  await expect(launch).toBeVisible();
  await launch.click();
  await expect(page).toHaveURL(destination + '/spokes/new');
  await expect(page.getByRole('heading', { name: 'Launch private workspace' })).toBeVisible();
  await expect(page.getByText('Set up a private Platfolio workspace in one production environment.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve and launch' })).toHaveCount(0);
  const outside = await browser.newContext();
  try {
    const visitor = await outside.newPage();
    await signIn(visitor, 'hire');
    expect((await visitor.goto(destination + '/spokes/new'))?.status()).toBe(404);
  } finally {
    await outside.close();
  }
});

test('a private workspace launch returns from Railway and resumes the same reviewed operation', async ({ page }, info) => {
  test.skip(process.env.PLAYWRIGHT_WORKSPACE_FIXTURE !== '1', 'Uses the first installer candidate on the local Railway acceptance adapter.');
  test.setTimeout(90_000);
  await signIn(page, 'adrian');
  const { destination } = await createTeam(page, 'p3-' + info.project.name);
  await page.getByRole('link', { name: 'Launch private workspace' }).click();
  await page.getByRole('button', { name: 'Connect Railway' }).click();
  await page.getByRole('link', { name: 'Authorize local workspace' }).click();
  await expect(page.getByLabel('Railway workspace')).toBeVisible();
  await expect(page).toHaveURL(destination + '/spokes/new');
  const name = 'fixture-workspace-' + randomUUID().slice(0, 8);
  await page.getByLabel('Workspace name').fill(name);
  await page.getByRole('button', { name: 'Review launch' }).click();
  await expect(page.getByRole('heading', { name: 'Review launch' })).toBeVisible();
  await expect(page.getByText('Deploy one production environment.')).toBeVisible();
  await page.getByRole('button', { name: 'Approve and launch' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\//);
  const operation = page.url();
  const milestones = page.getByRole('list', { name: 'Launch progress' });
  const project = milestones.getByRole('listitem').filter({ hasText: 'Railway project created' });
  await expect(page.getByRole('heading', { name: 'Launching ' + name })).toBeVisible();
  await expect(milestones.getByRole('listitem')).toHaveCount(4);
  await expect(project).toHaveCSS('display', 'grid');
  if (info.project.name.startsWith('compact')) {
    await expect(project.getByText('Applying', { exact: true }).locator('..')).toHaveCSS('grid-column-start', '2');
  }
  await expect(milestones).toContainText('Approved launch');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(project.getByText('Verified', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(milestones.getByRole('listitem').filter({ hasText: 'Deploy workspace services' }))
    .toContainText('Applying');
  await page.screenshot({ path: info.outputPath('launch-applying.png'), fullPage: true });
  await expect(page.getByRole('link', { name: 'Open launch record' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume launch' })).toBeVisible({ timeout: 15_000 });
  await page.goto('/dashboard');
  const critical = page.getByRole('region', { name: 'Critical notifications' });
  await expect(critical.getByRole('button', { name: name + ' launch stopped partway' })).toBeVisible();
  await page.getByRole('link', { name: /^Inbox/ }).click();
  const row = page.getByRole('listitem').filter({ hasText: name + ' launch stopped partway' });
  await expect(row.getByText('Launch blocked', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('hub-inbox.png'), fullPage: true });
  await row.getByRole('button', { name: 'Review launch' }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to notifications' }).click();
  await expect(row.getByRole('button', { name: /Mark unread/ })).toBeVisible();
  await page.goto(operation);
  await page.getByRole('button', { name: 'Reconnect Railway' }).click();
  await page.getByRole('link', { name: 'Authorize local workspace' }).click();
  await expect(page).toHaveURL(operation);
  await page.getByRole('button', { name: 'Resume launch' }).click();
  await expect(page.getByRole('heading', { name: 'Checking the existing launch' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('launch-reconciling.png'), fullPage: true });
  await expect(page.getByRole('heading', { name: 'Private workspace ready' })).toBeVisible({ timeout: 15_000 });
  await expect(milestones.getByText('Verified', { exact: true })).toHaveCount(4);
  await expect(page).toHaveURL(operation);
  await page.goto('/dashboard');
  await expect(critical.getByRole('button', { name: name + ' launch stopped partway' })).toHaveCount(0);
  await page.goto(operation);
  await page.getByRole('link', { name: 'View private workspace' }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open private workspace' })).toHaveAttribute('href', 'https://staged-fixture-site.up.railway.app');
  const workspaceUrl = page.url();
  const completed = process.env.PLAYWRIGHT_WORKSPACE_SETUP_COMPLETE === '1';
  const packageLabel = await page.getByRole('definition').filter({ hasText: /^Platfolio (?:build |\d)/ }).innerText();
  if (completed) {
    await expect(page.getByRole('heading', { name: 'First sign-in complete' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show temporary password' })).toHaveCount(0);
    expect(packageLabel).toBe('Platfolio 1.2.3');
  }
  await expect(page.locator('main')).not.toContainText(/spoke-[a-f0-9]{40}-[a-f0-9]{64}/);
  await page.goto(origin + '/dashboard');
  const workspaceRow = page.getByRole('listitem').filter({ has: page.getByRole('link', { name, exact: true }) });
  await expect(workspaceRow.getByRole('link', { name: 'Open workspace' })).toHaveAttribute('href', 'https://staged-fixture-site.up.railway.app');
  await workspaceRow.getByRole('link', { name, exact: true }).click();
  await expect(page).toHaveURL(workspaceUrl);
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link').click();
  await openSection(page, 'Team', 'Connections');
  await page.getByRole('link', { name: 'Local rehearsal' }).click();
  await expect(page.getByRole('heading', { name: 'Local rehearsal' })).toBeVisible();
  await expect(page.getByText('local-workspace', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View workspace' })).toBeVisible();
  const connection = page.url();
  await page.getByRole('button', { name: 'Reconnect Local rehearsal' }).click();
  await page.getByRole('link', { name: 'Authorize local workspace' }).click();
  await expect(page).toHaveURL(connection);
  await expect(page.getByText('local-workspace', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Review disconnection' }).click();
  await expect(page.getByRole('heading', { name: 'Review Railway disconnection' })).toBeVisible();
  await expect(page.getByText('Private workspace: ' + name, { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Cancel', exact: true }).click();
  await expect(page).toHaveURL(connection);
  await expect(page.getByText(/Verified connection for/)).toBeVisible();
  await page.getByRole('button', { name: 'Review disconnection' }).click();
  await page.getByRole('button', { name: 'Disconnect Railway' }).click();
  await expect(page.getByRole('heading', { name: 'Railway disconnected' })).toBeVisible();
  await expect(page.getByText('Hub connection removed', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Railway disconnected' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to connection', exact: true }).click();
  await expect(page).toHaveURL(connection);
  await expect(page.getByText(/Revoked connection for/)).toBeVisible();
  await page.getByRole('link', { name: 'View workspace' }).click();
  await expect(page).toHaveURL(workspaceUrl);
  await expect(page.getByRole('definition').filter({ hasText: /^Platfolio (?:build |\d)/ })).toHaveText(packageLabel);
});

test('a private workspace update reviews both pins and keeps the original workspace address', async ({ page }, info) => {
  test.skip(process.env.PLAYWRIGHT_WORKSPACE_FIXTURE !== 'update', 'Uses the next installer candidate and the saved fixture launch.');
  await signIn(page, 'adrian');
  await page.goto(origin + '/dashboard/teams/p3-' + info.project.name);
  await page.getByRole('link', { name: /^fixture-workspace-/ }).click();
  const workspace = page.url();
  const previous = await page.locator('input[name=expected]').inputValue();
  const proposed = await page.locator('input[name=proposed]').inputValue();
  await page.getByRole('button', { name: 'Review update' }).click();
  await page.getByRole('button', { name: 'Reconnect Railway' }).click();
  await page.getByRole('link', { name: 'Authorize local workspace' }).click();
  await expect(page).toHaveURL(workspace);
  await page.getByRole('button', { name: 'Review update' }).click();
  await expect(page.getByRole('heading', { name: 'Review workspace update' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Installed package' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Proposed package' })).toBeVisible();
  await expect(page.locator('main')).toContainText('sha256:' + previous.split('-')[2]);
  await expect(page.locator('main')).toContainText(proposed.split('-')[1]!);
  await page.getByRole('button', { name: 'Approve and update' }).click();
  await expect(page.getByRole('button', { name: 'Resume update' })).toBeVisible();
  const operation = page.url();
  const observer = await page.context().newPage();
  try {
    await observer.goto(operation);
    await expect(observer.getByRole('button', { name: 'Resume update' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume update' }).click();
    await observer.bringToFront();
    await expect(observer.getByText('Applying the approved package', { exact: true })).toBeVisible();
    await observer.screenshot({ path: info.outputPath('workspace-update-applying.png'), fullPage: true });
    const progress = observer.getByRole('list', { name: 'Update progress' });
    await expect(progress.getByRole('listitem').filter({ hasText: 'Verify site, API, and private role' })).toContainText('Verifying');
    await expect(observer.getByRole('heading', { name: 'Verify the updated workspace' })).toBeVisible();
    await expect(progress.getByRole('listitem')).toHaveCount(4);
    await expect(progress.getByRole('listitem').last()).toContainText('Needs owner check');
    const reference = new URL(operation).pathname.split('/').at(-1)!.slice(0, 8);
    await expect(observer.getByText('Operation ' + reference, { exact: true })).toBeVisible();
    const next = observer.getByRole('link', { name: /^Verify in fixture-workspace-/ });
    const back = observer.getByRole('link', { name: 'Back to workspace record' });
    await expect(next).toHaveAttribute('href', 'https://staged-fixture-site.up.railway.app');
    const action = (await next.boundingBox())!;
    const returnLink = (await back.boundingBox())!;
    if (info.project.name.startsWith('compact')) {
      expect(returnLink.y).toBeGreaterThanOrEqual(action.y + action.height);
      expect(returnLink.x).toBe(action.x);
    } else {
      expect(returnLink.x).toBeGreaterThanOrEqual(action.x + action.width);
      await expect(observer.getByRole('link', { name: 'Overview', exact: true }).locator('svg')).toBeVisible();
    }
    await expect.poll(() => observer.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
    await observer.screenshot({ path: info.outputPath('workspace-update-verified.png'), fullPage: true });
    const serviceDetails = observer.locator('details').filter({ has: observer.getByText('Service deployment details', { exact: true }) });
    await expect(serviceDetails).not.toHaveAttribute('open');
    await serviceDetails.locator('summary').click();
    await expect(serviceDetails.getByRole('list')).toBeVisible();
  } finally { await observer.close(); }
  await page.bringToFront();
  await page.getByRole('link', { name: 'Back to workspace record' }).click();
  await expect(page).toHaveURL(workspace);
  await expect(page.getByRole('definition').filter({ hasText: /^Platfolio build/ })).toHaveText(/Platfolio build b{8}/);
  await expect(page.getByRole('link', { name: 'Update progress' })).toHaveAttribute('href', operation);
  await expect(page.getByRole('link', { name: 'Open private workspace' })).toHaveAttribute('href', 'https://staged-fixture-site.up.railway.app');
});

test('a reviewed workspace removal returns to the saved operation and verifies original project absence', async ({ page }, info) => {
  test.skip(process.env.PLAYWRIGHT_WORKSPACE_FIXTURE !== 'removal', 'Uses the isolated Railway removal fixture.');
  await signIn(page, 'adrian');
  const { destination } = await createTeam(page, 'remove-' + info.project.name + '-' + randomUUID().slice(0, 6));
  await page.getByRole('link', { name: 'Launch private workspace' }).click();
  await page.getByRole('button', { name: 'Connect Railway' }).click();
  await page.getByRole('link', { name: 'Authorize local workspace' }).click();
  const name = 'fixture-removal-' + randomUUID().slice(0, 8);
  await page.getByLabel('Workspace name').fill(name);
  await page.getByRole('button', { name: 'Review launch' }).click();
  await page.getByRole('button', { name: 'Approve and launch' }).click();
  const waitForHeading = (heading: string) => expect.poll(async () => {
    await page.reload();
    return page.getByRole('heading', { name: heading, exact: true }).count();
  }).toBe(1);
  await expect.poll(async () => {
    await page.reload();
    return page.getByRole('button', { name: 'Resume launch' }).count();
  }).toBe(1);
  await page.getByRole('button', { name: 'Resume launch' }).click();
  await waitForHeading('Private workspace ready');
  await page.getByRole('link', { name: 'View private workspace' }).click();
  const workspace = page.url();
  await page.getByRole('button', { name: 'Review workspace removal' }).click();
  await expect(page.getByRole('heading', { name: 'Review workspace removal' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Exact removal target' })).toContainText(name);
  await expect(page.getByText('Separate app projects', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Review apps and backups in ' + name })).toHaveAttribute('href', 'https://staged-fixture-site.up.railway.app');
  const fitsViewport = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await fitsViewport()).toBe(true);
  await page.screenshot({ path: info.outputPath('workspace-removal-review.png'), fullPage: true });
  const confirm = page.getByLabel('Type ' + name + ' to confirm');
  await page.getByLabel('I reviewed the separate app projects.').check();
  await page.getByLabel('I reviewed the backup and handover choices.').check();
  await confirm.fill('another-project');
  const remove = page.getByRole('button', { name: 'Permanently remove ' + name });
  await remove.click();
  await expect(page.getByRole('alert')).toContainText('type the exact Railway project name');
  await page.getByLabel('I reviewed the separate app projects.').check();
  await page.getByLabel('I reviewed the backup and handover choices.').check();
  await confirm.fill(name);
  await page.screenshot({ path: info.outputPath('workspace-removal-confirmation.png'), fullPage: true });
  await remove.click();
  await waitForHeading('Workspace removal awaiting verification');
  await page.screenshot({ path: info.outputPath('workspace-removal-awaiting-verification.png'), fullPage: true });
  const saved = page.url();
  await page.getByRole('button', { name: 'Reconnect Railway' }).click();
  await page.getByRole('link', { name: 'Authorize local workspace' }).click();
  await expect(page).toHaveURL(saved);
  await page.getByRole('button', { name: 'Check removal again' }).click();
  await waitForHeading('Workspace removal verified');
  await expect(page.getByRole('list', { name: 'Removal progress' })).toContainText('Verify the hosting project is gone');
  await expect(page.getByRole('region', { name: 'Removal target' })).toContainText(name);
  expect(await fitsViewport()).toBe(true);
  await page.screenshot({ path: info.outputPath('workspace-removal-verified.png'), fullPage: true });
  await page.getByRole('link', { name: 'View retired workspace' }).click();
  await expect(page).toHaveURL(workspace);
  await expect(page.getByText('Removed', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review workspace removal' })).toHaveCount(0);
  await page.goto(destination);
  await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
});

test('workspace domains use the reviewed hostname and keep DNS and HTTPS checks separate', async ({ page }, info) => {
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
    await expect.poll(async () => {
      await page.reload();
      return page.getByRole('heading', { name: 'Domain check complete' }).count();
    }).toBe(1);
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

test('first sign-in shows the temporary password only inside the owner’s setup session', async ({ page, browser }, info) => {
  test.skip(process.env.PLAYWRIGHT_WORKSPACE_FIXTURE !== 'bootstrap', 'Uses a saved private workspace and the setup fixture.');
  await signIn(page, 'adrian');
  await page.goto(origin + '/dashboard/teams/p3-' + info.project.name);
  await page.getByRole('link', { name: /^fixture-workspace-/ }).click();
  const workspace = page.url();
  await expect(page.getByLabel('Temporary password', { exact: true })).toBeHidden();
  await page.getByLabel('Theme', { exact: true }).click();
  const theme = info.project.name.endsWith('dark') ? 'Light' : 'Dark';
  await page.getByRole('button', { name: theme, exact: true }).click();
  let revealRequests = 0;
  await page.route(workspace, async (route) => {
    if (route.request().method() !== 'POST' || route.request().postData() !== 'action=first-sign-in') return route.continue();
    revealRequests++;
    if (revealRequests === 1) {
      const reply = await route.fetch();
      expect(reply.status()).toBe(200);
      return route.abort('failed');
    }
    if (revealRequests === 2) {
      return route.fulfill({ status: 403, json: { confirm: true, error: 'Confirm your hub sign-in to continue.' } });
    }
    return route.continue();
  });
  await page.getByRole('button', { name: 'Show temporary password' }).click();
  await expect(page.getByRole('alert')).toContainText('The request was interrupted');
  await expect(page).toHaveURL(workspace);
  await expect(page.getByLabel('Temporary password', { exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Show temporary password' }).click();
  await expect(page.locator('#password')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase());
  await expect(page.locator('html')).toHaveCSS('color-scheme', theme.toLowerCase());
  await page.locator('#password').fill('platfolio-dev-only');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(workspace);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('adrian@example.com', { exact: true })).toBeVisible();
  expect(revealRequests).toBe(3);
  const password = page.getByLabel('Temporary password', { exact: true });
  await expect(password).toHaveAttribute('type', 'password');
  expect((await password.inputValue()).length).toBeGreaterThan(30);
  await expect(page.getByRole('link', { name: 'Sign in to private Platfolio' })).toHaveAttribute('href', 'https://staged-fixture-site.up.railway.app/sign-in');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(password).toHaveValue('');
  const anotherSession = await browser.newContext();
  try {
    const second = await anotherSession.newPage();
    await signIn(second, 'adrian');
    await second.goto(workspace);
    await second.getByRole('button', { name: 'Show temporary password' }).click();
    await expect(second.getByRole('alert')).toContainText('original setup browser');
    await expect(second.getByLabel('Temporary password', { exact: true })).toBeHidden();
    // A password response that offers another form must allow its same-origin POST.
    await second.getByRole('button', { name: 'Show temporary password' }).click();
    await expect(second.getByRole('alert')).toContainText('original setup browser');
    await expect(second.getByLabel('Temporary password', { exact: true })).toBeHidden();
  } finally {
    await anotherSession.close();
  }
});

test('a verified invitee sees the named team and explicitly accepts membership', async ({ page, browser }) => {
  await signIn(page, 'adrian');
  const { destination, displayName } = await createTeam(page);
  await openSection(page, 'Team', 'Members');
  await page.getByRole('link', { name: 'Manage invitations' }).click();
  await page.getByLabel('Email address', { exact: true }).fill('hire@example.com');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  const delivered = page.getByRole('listitem').filter({ hasText: 'hire@example.com' });
  await expect(delivered).toContainText('email sent');
  await expect.poll(async () => {
    const result = await fetch(mailpit + '/api/v1/search?' + new URLSearchParams({ query: 'to:hire@example.com' }));
    const inbox = await result.json() as { messages: { Snippet: string }[] };
    return inbox.messages.some(({ Snippet }) => Snippet.includes(displayName));
  }).toBe(true);

  const invitee = await browser.newContext();
  try {
    const incoming = await invitee.newPage();
    await signIn(incoming, 'hire');
    expect((await incoming.goto(destination))?.status()).toBe(404);
    await incoming.goto(origin + '/dashboard');
    await incoming.getByRole('listitem').filter({ hasText: displayName }).getByRole('link', { name: 'Review invitation' }).click();
    await expect(incoming.getByText(displayName, { exact: true })).toBeVisible();
    await incoming.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(incoming).toHaveURL(destination);
    await expect(incoming.getByText('Hub team · Member', { exact: true })).toBeVisible();
  } finally {
    await invitee.close();
  }
});

test('the team profile publishes only fields the owner chose to make public', async ({ page, browser }) => {
  await signIn(page, 'adrian');
  const { destination, displayName } = await createTeam(page);
  const slug = new URL(destination).pathname.split('/').at(-1)!;
  const publicProfile = origin + '/teams/' + slug;
  const outside = await browser.newContext();
  try {
    const reader = await outside.newPage();
    expect((await reader.goto(publicProfile))?.status()).toBe(404);
    await openSection(page, 'Team', 'Settings');
    await page.getByLabel('Description', { exact: true }).fill('A small studio building useful software.');
    await page.getByLabel('Publish team profile').check();
    await page.getByRole('button', { name: 'Save team settings' }).click();
    await expect(page.getByRole('status')).toHaveText('Team settings saved.');
    await reader.goto(publicProfile);
    await expect(reader.getByRole('heading', { level: 1 })).toHaveText(displayName);
    await expect(reader.getByText('A small studio building useful software.')).toBeVisible();
    await expect(reader.getByText('adrian@example.com', { exact: true })).toHaveCount(0);
    await page.getByLabel('Publish team profile').uncheck();
    await page.getByRole('button', { name: 'Save team settings' }).click();
    await expect(page.getByRole('status')).toHaveText('Team settings saved.');
    expect((await reader.goto(publicProfile))?.status()).toBe(404);
  } finally {
    await outside.close();
  }
});

test('switching between owned teams keeps the settings section', async ({ page }) => {
  await signIn(page, 'adrian');
  const first = await createTeam(page);
  await page.goto(origin + '/dashboard');
  const second = await createTeam(page);
  await openSection(page, 'Team', 'Settings');
  await expect(page).toHaveURL(second.destination + '/settings');
  const switcher = page.locator('.workspace-switcher summary');
  const compact = !await switcher.isVisible();
  await (compact ? page.getByLabel('Menu', { exact: true }) : switcher).click();
  await page.getByRole('navigation', { name: compact ? 'Menu destinations' : 'Switch team' })
    .getByRole('link', { name: first.displayName, exact: true }).click();
  await expect(page).toHaveURL(first.destination + '/settings');
  await expect(page.getByLabel('Team name', { exact: true })).toHaveValue(first.displayName);
});
