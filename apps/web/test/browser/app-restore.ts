import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { PostgresStore } from '../../../../packages/contracts/src/postgres-store.ts';
import { captureLayout } from './capture-layout.ts';

export async function saveAppCheckpoint(page: Page, onRestorePoint = false) {
  const from = page.url();
  if (!onRestorePoint) await page.goto(from.split('/deployments/')[0]! + '/lifecycle');
  await page.getByRole('link', { name: 'Create checkpoint', exact: true }).click();
  await page.getByRole('button', { name: 'Create checkpoint', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Checkpoint verified' })).toBeVisible({ timeout: 25_000 });
  await page.getByRole('link', { name: 'View restore point' }).click();
  await expect(page.getByText('starter-v1', { exact: true })).toBeVisible();
  const point = page.url();
  await page.goto(from);
  return point;
}

export async function verifyCheckpointRestore(page: Page, info: TestInfo, point: string, originalPin: string,
  production?: { currentPin: string; safetyCheckpoint: string }) {
  const fixture = JSON.parse(process.env.PLAYWRIGHT_SAVED_DISK_FIXTURE!) as { database: string };
  const store = new PostgresStore({ connectionString: fixture.database });
  const pointId = new URL(point).searchParams.get('point');
  const checkpoint = await store.appCheckpoints.read(pointId!).finally(() => store.close());
  const backupId = checkpoint?.result?.volumes[0]?.backup?.id;
  expect(backupId).toBeTruthy();
  const hub = process.env.PLAYWRIGHT_MARKETPLACE_HUB!;
  const network = (status: 'online' | 'offline') => page.request.post(hub + '/fixture/recovery-' + status);
  const heading = () => page.getByRole('heading', { level: 1 });
  const capture = (state: string) => captureLayout(page, info, (production ? 'production-' : '') + 'restore-' + state);
  try {
    expect((await network('offline')).status()).toBe(204);
    expect((await page.request.get(hub + '/readyz')).status()).toBe(503);
    await page.goto(point);
    await page.getByRole('button', { name: 'Review checkpoint restore' }).click();
    await expect(heading()).toHaveText('Review checkpoint restore');
    await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
    await expect(page.getByText(originalPin.replace(/^Applied /, ''), { exact: true })).toBeVisible();
    if (production) {
      const backup = new URL(production.safetyCheckpoint);
      await expect(page.getByRole('link', { name: 'View safety checkpoint' })).toHaveAttribute('href', backup.href);
      await expect(page.getByText(production.currentPin.replace(/^Applied /, ''), { exact: true })).toBeVisible();
    }
    await capture('review');
    await page.getByRole('button', { name: 'Approve checkpoint restore' }).click();
    await expect(heading()).toHaveText('Restore needs Railway approval', { timeout: 20_000 });
    const railway = new URL((await page.getByRole('link', { name: 'Open Railway' }).getAttribute('href'))!);
    expect(railway.origin).toBe('https://railway.com');
    const environmentId = railway.searchParams.get('environmentId');
    expect(environmentId).toBeTruthy();
    const event = (action: 'change-data' | 'swap' | 'stop') => writeFile(process.env.PLAYWRIGHT_RAILWAY_RECOVERY_FILE!,
      JSON.stringify({ action, environmentId, id: randomUUID(), ...(action === 'swap' ? { backupId } : {}) }), { mode: 0o600 });
    await capture('waiting');
    await event('change-data');
    await page.getByRole('button', { name: 'Check Railway approval' }).click();
    await expect(heading()).toHaveText('Restore needs Railway approval', { timeout: 20_000 });
    await event('swap');
    await page.getByRole('button', { name: 'Check Railway approval' }).click();
    await expect(page.getByText('Stop app deployments in the selected Railway environment, then check the saved restore again.')).toBeVisible({ timeout: 20_000 });
    await event('stop');
    await page.getByRole('button', { name: 'Check restore again' }).click();
    await expect(heading()).toHaveText('Restore verified', { timeout: 25_000 });
    await expect(page.getByText('Application data and health verified', { exact: true })).toBeVisible();
    await capture('verified');
    await page.getByRole('link', { name: 'View deployment evidence' }).click();
    await page.getByText('Show exact pins').click();
    await expect(page.getByText(originalPin, { exact: true })).toBeVisible();
    if (production) await expect(page.getByText(production.currentPin, { exact: true })).toHaveCount(0);
  } finally {
    expect((await network('online')).status()).toBe(204);
  }
}
