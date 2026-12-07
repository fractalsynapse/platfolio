import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';

export async function verifyAppCheckpoint(page: Page, info: TestInfo) {
  const deployment = page.url();
  const environment = deployment.split('/deployments/')[0]!;
  await page.goto(environment);
  await page.getByRole('link', { name: 'Lifecycle', exact: true }).click();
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
  await page.goto(deployment);
}
