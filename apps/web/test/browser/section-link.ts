import type { Page } from '@playwright/test';

export async function openSection(page: Page, scope: 'Team' | 'Account', name: string) {
  const picker = page.getByLabel(new RegExp('^' + scope + ' section:'));
  if (await picker.isVisible() && await picker.evaluate((summary) => !summary.closest('details')?.open)) await picker.click();
  await page.getByRole('navigation', { name: scope === 'Team' ? 'Team navigation' : 'Account settings' })
    .getByRole('link', { name, exact: true }).click();
}

export async function openEnvironmentSection(page: Page, name: string) {
  const nav = page.getByRole('navigation', { name: 'Environment navigation' });
  const link = nav.getByRole('link', { name, exact: true });
  if (!await link.isVisible()) await nav.getByLabel(/^More environment sections/).click();
  await link.click();
}
