import { expect, type Page } from '@playwright/test';

export async function verifyColdRedeployFromEvidence(page: Page) {
  const previous = page.url();
  const appliedPin = await page.getByText(/^Applied sha256:[a-f0-9]{64}$/).textContent();
  await page.getByRole('button', { name: 'Review cold redeploy' }).click();
  await expect(page.getByRole('heading', { name: 'Review cold redeploy' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to deployment' })).toHaveAttribute('href', new URL(previous).pathname);
  await expect(page.getByRole('region', { name: 'Deployment blockers' })).toHaveCount(0);
  await expect(page.getByText(appliedPin!.replace(/^Applied /, ''), { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Redeploy the current pin' }).click();
  await expect(page).toHaveURL(/\/dashboard\/operations\//);
  await expect.poll(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    return page.getByRole('heading', { level: 1 }).textContent();
  }, { timeout: 45_000 }).toBe('Cold redeploy verified');
  await page.getByRole('link', { name: 'View deployment evidence' }).click();
  expect(page.url()).not.toBe(previous);
  await page.getByText('Show exact pins').click();
  await expect(page.getByText(appliedPin!, { exact: true })).toBeVisible();
}
