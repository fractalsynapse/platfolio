import { expect, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

export async function verifyGithubRepositoryReturn(page: Page, fixture: { path: string; state: string; repository: string }) {
  const original = page.url();
  const popupTarget = 'https://github.com/apps/platfolio-spoke-fixture/installations/new';
  const connection = new URL(original);
  const matches = (url: URL) => url.origin === connection.origin && url.pathname === connection.pathname;
  const manage = page.getByRole('button', { name: 'Manage repositories in GitHub' });
  await expect(manage).toHaveAttribute('formtarget', '_blank');
  const context = page.context();
  await context.route(matches, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const prepared = await route.fetch({ maxRedirects: 0 });
    expect(prepared.status()).toBe(303);
    expect(prepared.headers().location).toBe(popupTarget);
    await route.fulfill({ contentType: 'text/html', body: '<h1>Repository settings</h1><p>GitHub keeps the updated installation here.</p>' });
  });
  try {
    const [popup] = await Promise.all([page.waitForEvent('popup'), manage.click()]);
    await expect(popup.getByRole('heading', { name: 'Repository settings' })).toBeVisible();
    await expect(page).toHaveURL(original);
    await writeFile(fixture.path, JSON.stringify({ state: fixture.state, installation: 'none' }), { mode: 0o600 });
    await popup.close();
    await page.bringToFront();
    // Headless Chromium keeps the opener focused when the isolated test tab closes.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByRole('button', { name: 'Choose repositories in GitHub' })).toBeVisible();
    await writeFile(fixture.path, JSON.stringify({ state: fixture.state, installation: 'selected' }), { mode: 0o600 });
    await page.reload();
    await expect(page.getByText(fixture.repository, { exact: true })).toBeVisible();
  } finally { await context.unroute(matches); }
}
