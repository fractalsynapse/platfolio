import { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { customSpokePackageFixture } from '../../../api/test/fixtures/custom-spoke-package.ts';
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createTeam, signIn } from './team-fixture-sign-in.ts';

test.use({ ignoreHTTPSErrors: true });

test('a custom installer shows its plugins and resumes the selected release', async ({ page }) => {
  test.skip(process.env.PLAYWRIGHT_WORKSPACE_FIXTURE !== 'custom', 'Uses the custom package catalog in the local workspace fixture.');
  test.setTimeout(90_000);
  const connectionString = process.env.PLATFOLIO_DB_URL;
  const schema = process.env.PLATFOLIO_DB_SCHEMA;
  if (!connectionString || new URL(connectionString).hostname !== '127.0.0.1' || !schema?.startsWith('platfolio_p3_')) {
    throw new Error('Use the disposable local workspace database');
  }
  const slug = 'cp-' + randomUUID().slice(0, 7);
  const first = customSpokePackageFixture(1);
  const next = customSpokePackageFixture(2);
  await signIn(page, 'adrian');
  const { destination } = await createTeam(page, slug);
  const store = new PostgresStore({ connectionString, schema });
  try {
    const team = (await store.listTeams()).find(({ name }) => name === slug);
    expect(team).toBeDefined();
    for (const { release, admission } of [first, next]) {
      expect(await store.spokePackages.admit(team!.id, release.id, 'browser-fixture', admission)).toBe(true);
    }
  } finally { await store.close(); }
  await page.getByRole('link', { name: 'Launch private workspace' }).click();
  await page.getByRole('button', { name: 'Connect Railway' }).click();
  await page.getByRole('link', { name: 'Authorize local workspace' }).click();
  await expect(page).toHaveURL(destination + '/spokes/new');
  await page.getByLabel('Workspace name').fill('spoke-' + randomUUID().slice(0, 7));
  await page.getByLabel('Installer').selectOption({ label: 'Workspace observer 1.1.0' });
  await page.getByRole('button', { name: 'Review launch' }).click();
  await expect(page.getByRole('heading', { name: 'Review launch' })).toBeVisible();
  await expect(page.getByText(/fixture-observer/)).toBeVisible();
  await page.getByRole('button', { name: 'Approve and launch' }).click();
  await expect(page.getByRole('button', { name: 'Resume launch' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/fixture-observer/)).toBeVisible();
  const launch = page.url();
  await page.getByRole('button', { name: 'Resume launch' }).click();
  const viewWorkspace = page.getByRole('link', { name: 'View private workspace' });
  await expect(viewWorkspace).toBeVisible({ timeout: 30_000 });
  await viewWorkspace.click();
  const workspace = page.url();
  await page.getByLabel('Installer').selectOption({ label: 'Workspace observer 1.2.0' });
  await page.getByRole('button', { name: 'Review update' }).click();
  await expect(page.getByRole('heading', { name: 'Review workspace update' })).toBeVisible();
  await expect(page.getByText(/fixture-observer/)).toBeVisible();
  await page.getByRole('button', { name: 'Approve and update' }).click();
  await expect(page.getByRole('button', { name: 'Resume update' })).toBeVisible({ timeout: 30_000 });
  expect(page.url()).not.toBe(launch);
  await page.getByRole('button', { name: 'Resume update' }).click();
  await expect(page.getByRole('heading', { name: 'Verify the updated workspace' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('link', { name: 'Back to workspace record' }).click();
  await expect(page).toHaveURL(workspace);
  await expect(page.getByRole('definition').filter({ hasText: 'Workspace observer 1.2.0' })).toBeVisible();
});
