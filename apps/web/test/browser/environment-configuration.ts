import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';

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
  await verifyConcurrentVariableEdit(page);
  await page.getByRole('link', { name: 'Edit hosting settings' }).click();
}

async function verifyConcurrentVariableEdit(page: Page) {
  const configuration = page.url();
  const editLink = { name: 'Edit UI_BRAND', exact: true };
  const editForm = { name: 'Edit variable', exact: true };
  await page.getByRole('link', editLink).click();
  await page.getByRole('form', editForm).getByLabel('Value', { exact: true }).fill('Earlier draft');

  const concurrent = await page.context().newPage();
  try {
    await concurrent.goto(configuration);
    await concurrent.getByRole('link', editLink).click();
    await concurrent.getByRole('form', editForm).getByLabel('Value', { exact: true }).fill('Concurrent edit');
    await concurrent.getByRole('button', { name: 'Save variable' }).click();
    await expect(concurrent.getByText('Concurrent edit', { exact: true })).toBeVisible();
  } finally {
    await concurrent.close();
  }

  await page.getByRole('button', { name: 'Save variable' }).click();
  await expect(page.getByRole('alert')).toContainText('Configuration changed while you were editing.');
  await expect(page.getByText('Concurrent edit', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save variable' })).toHaveCount(0);

  await page.getByRole('link', { name: 'Review current value' }).click();
  const value = page.getByRole('form', editForm).getByLabel('Value', { exact: true });
  await expect(value).toHaveValue('Concurrent edit');
  await value.fill('Fixture Studio');
  await page.getByRole('button', { name: 'Save variable' }).click();
  await expect(page.getByText('Fixture Studio', { exact: true })).toBeVisible();
}

export async function verifyHeaderLabelReview(page: Page, info: TestInfo) {
  const destination = page.url();
  const app = destination.split('/environments/')[0];
  const configuration = app + '/environments/production/configuration';
  await page.goto(configuration);
  await page.getByRole('link', { name: 'View applied deployment' }).click();
  await page.getByText('Show exact pins').click();
  const applied = await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).innerText();
  await page.goto(configuration);
  await page.getByRole('link', { name: 'App settings' }).click();
  await expect(page.getByRole('heading', { name: 'Display' })).toBeVisible();
  await captureLayout(page, info, 'app-display-settings');
  await page.getByRole('link', { name: 'Edit header label' }).click();
  await page.getByLabel('Public header label').fill('Private Studio');
  await expect(page.getByText('Private Studio', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Review change' }).click();
  await expect(page.getByRole('heading', { name: 'Review header label change' })).toBeVisible();
  const change = page.getByRole('region', { name: 'Proposed setting' });
  await expect(change).toContainText('Fixture Studio');
  await expect(change).toContainText('Private Studio');
  await expect(change).toContainText('Production · web');
  await captureLayout(page, info, 'app-display-review');
  await page.getByRole('button', { name: 'Apply header label to production' }).click();
  await expect.poll(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    return page.getByRole('heading', { level: 1 }).textContent();
  }, { timeout: 45_000 }).toBe('Configuration applied');
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(applied, { exact: true })).toBeVisible();
  await page.goto(destination);
}
