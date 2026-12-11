import { copyFile, readFile, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';

test.skip(process.env.PLAYWRIGHT_SPOKE_RECOVERY_FIXTURE !== '1', 'Requires the recovered Compose workspace');

test('the existing local owner signs in to the restored workspace at its rehearsal address', async ({ page }, info) => {
  const site = process.env.PLAYWRIGHT_BASE_URL!;
  const path = '/dashboard/teams/workspace/apps/starter-web-oci/environments/staging';
  await page.goto(site + path);
  await page.locator('#username').fill('owner@fixture.test');
  await page.locator('#password').fill('fixture-permanent-owner-password-9876543210');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(site + path);
  await expect(page.getByRole('heading', { name: 'Starter Web OCI · Staging', exact: true })).toBeVisible();
  await captureLayout(page, info, 'recovered-workspace');
  const pin = await readFile(process.env.PLAYWRIGHT_RECOVERY_PIN_FILE!, 'utf8');
  expect(pin).toMatch(/^sha256:[a-f0-9]{64}$/);
  const evidence = page.getByRole('region', { name: 'Hosting and evidence' });
  await evidence.locator('summary').click();
  await expect(evidence.locator('code')).toHaveText(pin);

  await page.getByLabel('Account menu', { exact: true }).click();
  await page.getByRole('group', { name: 'Installation' }).getByRole('link', { name: 'Administration', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mail relay' })).toBeVisible();
  await page.getByRole('link', { name: 'View recovery', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Backup and recovery' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Backup coverage' })).toBeVisible();
  await expect(page.getByText('Application projects and external storage need their own recovery points.')).toBeVisible();
  await expect(page.getByText('Every 30 minutes', { exact: true })).toBeVisible();
  await expect(page.getByText('7 days', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'workspace-backup-coverage');
  await page.getByRole('link', { name: 'Review point' }).click();
  await expect(page.getByRole('heading', { name: 'Backup record' })).toBeVisible();
  await expect(page.getByText('Verified copy', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'workspace-backup-point');
  if (process.env.PLAYWRIGHT_HANDOFF_ORIGIN) {
    await page.getByRole('button', { name: 'Review workspace restore' }).click();
    await expect(page.getByRole('heading', { name: 'Review workspace restore' })).toBeVisible();
    await expect(page.getByText(process.env.PLAYWRIGHT_HANDOFF_PROJECT! + ' · Local Compose', { exact: true })).toBeVisible();
    await captureLayout(page, info, 'workspace-recovery-handoff');
    const opened = page.waitForEvent('popup');
    await page.getByRole('link', { name: 'Open owner recovery runner' }).click();
    const runner = await opened;
    try {
      await expect(runner).toHaveURL(process.env.PLAYWRIGHT_HANDOFF_ORIGIN! + '/');
      await runner.getByLabel('Owner recovery code').fill(process.env.PLAYWRIGHT_HANDOFF_CODE!);
      await runner.getByRole('button', { name: 'Verify as workspace owner' }).click();
      await expect(runner).toHaveURL(/\/points\/[0-9a-f-]+$/);
      await runner.getByRole('button', { name: 'Review workspace restore' }).click();
      await expect(runner.getByRole('heading', { name: 'Exact runtime images' })).toBeVisible({ timeout: 30_000 });
      await expect(runner.getByRole('button', { name: 'Restore workspace storage' })).toBeVisible();
    } finally { await runner.close(); }
    await page.getByRole('link', { name: 'Back to restore point', exact: true }).click();
  }
  await page.getByRole('link', { name: 'Open owner recovery instructions' }).click();
  await expect(page.getByRole('heading', { name: 'Owner recovery instructions' })).toBeVisible();
  const saved = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Save recovery instructions' }).click();
  const instructions = await saved;
  expect(instructions.suggestedFilename()).toBe('platfolio-owner-recovery.txt');
  const text = await readFile((await instructions.path())!, 'utf8');
  expect(text).toContain('Check sign-in, Vault and a retained image pull');
  await captureLayout(page, info, 'workspace-recovery-instructions');

  const policyDirectory = join(dirname(process.env.PLAYWRIGHT_RECOVERY_PIN_FILE!), 'recovery-policy');
  await rename(policyDirectory, policyDirectory + '.offline');
  try {
    await page.getByRole('link', { name: 'Back to backup and recovery' }).click();
    await expect(page.getByRole('status')).toContainText('The last verified restore point is still available.');
    await expect(page.getByRole('link', { name: 'Review point' })).toBeVisible();
    await captureLayout(page, info, 'workspace-recovery-policy-unavailable');
    await page.goto(site + '/dashboard');
    await expect(page.getByRole('status', { name: 'Backup policy unavailable' })).toBeVisible();
  } finally { await rename(policyDirectory + '.offline', policyDirectory); }

  const inventory = process.env.PLAYWRIGHT_BACKUP_INVENTORY!;
  const overdue = process.env.PLAYWRIGHT_OVERDUE_BACKUP_INVENTORY!;
  await page.reload();
  await expect(page.getByRole('status', { name: 'Backup policy unavailable' })).toHaveCount(0);
  await rename(inventory, inventory + '.current');
  try {
    await page.reload();
    await expect(page.getByRole('status', { name: 'Workspace backup storage could not be verified' })).toBeVisible();
    await copyFile(overdue, inventory);
    await page.reload();
    const notice = page.getByRole('status', { name: 'Workspace backup overdue' });
    await expect(notice).toContainText('The last verified restore point is still available.');
    await captureLayout(page, info, 'workspace-dashboard-backup-overdue');
    await notice.getByRole('link', { name: 'Review backups' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(site + '/dashboard/administration/recovery');
    await expect(notice).toBeVisible();
    await expect(page.getByRole('link', { name: 'Review point' })).toBeVisible();
  } finally { await rename(inventory + '.current', inventory); }
  await page.goto(site + '/dashboard');
  await expect(page.getByRole('status', { name: 'Workspace backup overdue' })).toHaveCount(0);
});
