import { rm, writeFile } from 'node:fs/promises';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { captureLayout } from './capture-layout.ts';
import { notificationEmail } from './local-mail.ts';

export async function verifyMarketplaceReleaseNotification(page: Page) {
  const listing = page.url();
  await page.getByRole('button', { name: 'Follow platform', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unfollow platform', exact: true })).toBeVisible();
  await page.goto('/dashboard/account/notifications?add=1');
  const editor = page.getByRole('form', { name: 'Add notification rule' });
  await editor.getByRole('combobox', { name: 'Source', exact: true }).selectOption('marketplace_follow');
  await editor.getByRole('combobox', { name: 'Platform', exact: true }).selectOption({ label: 'Starter Web OCI' });
  await editor.getByRole('combobox', { name: 'Email frequency' }).selectOption('immediate');
  await editor.getByRole('button', { name: 'Save rule' }).click();
  await expect(page.getByRole('link', { name: 'Edit New release rule' })).toBeVisible();
  await page.getByRole('link', { name: 'Open notification inbox' }).click();
  await expect(page.getByRole('heading', { name: 'No notifications yet' })).toBeVisible();
  const published = await page.request.post(process.env.PLAYWRIGHT_MARKETPLACE_HUB + '/fixture/publish-release-notification');
  expect(published.status()).toBe(201);
  const { version } = await published.json() as { version: string };
  await page.getByRole('link', { name: 'Unread', exact: true }).click();
  await page.getByLabel('Activity', { exact: true }).selectOption('release_published');
  await expect(page).toHaveURL(/[?&]event=release_published/);
  const notice = page.getByRole('button', { name: `Starter Web OCI ${version} published`, exact: true });
  await expect.poll(async () => {
    await page.reload();
    return notice.count();
  }, { timeout: 20_000 }).toBe(1);
  const email = await notificationEmail('owner@fixture.test', `Platfolio: Starter Web OCI ${version} published`);
  expect(email).toContain(new URL('/dashboard/teams/', listing).href);
  expect(email).toContain('release=');
  const filtered = page.url();
  await notice.click();
  await expect(page).toHaveURL(/\/dashboard\/teams\/[^/]+\/marketplace\?.*release=.*&from=/);
  await expect(page.getByRole('heading', { name: version, exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to notifications' }).click();
  await expect(page).toHaveURL(filtered);
  await expect(page.getByRole('heading', { name: 'You’re caught up' })).toBeVisible();
  await page.getByRole('link', { name: 'Notification rules', exact: true }).click();
  await page.getByRole('link', { name: 'Edit New release rule' }).click();
  await page.getByRole('button', { name: 'Remove rule' }).click();
  await page.goto(listing);
  await page.getByRole('button', { name: 'Unfollow platform', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Follow platform', exact: true })).toBeVisible();
}

export async function verifyNotificationInbox(page: Page, info: TestInfo) {
  const deployment = page.url();
  const fixture = JSON.parse(process.env.PLAYWRIGHT_SAVED_DISK_FIXTURE ?? '{}') as { database: string; teamId: string; outageFile: string };
  const store = new PostgresStore({ connectionString: fixture.database, pool: { idleTimeoutMs: 100 } });
  try {
    const app = await store.findAppDraft(fixture.teamId, { slug: 'starter-web-oci' });
    expect(app).toBeDefined();
    const scope = { teamId: fixture.teamId, appId: app!.id, environment: 'production', platformKind: app!.kind };
    const current = await store.latestAppDeployment(scope);
    expect(current?.observed?.length).toBeGreaterThan(0);
    expect(current?.projectId).toBeTruthy();
    const record = { ...scope, deploymentId: current!.id };
    await page.goto('/dashboard/account/notifications?add=1');
    const editor = page.getByRole('form', { name: 'Add notification rule' });
    await editor.getByRole('combobox', { name: 'Platform', exact: true }).selectOption({ label: 'Starter Web OCI' });
    await editor.getByRole('combobox', { name: 'Environment', exact: true }).selectOption('production');
    await editor.getByRole('combobox', { name: 'Send email to' }).selectOption({ label: 'owner@fixture.test' });
    await editor.getByRole('button', { name: 'Save rule' }).click();
    await expect(page.getByRole('link', { name: 'Edit Outage opened rule' })).toBeVisible();
    // Keep the simulated provider down until the test explicitly observes recovery.
    await writeFile(fixture.outageFile, JSON.stringify({ projectId: current!.projectId, environment: record.environment }));
    const now = Date.now();
    await store.notificationInbox.observe({ ...record, at: new Date(now).toISOString(), passing: false });
    await store.notificationInbox.observe({ ...record, at: new Date(now + 1).toISOString(), passing: false });
    await page.goto('/dashboard');
    const alerts = page.getByRole('region', { name: 'Critical notifications' });
    await expect(alerts.getByText('1 open')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Inbox 1 unread' })).toBeVisible();
    await captureLayout(page, info, 'dashboard-critical-inbox');
    await page.getByRole('link', { name: 'Inbox 1 unread' }).click();
    const outage = page.getByRole('region', { name: 'Needs attention' });
    await expect(outage.getByText('Active outage')).toBeVisible();
    const mail = await notificationEmail('owner@fixture.test', 'Platfolio: Starter Web OCI is unavailable');
    expect(mail).toContain('/apps/starter-web-oci/environments/production');
    await captureLayout(page, info, 'notification-inbox');
    await outage.getByRole('button', { name: /Mark read/ }).click();
    await expect(outage.getByRole('button', { name: /Mark unread/ })).toBeVisible();
    await page.getByRole('link', { name: 'Unread', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'You’re caught up' })).toBeVisible();
    await page.goto('/dashboard');
    await expect(page.getByRole('link', { name: 'Inbox 0 unread' })).toBeVisible();
    await expect(alerts.getByText('1 open')).toBeVisible();
    await page.getByRole('link', { name: 'Notifications', exact: true }).click();
    await page.getByLabel('Activity', { exact: true }).selectOption('incident_opened');
    await expect(page).toHaveURL(/event=incident_opened/);
    await outage.getByRole('button', { name: 'Open environment' }).click();
    await expect(page).toHaveURL(/environments\/production\?from=/);
    await expect(page.getByText('Unavailable', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Back to notifications' }).click();
    await expect(page).toHaveURL(/\/dashboard\/notifications\?event=incident_opened$/);
    await rm(fixture.outageFile, { force: true });
    await store.notificationInbox.observe({ ...record, at: new Date().toISOString(), passing: true });
    await page.reload();
    await expect(outage).toHaveCount(0);
    await expect(page.getByText('Resolved', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Notification rules' }).click();
    await expect(page.getByRole('heading', { name: 'Notification preferences' })).toBeVisible();
    await page.getByRole('link', { name: 'Edit Outage opened rule' }).click();
    await page.getByRole('button', { name: 'Remove rule' }).click();
    await page.getByRole('link', { name: 'Open notification inbox' }).click();
    await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
    await page.goto('/dashboard');
    await expect(alerts).toHaveCount(0);
    await page.goto(deployment);
  } finally {
    await rm(fixture.outageFile, { force: true });
    await store.close();
  }
}
