import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect, type Page, type TestInfo } from '@playwright/test';
import type { DatabaseAvailability } from '../../../../packages/contracts/src/notification-inbox.ts';
import { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { verifyScopedSearch } from './scoped-search.ts';
import { openSection } from './section-link.ts';
import { captureLayout } from './capture-layout.ts';
import { verifyActivityPagination } from './activity-pagination.ts';
import { starterWebProductionOrigin } from './environment-configuration.ts';

async function seedOverdueEndpointCheck() {
  const { database, teamId } = JSON.parse(process.env.PLAYWRIGHT_SAVED_DISK_FIXTURE!) as { database: string; teamId: string };
  const store = new PostgresStore({ connectionString: database });
  try {
    const app = await store.findAppDraft(teamId, { slug: 'starter-web-oci' });
    assert.ok(app);
    const environment = 'production';
    const current = await store.latestAppDeployment({ teamId, appId: app.id, environment });
    assert.ok(current);
    const id = randomUUID();
    const observedAt = new Date(Date.now() - 300_000).toISOString();
    const digest = 'a'.repeat(64);
    assert.ok(await store.reserveWorkspaceReview({ id, teamId, actorId: current.actorId, requestKey: digest,
      digest, intentDigest: digest, expiresAt: new Date(Date.now() + 60_000).toISOString(),
      document: { kind: 'app-health', appId: app.id, environment, deploymentId: current.id, createdAt: observedAt } }));
    assert.ok(await store.recordAppHealthExecution(id, current.actorId, { observedAt, result: 'verified' }));
    return { database, teamId, appId: app.id, environment, platformKind: app.kind,
      deploymentId: current.id, managedDatabases: current.managedDatabases };
  } finally {
    await store.close();
  }
}

async function verifyDatabaseHealth(page: Page, info: TestInfo, fixture: Awaited<ReturnType<typeof seedOverdueEndpointCheck>>) {
  const { database, managedDatabases, ...scope } = fixture;
  expect(managedDatabases).toEqual([{ name: 'app-db', kind: 'postgres', instanceId: expect.any(String), observedAt: expect.any(String) }]);
  const store = new PostgresStore({ connectionString: database });
  const instanceId = managedDatabases![0]!.instanceId;
  const health = page.getByRole('region', { name: 'Service health' });
  const row = health.getByRole('listitem').filter({ hasText: 'PostgreSQL · app-db' });
  const web = health.getByRole('listitem').filter({ hasText: 'Web service' });
  const states: [DatabaseAvailability['result'], string][] = [['failed', 'Unavailable'], ['unknown', 'Unconfirmed'], ['verified', 'Running']];
  try {
    for (const [result, label] of states) {
      const at = new Date(Date.now() + 1000).toISOString();
      await store.notificationInbox.observe({ ...scope, at, databases: [{ instanceId, result }] });
      await page.reload();
      await expect(row.getByText(label, { exact: true })).toBeVisible();
      await expect(row.locator('time')).toHaveAttribute('datetime', at);
      await expect(web).toContainText('Running the expected image');
      if (result === 'failed') await captureLayout(page, info, 'environment-database-unavailable');
    }
  } finally {
    await store.close();
  }
}

export async function verifyDailyOperations(page: Page, info: TestInfo, receiptUrl: string) {
  const actions = page.getByRole('navigation', { name: 'Deployment actions' });
  const openApp = actions.getByRole('link', { name: 'Open app', exact: true });
  await expect(openApp).toHaveAttribute('href', starterWebProductionOrigin);
  await expect(openApp).toHaveAttribute('target', '_blank');
  const endpoint = (await openApp.getAttribute('href'))!;
  const launchUrl = new URL(endpoint).href;
  await expect(page.getByText('Images verified at deployment.', { exact: true })).toBeVisible();
  const details = page.getByRole('region', { name: 'Deployment evidence' });
  await expect(details.locator('dt')).toHaveText(['Environment', 'Applied pin', 'Acquisition', 'Railway target', 'Observation']);
  await expect(details.getByText('Local Railway fixture / starter-web-oci', { exact: true })).toBeVisible();
  const deployment = page.url();
  await page.context().route(launchUrl, route => route.fulfill({ status: 200, body: 'Starter Web production fixture' }));
  const [application] = await Promise.all([page.context().waitForEvent('page'), openApp.click()]);
  try {
    await expect(application).toHaveURL(launchUrl);
    await expect(page).toHaveURL(deployment);
    expect(await application.evaluate(() => window.opener === null)).toBe(true);
  } finally {
    await application.close();
    await page.context().unroute(launchUrl);
  }
  await details.getByRole('link', { name: 'View acquisition', exact: true }).click();
  await expect(page).toHaveURL(receiptUrl);
  await expect(page.getByRole('heading', { name: 'Starter Web OCI 0.1.0', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(deployment);
  const service = page.getByRole('list', { name: 'Service checks' }).getByRole('listitem')
    .filter({ has: page.getByText('web', { exact: true }) });
  await expect(service).toContainText('Verified');
  const options = page.locator('summary').filter({ hasText: 'Deployment options' });
  await expect(actions.getByRole('link')).toHaveCount(3);
  await expect(actions.getByRole('link', { name: 'Open environment', exact: true })).toBeVisible();
  await expect(actions.getByRole('link', { name: 'Back to apps', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review cold redeploy' })).toBeHidden();
  await options.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Review cold redeploy' })).toBeVisible();
  await page.keyboard.press('Enter');
  await captureLayout(page, info, 'deployment-verified-app-link');
  await verifyScopedSearch(page, info);
  const currentDeployment = page.url();
  const currentPath = new URL(currentDeployment).pathname;
  const deploymentLink = (name: string, withReturn = false) => page.getByRole('link', { name, exact: true }).and(
    page.locator(withReturn ? `a[href^="${currentPath}?"]` : `a[href="${currentPath}"]`));
  await page.getByRole('link', { name: 'Back to apps' }).click();
  await page.getByRole('link', { name: 'Starter Web OCI', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Starter Web OCI', exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('app-overview-wide-light.jpg'), fullPage: true });
  await page.getByRole('link', { name: 'Production', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Starter Web OCI · Production' })).toBeVisible();
  await expect(page.getByText('Healthy', { exact: true })).toBeVisible();
  const applied = page.getByRole('region', { name: 'Applied revision' });
  await expect(applied.getByRole('link', { name: '0.1.0', exact: true })).toHaveAttribute('href', new URL(receiptUrl).pathname);
  await expect(page.getByRole('link', { name: 'Open app', exact: true })).toHaveAttribute('href', endpoint);
  const health = page.getByRole('region', { name: 'Service health' });
  const webService = health.getByRole('listitem').filter({ hasText: 'Web service' });
  await expect(webService).toContainText('Railway · Running the expected image');
  await expect(webService.locator('time')).toBeVisible();
  await expect(health.getByRole('listitem').filter({ hasText: 'Web availability' })).toContainText('Awaiting check');
  const hosting = page.getByRole('region', { name: 'Hosting and evidence' });
  await expect(hosting).toContainText('Local Railway fixture / starter-web-oci');
  await expect(hosting).toContainText('Applied pin');
  await expect(hosting.getByRole('link', { name: new URL(endpoint).hostname, exact: true })).toHaveAttribute('href', endpoint);
  const environmentOverview = page.url();
  await verifyDatabaseHealth(page, info, await seedOverdueEndpointCheck());
  await page.reload();
  const warning = page.getByRole('region', { name: 'Environment health' });
  await expect(page.getByText('Health unconfirmed', { exact: true })).toBeVisible();
  await expect(warning).toContainText('The last endpoint check has expired.');
  await expect(warning).toContainText('Last checked');
  await expect(health.getByRole('listitem').filter({ hasText: 'Web availability' })).toContainText('Check overdue');
  await expect(webService).toContainText('Running the expected image');
  await expect(hosting).toContainText('Applied pin');
  await captureLayout(page, info, 'environment-health-overdue');
  await page.getByRole('button', { name: 'Check health', exact: true }).click();
  const checkResult = page.getByRole('heading', { name: /Endpoint health (unconfirmed|check failed)/ });
  await expect(checkResult).toBeVisible();
  const endpointFailed = (await checkResult.textContent())?.includes('check failed');
  await captureLayout(page, info, 'environment-health-check');
  await page.getByRole('link', { name: 'Back to environment' }).click();
  await expect(page).toHaveURL(environmentOverview);
  await expect(health).toContainText('Web availability');
  await expect(hosting).toContainText('Applied pin');
  if (endpointFailed) {
    await expect(page.getByText('Unavailable', { exact: true })).toBeVisible();
    await expect(warning.getByRole('heading', { name: 'Web endpoint unavailable' })).toBeVisible();
    await expect(webService).toContainText('Running the expected image');
    await captureLayout(page, info, 'environment-endpoint-unavailable');
  }
  await page.goto('/dashboard');
  const recent = page.getByRole('region', { name: 'Recently opened' });
  const destination = recent.getByRole('link', { name: /open starter web oci.*production/i });
  await expect(recent).toContainText('Production');
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 920 });
  const name = await recent.getByText('Starter Web OCI', { exact: true }).boundingBox();
  const action = await destination.boundingBox();
  expect(action!.x).toBeGreaterThan(name!.x + name!.width);
  await page.setViewportSize(viewport);
  await captureLayout(page, info, 'private-dashboard-recent-environment');
  await destination.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(environmentOverview);
  await page.getByRole('link', { name: 'View deployment' }).click();
  await expect(page).toHaveURL(currentDeployment);
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Production' }).click();
  await expect(page).toHaveURL(environmentOverview);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => localStorage.setItem('platfolio.theme', 'dark'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.screenshot({ path: info.outputPath('environment-overview-compact-dark.jpg'), fullPage: true });
  await page.getByRole('link', { name: 'Deployment history', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Deployments', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Recent deployments' })).toContainText('Applied deployment');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const deploymentHistory = page.url();
  await deploymentLink('View deployment').click();
  await expect(page).toHaveURL(currentDeployment);
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Deployments' }).click();
  await expect(page).toHaveURL(deploymentHistory);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSection(page, 'Team', 'Deployments');
  const allDeployments = page.url();
  const appFilter = page.getByRole('combobox', { name: 'App', exact: true });
  const environmentFilter = page.getByRole('combobox', { name: 'Environment', exact: true });
  const resetFilters = page.getByRole('link', { name: 'Clear filters', exact: true });
  await expect(appFilter).toBeVisible();
  await expect(resetFilters).toHaveCount(0);
  await appFilter.selectOption({ label: 'Starter Web OCI' });
  await expect(page).toHaveURL(/\/deployments\?appId=/);
  await environmentFilter.selectOption('staging');
  await expect(page.getByRole('heading', { name: 'No deployments match these filters' })).toBeVisible();
  await expect(page.getByText('0 deployments shown')).toBeVisible();
  await captureLayout(page, info, 'team-deployments-no-match');
  await page.getByRole('link', { name: 'Clear deployment filters', exact: true }).click();
  await expect(page).toHaveURL(allDeployments);
  await expect(appFilter).toHaveValue('');
  await expect(environmentFilter).toHaveValue('');
  await appFilter.selectOption({ label: 'Starter Web OCI' });
  await expect(page).toHaveURL(/\/deployments\?appId=/);
  await environmentFilter.selectOption('production');
  await expect(page).toHaveURL(/[?&]environment=production/);
  const filteredDeployments = page.url();
  await expect(page.getByRole('table', { name: 'Team deployments' })).toBeVisible();
  await captureLayout(page, info, 'team-deployments-filtered');
  await resetFilters.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(allDeployments);
  await expect(environmentFilter).toHaveValue('');
  await page.goBack();
  await expect(page).toHaveURL(filteredDeployments);
  await deploymentLink('View evidence', true).click();
  await expect(page.getByRole('heading', { name: 'Deployment complete' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Deployments' }).click();
  await expect(page).toHaveURL(filteredDeployments);
  await expect(environmentFilter).toHaveValue('production');
  await page.getByRole('link', { name: 'View deployment activity' }).click();
  const activity = page.url();
  await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Activity type' })).toHaveValue('deployment');
  await expect(environmentFilter).toHaveValue('production');
  const rows = page.getByRole('table', { name: 'Team activity' });
  await expect(rows).toContainText('Starter Web OCI · Production');
  await expect(rows).toContainText('Deployment requested');
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.screenshot({ path: info.outputPath('team-activity-compact.jpg'), fullPage: true });
  await deploymentLink('Redeploy verified', true).click();
  await expect(page.getByRole('heading', { name: 'Deployment complete' })).toBeVisible();
  await page.getByRole('link', { name: 'Return to activity', exact: true }).click();
  await expect(page).toHaveURL(activity);
  await page.getByRole('link', { name: 'Return to deployments', exact: true }).click();
  await expect(page).toHaveURL(filteredDeployments);
  await page.setViewportSize({ width: 1440, height: 900 });
  await deploymentLink('View evidence', true).click();
  const evidence = page.url();
  await verifyActivityPagination(page, activity);
  await page.goto(evidence);
}
