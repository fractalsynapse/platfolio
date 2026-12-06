import { expect, type Page, type TestInfo } from '@playwright/test';

export async function openAcquiredConfiguration(page: Page, info: TestInfo) {
  await expect(page.getByText('Pinned release image')).toBeVisible();
  await page.getByRole('button', { name: 'Configure environment' }).click();
  await expect(page.getByRole('heading', { name: 'Configuration', exact: true })).toBeVisible();
  const variables = page.getByRole('region', { name: 'Variables' });
  await variables.getByRole('link', { name: 'Add variable', exact: true }).click();
  const form = page.getByRole('form', { name: 'Add variable' });
  await form.getByLabel('Variable name').fill('UI_BRAND');
  await form.getByLabel('Value', { exact: true }).fill('Fixture Studio');
  await form.getByRole('button', { name: 'Save variable' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Variable saved for the next deployment.' })).toBeVisible();
  await expect(variables.getByText('Fixture Studio', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('environment-variables-compact-dark.jpg'), fullPage: true });
  await page.reload();
  await expect(variables.getByText('Fixture Studio', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Edit hosting settings' }).click();
}
