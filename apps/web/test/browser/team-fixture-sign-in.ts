import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';

export const origin = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173').origin;

export async function signIn(page: Page, username: string) {
  await page.goto(origin + '/sign-in');
  await page.locator('#username').fill(username);
  await page.locator('#password').fill('platfolio-dev-only');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/dashboard');
}

export async function createTeam(page: Page, slug = 'workspace-' + randomUUID().slice(0, 12)) {
  const displayName = 'Local studio ' + slug.slice(-8);
  await page.getByRole('link', { name: 'Create team', exact: true }).first().click();
  await page.getByLabel('Team name', { exact: true }).fill(displayName);
  await page.getByLabel('Team address', { exact: true }).fill(slug);
  await page.getByRole('button', { name: 'Create team', exact: true }).click();
  const destination = origin + '/dashboard/teams/' + slug;
  await expect(page).toHaveURL(destination);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
  await expect(page.getByRole('link', { name: displayName + ' workspace home', exact: true })).toHaveAttribute('href', new URL(destination).pathname);
  await expect(page.getByRole('navigation', { name: 'Team path' })).toHaveCount(0);
  return { destination, displayName };
}
