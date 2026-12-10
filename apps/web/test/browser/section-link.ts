import type { Page } from '@playwright/test';

export async function openSection(page: Page, scope: 'Team' | 'Account', name: string) {
  const menu = page.getByLabel(scope === 'Team' ? 'Menu' : 'Account menu', { exact: true });
  if (!await menu.evaluate((summary) => summary.closest('details')?.open)) await menu.click();
  const group = menu.locator('..');
  await group.getByRole('link', { name, exact: true }).click({ timeout: 10_000 });
}

export async function openEnvironmentSection(page: Page, name: string) {
  const nav = page.getByRole('navigation', { name: 'Environment navigation' });
  const link = nav.getByRole('link', { name, exact: true });
  if (!await link.isVisible()) await nav.getByLabel(/^More environment sections/).click();
  await link.click();
}
