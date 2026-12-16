import { expect, test } from '@playwright/test';
import { createTeam, signIn } from './team-fixture-sign-in.ts';

test('a hub owner sees the placement blocker and can enable and disable an approved package', async ({ page }) => {
  test.skip(process.env.PLAYWRIGHT_RUNTIME_MARKETPLACE !== '1', 'Requires the locally seeded rehearsal integrations');
  await signIn(page, 'adrian');
  const team = await createTeam(page);
  const market = team.destination + '/marketplace';
  await page.goto(market + '?view=integrations');
  const sections = page.getByRole('navigation', { name: 'Marketplace sections' });
  await expect(sections.getByRole('link', { name: 'Integrations', exact: true })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('link', { name: '@platfolio-fixtures/zone', exact: true }).click();
  await expect(page.getByText('Spokes only', { exact: true })).toBeVisible();
  await expect(page.getByText('The hub enables approved @platfolio releases.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review activation' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.goto(market + '?view=integrations');
  await page.getByRole('link', { name: 'Railway', exact: true }).click();
  await expect(page.getByText('@platfolio/railway@0.0.0-rehearsal', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Review activation' }).click();
  await expect(page.getByRole('heading', { name: 'Review integration activation' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve integration change' }).click();
  await expect(page.getByRole('heading', { name: 'Integration enabled' })).toBeVisible();
  await page.getByRole('link', { name: 'Installed integrations' }).click();
  await expect(page.getByText('Enabled', { exact: true })).toBeVisible();
  await page.getByText('Manage', { exact: true }).click();
  await page.getByRole('button', { name: 'Review disable' }).click();
  await expect(page.getByRole('heading', { name: 'Review disabling integration' })).toBeVisible();
  await page.getByRole('button', { name: 'Disable integration' }).click();
  await expect(page.getByRole('heading', { name: 'Integration disabled' })).toBeVisible();
  await page.getByRole('link', { name: 'Installed integrations' }).click();
  await expect(page.getByText('Disabled', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
