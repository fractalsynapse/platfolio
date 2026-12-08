import { expect, type Page } from '@playwright/test';

export async function openDeploymentOptions(page: Page) {
  const options = page.locator('details').filter({ has: page.locator('summary', { hasText: 'Deployment options' }) });
  if (await options.count() && await options.getAttribute('open') === null) await options.locator('summary').click();
}

export async function expectServiceImageDigest(page: Page, digest: string | RegExp) {
  const pins = page.getByRole('list', { name: 'Service image digests', includeHidden: true });
  const disclosure = page.locator('details').filter({ has: pins });
  if (await disclosure.getAttribute('open') === null) await disclosure.locator('summary').click();
  await expect(pins).toBeVisible();
  await expect(pins).toContainText(digest);
}
