import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';

export async function verifyPermanentRemoval(page: Page, info: TestInfo, lifecycle: string) {
  const staging = lifecycle.replace(/\/lifecycle(?:\?.*)?$/, '');
  await page.goto(staging);
  await page.goto('/dashboard');
  const recent = page.getByRole('region', { name: 'Recently opened' });
  await expect(recent.getByRole('link', { name: /open starter web oci.*staging/i })).toBeVisible();
  const waitForHeading = (name: string) => expect(page.getByRole('heading', { level: 1, name: name, exact: true })).toBeVisible({ timeout: 45_000 });
  await page.goto(lifecycle);
  await page.getByRole('button', { name: 'Review permanent removal' }).click();
  await expect(page.getByRole('heading', { name: 'Review permanent removal' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Remove', exact: true })).toContainText('/var/lib/postgresql/data');
  await expect(page.getByRole('region', { name: 'Retain' })).toContainText('Other environments');
  await expect(page.getByRole('heading', { name: 'Confirm permanent removal' })).toBeVisible();
  await captureLayout(page, info, 'app-removal-review');
  const confirmation = page.getByLabel('Type starter-web-oci/staging to confirm');
  await confirmation.fill('starter-web-oci/production');
  const remove = page.getByRole('button', { name: 'Permanently remove staging' });
  await remove.click();
  await expect(page.getByRole('alert')).toContainText('Enter the exact app and environment');
  await confirmation.fill('starter-web-oci/staging');
  await remove.click();
  await waitForHeading('Removal awaiting verification');
  await expect(page.getByRole('list', { name: 'Removal progress' })).toContainText('Railway deletion hold');
  await expect(page.getByText('Railway is holding 1 disk for deletion.')).toBeVisible();
  await expect(page.getByText('Review permanent project removal')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Removal target' })).toContainText('Staging');
  await expect(page.getByRole('button', { name: 'Reconnect Railway' })).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Removal evidence' })).toContainText('Volumes pending deletion 1');
  await captureLayout(page, info, 'app-removal-pending');

  const volumes = JSON.parse(await readFile(process.env.PLAYWRIGHT_RAILWAY_VOLUME_FILE!, 'utf8')) as
    { pendingDeletion?: boolean; environmentId: string }[];
  const pending = volumes.filter(({ pendingDeletion }) => pendingDeletion);
  expect(pending).toHaveLength(1);
  await writeFile(process.env.PLAYWRIGHT_RAILWAY_RECOVERY_FILE!, JSON.stringify({
    id: randomUUID(), action: 'confirm-volume-deletion', environmentId: pending[0]!.environmentId,
  }), { mode: 0o600 });
  await page.getByRole('button', { name: 'Check removal again' }).click();
  await waitForHeading('Staging removed');
  await expect(page.getByRole('list', { name: 'Removal progress' })).toContainText('Recorded');
  await expect(page.getByRole('list', { name: 'Removal evidence' })).toContainText('Railway verified the reviewed workloads and volumes are gone');
  const remaining = JSON.parse(await readFile(process.env.PLAYWRIGHT_RAILWAY_VOLUME_FILE!, 'utf8'));
  expect(remaining).toEqual(volumes.filter(({ pendingDeletion }) => !pendingDeletion));
  await captureLayout(page, info, 'app-removal-verified');
  await page.goto(lifecycle);
  await expect(page.getByRole('link', { name: 'View removal evidence' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review permanent removal' })).toHaveCount(0);
  await page.goto('/dashboard');
  await expect(recent.getByRole('link', { name: /open starter web oci.*staging/i })).toHaveCount(0);
  await expect(recent.getByRole('link', { name: /open starter web oci.*production/i })).toBeVisible();
  await page.goto(lifecycle);
}
