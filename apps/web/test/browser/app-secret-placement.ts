import { randomUUID } from 'node:crypto';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';

const secretName = 'SESSION_SIGNING_KEY';

async function placeSecret(page: Page, info: TestInfo, replace: boolean) {
  const formName = (replace ? 'Replace ' : 'Set ') + secretName;
  await page.getByRole('link', { name: formName }).click();
  const form = page.getByRole('form', { name: formName });
  await expect(form).toBeVisible();
  await captureLayout(page, info, replace ? 'environment-rotate-secret' : 'environment-set-secret');
  const secret = randomUUID();
  await form.getByLabel('New secret value').fill(secret);
  const formLocation = new URL(page.url());
  formLocation.hash = '';
  const [submitted] = await Promise.all([
    page.waitForRequest((request) => request.method() === 'POST' && request.url() === formLocation.href),
    form.getByRole('button', { name: replace ? 'Replace secret' : 'Save secret' }).click(),
  ]);
  const encrypted = new URLSearchParams(submitted.postData() ?? '').get('encryptedSecret');
  expect(encrypted?.startsWith('v1.')).toBe(true);
  expect(!(submitted.postData() ?? '').includes(secret)).toBe(true);
  await expect(page.getByRole('status')).toContainText('Secret presence verified.');
  expect(!(await page.content()).includes(secret)).toBe(true);
}

export async function verifyAppSecretPlacement(page: Page, info: TestInfo) {
  await page.getByRole('button', { name: 'Approve and deploy' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\//);
  const configuration = page.getByRole('link', { name: 'Open configuration' });
  await expect(configuration).toBeVisible({ timeout: 45_000 });
  await configuration.click();
  const configurationUrl = page.url();
  const row = page.getByRole('region', { name: 'Secrets' }).getByRole('listitem').filter({ hasText: secretName });
  await expect(row).toContainText('Missing');
  await placeSecret(page, info, false);
  await page.getByRole('button', { name: 'Review apply' }).click();
  await expect(page.getByRole('heading', { name: 'Review production deployment' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve and deploy' }).click();
  await expect(page.getByRole('heading', { name: 'Deployment verified' })).toBeVisible({ timeout: 45_000 });
  const verification = page.getByRole('list', { name: 'Deployment verification' });
  await expect(verification).toContainText(/web · sha256:[a-f0-9]{64}/);
  const pin = (await verification.textContent())?.match(/sha256:[a-f0-9]{64}/)?.[0];
  expect(pin).toBeTruthy();

  await page.goto(configurationUrl);
  await placeSecret(page, info, true);
  await expect(row).toContainText('Deploy to use the new value.');
  await captureLayout(page, info, 'environment-secret-saved');
  await page.goto(configurationUrl);
  await expect(page.getByRole('status')).toContainText('Secret change ready to apply.');
  await page.getByRole('button', { name: 'Review apply' }).click();
  await expect(page.getByRole('heading', { name: 'Review cold redeploy' })).toBeVisible();
  await page.getByRole('button', { name: 'Redeploy the current pin' }).click();
  await expect(page.getByRole('heading', { name: 'Cold redeploy verified' })).toBeVisible({ timeout: 45_000 });
  await expect(verification).toContainText(pin!);
  const result = await page.getByRole('link', { name: 'View deployment evidence' }).getAttribute('href');
  await page.goto(configurationUrl);
  await expect(row).toContainText('Set');
  await expect(row).not.toContainText('Deploy to use the new value.');
  await page.goto(result!);
}
