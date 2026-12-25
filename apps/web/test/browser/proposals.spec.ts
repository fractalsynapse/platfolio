import { expect, test } from '@playwright/test';

test('the public proposal tracker keeps the delivery tab while filtering', async ({ page }) => {
  const response = await page.goto('/proposals');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Proposals', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Active', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'Delivered', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Delivered', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('searchbox', { name: 'Search proposals' }).fill('verified release');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const query = new URL(page.url()).searchParams;
  expect(query.get('delivery')).toBe('delivered');
  expect(query.get('q')).toBe('verified release');
  await expect(page.getByRole('link', { name: 'Clear filters', exact: true })).toBeVisible();
});
