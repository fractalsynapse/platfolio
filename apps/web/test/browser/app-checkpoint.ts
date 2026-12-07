import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';
import { openEnvironmentSection } from './section-link.ts';

export async function verifyAppCheckpoint(page: Page, info: TestInfo) {
  const deployment = page.url();
  const environment = deployment.split('/deployments/')[0]!;
  await page.goto(environment);
  await openEnvironmentSection(page, 'Lifecycle');
  await expect(page.getByRole('heading', { name: 'Lifecycle', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Create checkpoint', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Create checkpoint', exact: true })).toBeVisible();
  await expect(page.getByText('web · assets', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'create-checkpoint');
  await page.getByRole('button', { name: 'Create checkpoint', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Checkpoint verified' })).toBeVisible({ timeout: 25_000 });
  await page.getByRole('link', { name: 'View restore point' }).click();
  await expect(page.getByRole('heading', { name: 'Restore point', exact: true })).toBeVisible();
  await expect(page.getByText('web.assets', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'verified-checkpoint');
  await page.getByRole('link', { name: 'Back to Lifecycle' }).click();
  await expect(page.getByRole('link', { name: 'Review point' })).toHaveCount(1);
  await verifyBackupPolicy(page, info);
  await page.goto(deployment);
}

async function verifyBackupPolicy(page: Page, info: TestInfo) {
  const lifecycle = page.url();
  const backups = lifecycle.split('/apps/')[0] + '/backups';
  await page.goto(backups);
  await expect(page.getByRole('heading', { name: 'Backups and restore points' })).toBeVisible();
  await page.getByRole('link', { name: 'Edit backup policy' }).click();
  await page.getByLabel('Enable scheduled backups').check();
  await expect(page.getByLabel('Minimum retention (days)')).toHaveValue('6');
  await page.getByRole('button', { name: 'Save backup policy' }).click();
  await expect(page.getByRole('heading', { name: 'Backup policy saved' })).toBeVisible({ timeout: 25_000 });
  await page.getByRole('link', { name: 'Back to backups' }).click();
  await expect(page.getByText(/production · web\.assets/)).toBeVisible();
  await expect(page.getByText('None verified')).toHaveCount(0);
  await captureLayout(page, info, 'team-backups');
  await page.goto(lifecycle);
  await expect(page.getByRole('link', { name: 'Review point' })).toHaveCount(2);
}
