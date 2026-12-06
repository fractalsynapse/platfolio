import type { Page } from '@playwright/test';

export async function openSection(page: Page, scope: 'Team' | 'Account', name: string) {
  const picker = page.getByLabel(new RegExp('^' + scope + ' section:'));
  if (await picker.isVisible() && await picker.evaluate((summary) => !summary.closest('details')?.open)) await picker.click();
  await page.getByRole('navigation', { name: scope === 'Team' ? 'Team navigation' : 'Account settings' })
    .getByRole('link', { name, exact: true }).click();
}
