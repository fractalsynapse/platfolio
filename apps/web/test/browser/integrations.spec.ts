import { expect, test } from '@playwright/test';

test('integrations can be discovered by category or search and lead to permission details', async ({ page }) => {
  await page.goto('/integrations');
  await expect(page.getByRole('heading', { name: 'Integrations', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Railway', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toBeVisible();

  await page.getByRole('navigation', { name: 'Integration categories' }).getByRole('link', { name: 'Hosting', exact: true }).click();
  await expect(page).toHaveURL(/category=hosting/);
  await expect(page.getByRole('link', { name: 'SSH servers' })).toBeVisible();
  await expect(page.getByText('Planned', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toHaveCount(0);

  await page.getByRole('searchbox', { name: 'Search integrations' }).fill('railway');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('link', { name: 'SSH servers' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Railway', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Railway', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Review access' }).click();
  await expect(page).toHaveURL(/#access$/);
  await expect(page.getByText('Workspace administrator access to the workspace you select')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Fractal Synapse' })).toHaveAttribute('href', '/teams/fractalsynapse');
  await expect(page.getByRole('link', { name: 'Run private Platfolio', exact: false }).last()).toHaveAttribute('href', '/run-private');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
});
