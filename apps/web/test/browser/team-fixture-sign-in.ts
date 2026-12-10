import { expect, type Page } from '@playwright/test';

export const origin = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173').origin;

export async function signIn(page: Page, username: string) {
  await page.goto(origin + '/sign-in');
  await page.locator('#username').fill(username);
  await page.locator('#password').fill('platfolio-dev-only');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/dashboard');
}
