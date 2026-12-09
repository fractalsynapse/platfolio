import { expect, test } from '@playwright/test';

test.skip(process.env.PLAYWRIGHT_NOTIFICATION_FOLLOWS !== '1', 'Requires the seeded local hub and a fresh notification settings schema.');

test('following a public listing makes it available to a private notification rule', async ({ page }) => {
  await page.goto('/sign-in');
  await page.locator('#username').fill('adrian');
  await page.locator('#password').fill('platfolio-dev-only');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(new RegExp('/dashboard$'));
  await page.goto('/marketplace/starter-web');
  await page.getByRole('button', { name: 'Follow platform', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unfollow platform', exact: true })).toBeVisible();
  await page.goto('/dashboard/account/notifications?add=1');
  const editor = page.getByRole('form', { name: 'Add notification rule' });
  await editor.getByRole('combobox', { name: 'Source', exact: true }).selectOption('marketplace_follow');
  await editor.getByRole('combobox', { name: 'Platform', exact: true }).selectOption({ label: 'Starter Web' });
  await expect(editor.getByRole('combobox', { name: 'Email frequency' })).toHaveValue('weekly');
  await editor.getByRole('button', { name: 'Save rule' }).click();
  await expect(page.getByText('New release', { exact: true })).toBeVisible();
  await expect(page.getByText(/Starter Web · Following/)).toBeVisible();
  await page.goto('/marketplace/starter-web');
  await page.getByRole('button', { name: 'Unfollow platform', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Follow platform', exact: true })).toBeVisible();
  await page.goto('/dashboard/account/notifications');
  await expect(page.getByText('New release', { exact: true })).toBeHidden();
  await page.goto('/marketplace/starter-web');
  await page.getByRole('button', { name: 'Follow platform', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unfollow platform', exact: true })).toBeVisible();
  await page.goto('/dashboard/account/notifications');
  await page.getByRole('link', { name: 'Edit New release rule' }).click();
  await page.getByRole('button', { name: 'Remove rule' }).click();
  await expect(page.getByText('No notification rules yet.')).toBeVisible();
  await page.goto('/marketplace/starter-web');
  await page.getByRole('button', { name: 'Unfollow platform', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Follow platform', exact: true })).toBeVisible();
});
