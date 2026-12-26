import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';
import { openSection } from './section-link.ts';
import { saveAppCheckpoint, verifyCheckpointRestore } from './app-restore.ts';
import { verifyRetainedLifecycle } from './retained-lifecycle.ts';
import { verifyPermanentRemoval } from './app-removal.ts';
import { openDeploymentOptions } from './deployment-evidence.ts';
import { verifyServiceDiscoveryScope } from './service-drafts.ts';

export async function verifyAcquiredStaging(page: Page, info: TestInfo) {
  const production = page.url();
  const pin = await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).textContent();
  const productionPoint = process.env.PLAYWRIGHT_APP_REMOVAL === '1' ? undefined : await saveAppCheckpoint(page);
  await openDeploymentOptions(page);
  await page.getByRole('link', { name: 'Open configuration' }).click();
  await page.getByRole('link', { name: 'Back to source' }).click();
  await page.getByRole('checkbox', { name: 'Add a Staging environment' }).check();
  await page.getByRole('button', { name: 'Choose hosting' }).click();
  await page.goto(page.url().replace('/production/configuration', '/staging/configuration'));
  await page.getByLabel('Hosting connection').selectOption('railway');
  await page.getByRole('button', { name: 'Continue to workspace services' }).click();
  await page.getByRole('button', { name: 'Review deployment', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review staging deployment' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve and deploy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Deployment verified', exact: true })).toBeVisible({ timeout: 45_000 });
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  await expect(page).toHaveURL(/\/environments\/staging\/deployments\//);
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(pin!, { exact: true })).toBeVisible();
  await verifyServiceDiscoveryScope(page, production);
  if (process.env.PLAYWRIGHT_APP_REMOVAL === '1') {
    await verifyPermanentRemoval(page, info, page.url().split('/deployments/')[0] + '/lifecycle');
    await page.goto(production);
    await page.getByText('Show exact pins').click();
    await expect(page.getByText(pin!, { exact: true })).toBeVisible();
    return pin!.replace(/^Applied /, '');
  }
  if (process.env.PLAYWRIGHT_REGISTRY_MODE !== 'existing') {
    const lifecycle = page.url().split('/deployments/')[0] + '/lifecycle';
    await verifyRetainedLifecycle(page, info, lifecycle);
  }
  const checkpoint = await saveAppCheckpoint(page);
  await verifyNewerRelease(page, pin!);
  const staging = page.url();
  await verifyProductionPromotion(page, pin!);
  const currentPin = await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).textContent();
  expect(currentPin).not.toEqual(pin);
  await page.goto(productionPoint!);
  await page.getByRole('button', { name: 'Review checkpoint restore' }).click();
  await expect(page.getByRole('alert')).toContainText('currently applied production release');
  const safetyCheckpoint = await saveAppCheckpoint(page, true);
  await verifyCheckpointRestore(page, info, productionPoint!, pin!, { currentPin: currentPin!, safetyCheckpoint });
  await page.goto(staging);
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(currentPin!, { exact: true })).toBeVisible();
  await verifyProductionPromotion(page, pin!);
  await verifyImageRollback(page, info, production, staging, pin!);
  await verifyCheckpointRestore(page, info, checkpoint, pin!);
  await verifySchemaUpgradeReview(page, info, checkpoint);
  await page.goto(production);
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(pin!, { exact: true })).toBeVisible();
  return pin!.replace(/^Applied /, '');
}

