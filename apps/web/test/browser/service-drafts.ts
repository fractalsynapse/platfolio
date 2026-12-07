import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';
import { openEnvironmentSection } from './section-link.ts';

export async function verifyServiceDraftInBrowser(page: Page, info: TestInfo) {
  const evidence = page.url();
  const parent = page.getByRole('navigation', { name: 'Breadcrumb', exact: true });
  await parent.getByRole('link', { name: 'Starter Web OCI', exact: true }).click();
  await page.getByRole('navigation', { name: 'App navigation' }).getByRole('link', { name: 'Dependencies', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dependencies', exact: true })).toBeVisible();
  await captureLayout(page, info, 'app-dependency-environment-picker');
  await page.getByRole('link', { name: 'Open production', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Provided services', exact: true })).toBeVisible();
  await page.goto(evidence);
  await page.getByRole('link', { name: 'Open environment', exact: true }).click();
  await openEnvironmentSection(page, 'Dependencies');
  await expect(page.getByRole('heading', { name: 'Provided services', exact: true })).toBeVisible();
  await expect(page.getByText('No contract saved', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'provided-services-empty');
  await page.getByRole('link', { name: 'Draft a service', exact: true }).click();
  await page.getByLabel('Service name (required)', { exact: true }).fill('Starter Web identity');
  await page.getByLabel('Capability (required)', { exact: true }).fill('identity');
  await page.getByLabel('Contract version (required)', { exact: true }).fill('1.0');
  await page.getByRole('combobox', { name: 'Proposed audience (required)', exact: true }).selectOption('allowed_teams', { timeout: 5_000 });
  await expect(page.getByLabel('Eligible hub team IDs', { exact: true })).toHaveAttribute('required', '');
  await page.getByLabel('Eligible hub team IDs', { exact: true }).fill('local-fixture-team');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Service draft saved' })).toBeVisible();
  await expect(page.getByText('Starter Web identity', { exact: true })).toBeVisible();
  await expect(page.getByText('Private draft', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'provided-services-draft');
  await page.goto(evidence);
}
