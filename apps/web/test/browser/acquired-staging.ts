import { expect, type Page } from '@playwright/test';

export async function verifyAcquiredStaging(page: Page) {
  const production = page.url();
  const pin = await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).textContent();
  await page.getByRole('link', { name: 'Open configuration' }).click();
  await page.getByRole('link', { name: 'Back to source' }).click();
  await page.getByLabel('Environment name').fill('staging');
  await page.getByRole('button', { name: 'Configure environment' }).click();
  await page.getByLabel('Hosting connection').selectOption('railway');
  await page.getByLabel('Public access').selectOption('https');
  await page.getByLabel('Container port').selectOption('8080');
  await page.getByRole('button', { name: 'Save and review deployment' }).click();
  await expect(page.getByRole('heading', { name: 'Review staging deployment' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Approve and deploy' }).click();
  await expect.poll(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    return page.getByRole('heading', { level: 1 }).textContent();
  }, { timeout: 45_000 }).toBe('Deployment verified');
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  await expect(page).toHaveURL(/\/environments\/staging\/deployments\//);
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(pin!, { exact: true })).toBeVisible();
  await page.goto(production);
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(pin!, { exact: true })).toBeVisible();
}
