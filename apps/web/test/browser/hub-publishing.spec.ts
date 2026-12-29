import { expect, test } from '@playwright/test';
import { createTeam, signIn } from './team-fixture-sign-in.ts';

test('the hub team menu opens Publishing with payments off', async ({ page }) => {
  await signIn(page, 'adrian');
  const team = await createTeam(page);
  const navigation = page.getByRole('navigation', { name: 'Team navigation' });
  const selector = navigation.getByLabel('Team section: Overview', { exact: true });
  if (await selector.isVisible()) await selector.click();
  await navigation.getByRole('link', { name: 'Publishing', exact: true }).click();
  await expect(page).toHaveURL(team.destination + '/publishing');
  await expect(page.getByRole('heading', { name: 'Publishing', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Listings', exact: true })).toBeVisible();
});