async function verifyImageRollback(page: Page, info: TestInfo, previous: string, staging: string, original: string) {
  await page.goto(previous);
  await openDeploymentOptions(page);
  await page.getByRole('button', { name: 'Review image rollback' }).click();
  await expect(page.getByRole('heading', { name: 'Review image rollback' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View previous deployment' })).toHaveAttribute('href', new URL(previous).pathname);
  await expect(page.getByText('Retained digests verified')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  await captureLayout(page, info, 'image-rollback-review');
  await page.getByRole('button', { name: 'Roll back images' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Image rollback verified', exact: true })).toBeVisible({ timeout: 45_000 });
  const progress = page.getByRole('list').filter({ hasText: 'Approval recorded' });
  await expect(progress.getByText('Matched', { exact: true })).toBeVisible();
  await expect(progress.getByText('Verify application health', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View production deployments' })).toHaveAttribute('href',
    new URL(previous).pathname.split('/deployments/')[0] + '/deployments');
  await captureLayout(page, info, 'image-rollback-operation');
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  await expect(page).toHaveURL(/\/environments\/production\/deployments\//);
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(original, { exact: true })).toBeVisible();
  await page.goto(staging);
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(original, { exact: true })).toHaveCount(0);
}

export async function verifyProductionPromotion(page: Page, originalPin: string) {
  const staging = new URL(page.url());
  const stagingHistory = staging.pathname.slice(0, staging.pathname.lastIndexOf('/'));
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Deployments' }).click();
  await expect(page).toHaveURL(new URL(stagingHistory, staging).href);
  await page.getByRole('link', { name: 'View deployment', exact: true }).and(page.locator(`a[href="${staging.pathname}"]`)).click();
  await page.getByText('Show exact pins').click();
  const candidatePin = await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).textContent();
  await page.getByRole('button', { name: 'Review production promotion' }).click();
  await expect(page.getByRole('heading', { name: 'Review production promotion' })).toBeVisible();
  const stagingReturn = staging.pathname + '?' + new URLSearchParams({ from: stagingHistory });
  await expect(page.getByRole('link', { name: 'View verified staging deployment' })).toHaveAttribute('href', stagingReturn);
  await expect(page.getByRole('link', { name: 'View previous production deployment' })).toBeVisible();
  await expect(page.getByText(originalPin.replace(/^Applied /, ''), { exact: true })).toBeVisible();
  await expect(page.getByText(candidatePin!.replace(/^Applied /, ''), { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve production promotion' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Production promotion verified' })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('link', { name: 'Return to deployments' })).toHaveAttribute('href', stagingHistory);
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  await expect(page).toHaveURL(/\/environments\/production\/deployments\//);
  const production = new URL(page.url());
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Deployments' })).toHaveAttribute('href', stagingHistory);
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(candidatePin!, { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Deployments' }).click();
  await expect(page).toHaveURL(new URL(stagingHistory, staging).href);
  await page.goto(production.pathname);
  await page.getByText('Show exact pins').click();
}

async function verifyNewerRelease(page: Page, originalPin: string) {
  const staging = page.url();
  const acquisition = page.getByRole('link', { name: 'View acquisition', exact: true });
  const originalReceipt = await acquisition.getAttribute('href');
  expect(originalReceipt).toBeTruthy();
  await openSection(page, 'Team', 'Marketplace');
  await page.getByRole('link', { name: 'Starter Web OCI', exact: true }).click();
  await page.getByRole('link', { name: 'Select release 0.1.1', exact: true }).click();
  await page.getByRole('button', { name: 'Acquire release' }).click();
  const receipt = page.url();
  await expect(page.getByText('Pulls from upstream', { exact: true })).toBeVisible();
  const candidate = 'fixture-oci-starter-web-0.1.1';
  const requestReview = async () => {
    await page.goto(staging);
    await page.getByLabel('Candidate release').selectOption(candidate);
    await page.getByRole('button', { name: 'Review staging update' }).click();
    await expect(page.getByRole('heading', { name: 'Review staging deployment' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to deployment' })).toHaveAttribute('href', new URL(staging).pathname);
  };
  await requestReview();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toContainText('Sync the acquired release');
  await expect(page.getByRole('button', { name: 'Approve staging update' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Open release 0.1.1 acquisition' }).click();
  await expect(page).toHaveURL(receipt);
  await page.getByRole('button', { name: 'Sync to spoke registry' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Release available offline', exact: true })).toBeVisible({ timeout: 20_000 });
  await requestReview();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  await page.getByText('Show exact release pins').click();
  await expect(page.getByText(originalPin.replace(/^Applied /, ''), { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => localStorage.setItem('platfolio.theme', 'dark'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Approve staging update' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Staging release verified', exact: true })).toBeVisible({ timeout: 45_000 });
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  await expect(page).toHaveURL(/\/environments\/staging\/deployments\//);
  await expect(page.getByText(candidate, { exact: true }).first()).toBeVisible();
  await expect(acquisition).toHaveAttribute('href', new URL(receipt).pathname);
  const staged = page.url();
  await page.goto(staging);
  await expect(acquisition).toHaveAttribute('href', originalReceipt!);
  await page.goto(staged);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => localStorage.setItem('platfolio.theme', 'light'));
}

async function verifySchemaUpgradeReview(page: Page, info: TestInfo, checkpoint: string) {
  const current = page.url();
  const hub = process.env.PLAYWRIGHT_MARKETPLACE_HUB!;
  expect((await page.request.post(hub + '/fixture/publish-schema-upgrade')).status()).toBe(201);
  await openSection(page, 'Team', 'Marketplace');
  await page.getByRole('link', { name: 'Starter Web OCI', exact: true }).click();
  await page.getByRole('link', { name: 'Select release 0.1.4', exact: true }).click();
  await page.getByRole('button', { name: 'Acquire release' }).click();
  await page.getByRole('button', { name: 'Sync to spoke registry' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Release available offline', exact: true })).toBeVisible({ timeout: 20_000 });
  const tryReview = async (point?: string) => {
    await page.goto(current);
    await page.getByLabel('Candidate release').selectOption('fixture-oci-starter-web-0.1.4');
    if (point) await page.getByLabel('Checkpoint for a schema upgrade').selectOption(point);
    await page.getByRole('button', { name: 'Review staging update' }).click();
  };
  await tryReview();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toContainText('Select the verified checkpoint');
  await expect(page.getByRole('link', { name: 'Open Lifecycle' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve staging update' })).toHaveCount(0);
  await tryReview(new URL(checkpoint).searchParams.get('point')!);
  await expect(page.getByRole('heading', { level: 1, name: 'Review staging schema upgrade' })).toBeVisible();
  const evidence = page.getByRole('region', { name: 'Database schema and checkpoint' });
  await expect(evidence.getByText('starter-v1', { exact: true })).toBeVisible();
  await expect(evidence.getByText('starter-v2', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Approve schema upgrade' })).toBeVisible();
  await captureLayout(page, info, 'staging-schema-upgrade-review');
}
