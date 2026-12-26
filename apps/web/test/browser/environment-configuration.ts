import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';
import { openEnvironmentSection } from './section-link.ts';

export const starterWebProductionOrigin = 'https://platfolio-workspace-starter-web-oci-production.up.railway.app';

export async function openAcquiredConfiguration(page: Page, info: TestInfo) {
  await page.getByRole('button', { name: 'Choose hosting' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'App and target', exact: true })).toBeVisible();
  const configuration = new URL(page.url());
  configuration.search = '';
  await page.goto(configuration.href);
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
  await page.goto(configuration.href + '?hosting=edit');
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
  const previousDeployment = page.url();
  const openApp = page.getByRole('link', { name: 'Open app', exact: true });
  const endpoint = (await openApp.getAttribute('href'))!;
  expect(endpoint).toBe(starterWebProductionOrigin);
  await page.getByText('Show exact pins').click();
  const applied = await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).innerText();
  await page.goto(configuration);
  await verifySavedVariableReview(page, configuration, info);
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
  await expect(page.getByRole('heading', { level: 1, name: 'Configuration applied', exact: true })).toBeVisible({ timeout: 45_000 });
  await expect(openApp).toHaveAttribute('href', endpoint);
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  await expect(openApp).toHaveAttribute('href', endpoint);
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(applied, { exact: true })).toBeVisible();
  await page.goto(previousDeployment);
  await expect(openApp).toHaveCount(0);
  await page.goto(destination);
}

async function verifySavedVariableReview(page: Page, configuration: string, info: TestInfo) {
  const variables = page.getByRole('region', { name: 'Variables' });
  await variables.getByRole('link', { name: 'Edit UI_BRAND' }).click();
  await page.getByRole('form', { name: 'Edit variable' }).getByLabel('Value', { exact: true }).fill('Resume Studio');
  await page.getByRole('button', { name: 'Save variable' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Variable saved for the next deployment.' })).toBeVisible();

  await openEnvironmentSection(page, 'Overview');
  await openEnvironmentSection(page, 'Configuration');
  await expect(page).toHaveURL(configuration);
  await expect(page.getByText('Variable saved for the next deployment.', { exact: true })).toHaveCount(0);
  await expect(variables.getByText('Resume Studio', { exact: true })).toBeVisible();
  await variables.getByRole('link', { name: 'Review apply for UI_BRAND' }).click();
  const review = page.getByRole('form', { name: 'Review saved setting' });
  await expect(review.getByText('UI_BRAND', { exact: true })).toBeVisible();
  await expect(review.getByText('Resume Studio', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'configuration-saved-variable-review');
  await review.getByRole('button', { name: 'Review apply' }).click();
  await expect(page.getByRole('region', { name: 'Proposed setting' })).toContainText('Fixture Studio');
  await expect(page.getByRole('region', { name: 'Proposed setting' })).toContainText('Resume Studio');
}

export async function verifyOpenAppDestination(page: Page) {
  const deployment = page.url();
  const openApp = page.getByRole('link', { name: 'Open app', exact: true });
  const original = (await openApp.getAttribute('href'))!;
  const environment = deployment.split('/deployments/')[0]!;
  const configuration = environment + '/configuration';
  await page.goto(configuration);
  const destination = page.locator('#open-app-destination');
  await expect(destination.getByLabel('Public service')).toHaveValue('web');
  await destination.getByLabel('Path', { exact: true }).fill('/docs');
  const expected = new URL('/docs', original).href;
  await expect(destination.locator('[data-open-app-preview]')).toHaveText(expected);
  await destination.getByRole('button', { name: 'Save destination' }).click();
  await expect(destination.getByRole('status').filter({ hasText: 'Open app destination saved.' })).toBeVisible();
  await page.goto(deployment);
  await expect(openApp).toHaveAttribute('href', expected);
  await page.goto(environment);
  await expect(openApp).toHaveAttribute('href', expected);
  await page.goto(configuration);
  await destination.getByRole('button', { name: 'Use default address' }).click();
  await page.goto(deployment);
  await expect(openApp).toHaveAttribute('href', original);
}
