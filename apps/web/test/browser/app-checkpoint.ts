import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';
import { openEnvironmentSection } from './section-link.ts';

export async function verifyAppCheckpoint(page: Page, info: TestInfo) {
  const deployment = page.url();
  const environment = deployment.split('/deployments/')[0]!;
  await page.goto(environment);
  await openEnvironmentSection(page, 'Lifecycle');
  await expect(page.getByRole('heading', { name: 'Lifecycle', exact: true })).toBeVisible();
  await verifyLifecycleEnvironmentPicker(page);
  const coverage = page.getByRole('region', { name: 'Backup coverage' });
  await expect(coverage.getByText('Off', { exact: true })).toBeVisible();
  await expect(coverage.getByText('No verified restore point', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Create checkpoint', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Create checkpoint', exact: true })).toBeVisible();
  await expect(page.getByText('web · assets', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'create-checkpoint');
  await page.getByRole('button', { name: 'Create checkpoint', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Checkpoint verified' })).toBeVisible({ timeout: 25_000 });
  await page.getByRole('link', { name: 'View restore point' }).click();
  await expect(page.getByRole('heading', { name: 'Restore point', exact: true })).toBeVisible();
  await expect(page.getByText('web.assets', { exact: true })).toBeVisible();
  await expect(page.getByText(/verified storage backup.*data recovery check/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review checkpoint restore' })).toHaveCount(0);
  await captureLayout(page, info, 'verified-checkpoint');
  await page.getByRole('link', { name: 'Back to Lifecycle' }).click();
  await expect(page.getByRole('link', { name: 'Review point' })).toHaveCount(1);
  await verifyBackupPolicy(page, info);
  await page.goto(deployment);
}

async function verifyLifecycleEnvironmentPicker(page: Page) {
  const lifecycle = page.url();
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 900 });
  const nav = page.getByRole('navigation', { name: 'Environment navigation' });
  await expect(nav.getByRole('link', { name: 'Lifecycle', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Lifecycle', exact: true })).toHaveAttribute('aria-current', 'page');
  const production = page.getByLabel('Environment: Production', { exact: true });
  await production.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('link', { name: 'Staging', exact: true }).click();
  await expect(page).toHaveURL(lifecycle.replace('/production/lifecycle', '/staging/lifecycle'));
  await page.getByLabel('Environment: Staging', { exact: true }).click();
  await page.getByRole('link', { name: 'Production', exact: true }).click();
  await expect(page).toHaveURL(lifecycle);
  await expect(page.getByRole('heading', { name: 'Lifecycle', exact: true })).toBeVisible();
  await page.setViewportSize(viewport);
}

async function verifyBackupPolicy(page: Page, info: TestInfo) {
  const lifecycle = page.url();
  const backups = lifecycle.split('/apps/')[0] + '/backups';
  await page.getByRole('link', { name: 'Manage backup policy' }).click();
  await expect(page).toHaveURL(backups);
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
  const coverage = page.getByRole('region', { name: 'Backup coverage' });
  const restored = page.getByRole('region', { name: 'Restore points' });
  await expect(coverage.getByText('Daily', { exact: true })).toBeVisible();
  await expect(coverage.getByText('6 days', { exact: true })).toBeVisible();
  await expect(coverage.getByText('web.assets', { exact: true })).toBeVisible();
  const verifiedAt = await restored.locator('time[datetime]').first().getAttribute('datetime');
  await expect(coverage.locator('time')).toHaveAttribute('datetime', verifiedAt!);
  await expect(coverage.getByText(/production/i)).toHaveCount(0);
  await captureLayout(page, info, 'environment-backup-coverage');
}
