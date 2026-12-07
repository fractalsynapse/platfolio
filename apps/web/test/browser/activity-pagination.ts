import assert from 'node:assert/strict';
import { expect, type Page } from '@playwright/test';
import { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { teamActivityAction } from '../../../../packages/contracts/src/team-activity.ts';

export async function verifyActivityPagination(page: Page, activity: string) {
  const { database, teamId } = JSON.parse(process.env.PLAYWRIGHT_SAVED_DISK_FIXTURE!) as { database: string; teamId: string };
  const store = new PostgresStore({ connectionString: database });
  try {
    const app = await store.findAppDraft(teamId, { slug: 'starter-web-oci' });
    assert.ok(app);
    const address = { teamId, appId: app.id, environment: 'production' } as const;
    const deployment = await store.latestAppDeployment(address);
    assert.ok(deployment);
    const audit = { actorKind: 'controller', actorRef: 'platfolio', target: teamId,
      detail: { recordId: deployment.id, appId: app.id, environment: address.environment } } as const;
    for (let index = 0; index < 31; index++) {
      const inserted = await store.appendAudit({ ...audit, action: teamActivityAction('deployment_requested') });
      assert.equal(inserted.ok, true);
    }
    const inserted = await store.appendAudit({ ...audit, action: teamActivityAction('deployment_blocked') });
    assert.equal(inserted.ok, true);
  } finally {
    await store.close();
  }

  await page.goto(activity);
  const table = page.getByRole('table', { name: 'Team activity' });
  await expect(table.getByRole('row').nth(1)).toContainText('Deployment blocked');
  await page.getByRole('link', { name: 'Next page', exact: true }).click();
  await expect(page.getByRole('link', { name: 'First page', exact: true })).toBeVisible();
  await expect(table.getByRole('row').nth(1)).toContainText('Deployment requested');
  const changed = new URL(page.url());
  changed.searchParams.delete('environment');
  const firstPage = new URL(changed);
  firstPage.searchParams.delete('cursor');
  await page.goto(changed.href);
  await expect(page).toHaveURL(firstPage.href);
  await expect(table.getByRole('row').nth(1)).toContainText('Deployment blocked');
  await expect(page.getByRole('combobox', { name: 'Environment' })).toHaveValue('');
}
