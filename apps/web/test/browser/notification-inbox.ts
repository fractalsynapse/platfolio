import { expect, type Page, type TestInfo } from '@playwright/test';
import { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { captureLayout } from './capture-layout.ts';

export async function verifyNotificationInbox(page: Page, info: TestInfo) {
  const deployment = page.url();
  const fixture = JSON.parse(process.env.PLAYWRIGHT_SAVED_DISK_FIXTURE ?? '{}') as { database: string; teamId: string };
  const store = new PostgresStore({ connectionString: fixture.database, pool: { idleTimeoutMs: 100 } });
  try {
    const app = await store.findAppDraft(fixture.teamId, { slug: 'starter-web-oci' });
    expect(app).toBeDefined();
    const scope = { teamId: fixture.teamId, appId: app!.id, environment: 'production', platformKind: app!.kind };
    const current = await store.latestAppDeployment(scope);
    expect(current?.observed?.length).toBeGreaterThan(0);
    const record = { ...scope, deploymentId: current!.id };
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
    await store.notificationInbox.observe({ ...record, at: new Date(now + 2).toISOString(), passing: true });
    await page.reload();
    await expect(outage).toHaveCount(0);
    await expect(page.getByText('Resolved', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Notification rules' }).click();
    await expect(page.getByRole('heading', { name: 'Notification preferences' })).toBeVisible();
    await page.getByRole('link', { name: 'Open notification inbox' }).click();
    await expect(page.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
    await page.goto('/dashboard');
    await expect(alerts).toHaveCount(0);
    await page.goto(deployment);
  } finally { await store.close(); }
}
