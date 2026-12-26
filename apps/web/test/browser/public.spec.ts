import { expect, test } from '@playwright/test';

test('the public home explains the product and leads to marketplace and private launch', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bring your apps. Run them privately.');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Explore platforms', exact: true }).first()).toHaveAttribute('href', '/marketplace');

  const walkthrough = page.getByRole('region', { name: 'Marketplace walkthrough' });
  await expect(walkthrough.getByRole('heading', { name: 'Starter Web', exact: true })).toBeVisible();
  await walkthrough.getByRole('button', { name: 'Review the deploy', exact: true }).click();
  await expect(walkthrough.getByRole('heading', { name: 'Review deployment', exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Run private Platfolio', exact: true }).first().click();
  await expect(page).toHaveURL(/\/run-private$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Run private Platfolio');
  await expect(page.getByRole('link', { name: 'Deploy private Platfolio', exact: true })).toBeVisible();
  await expect(page.getByText('Before you deploy', { exact: true })).toHaveCount(1);
});

test('a missing public page offers recovery paths with an actual 404 status', async ({ page }) => {
  const response = await page.goto('/workspace-record-does-not-exist');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page unavailable');
  await expect(page.getByRole('main').getByRole('link', { name: 'Go to homepage', exact: true })).toHaveAttribute('href', '/');
});

test('documentation search opens a guide', async ({ page }) => {
  await page.goto('/docs');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Platfolio documentation');
  await page.getByRole('searchbox', { name: 'Search guides and how-tos' }).fill('Compose');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('link', { name: 'Bring a Docker Compose project', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bring a Docker Compose project');
});

test('marketplace filters keep the exact release through the listing and changelog', async ({ page }) => {
  await page.goto('/marketplace');
  await page.getByRole('link', { name: 'Starter templates', exact: true }).click();
  await page.getByLabel('Technology', { exact: true }).selectOption('javascript');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page).toHaveURL(/technology=javascript/);
  await page.getByRole('link', { name: 'Starter Web', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Starter Web');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  await expect(page.getByRole('heading', { name: 'Build on Starter Web', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'View changelog', exact: true }).click();
  await page.getByRole('link', { name: '0.1.0', exact: true }).click();
  await expect(page).toHaveURL(/\/marketplace\/starter-web\/releases\/0\.1\.0$/);
  await page.getByText('Release verification details', { exact: true }).click();
  await expect(page.getByText('Release pin', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Deploy', exact: true })).toHaveAttribute('href', '/marketplace/starter-web/releases/0.1.0/deploy');

  const missing = await page.goto('/marketplace/starter-web/releases/999.0.0');
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page unavailable');
});

test('theme choices survive navigation and the compact header keeps its menu', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Theme', { exact: true }).click();
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByLabel('Menu', { exact: true }).click();
  await page.getByRole('navigation', { name: 'Menu destinations' }).getByRole('link', { name: 'Help and documentation' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Platfolio documentation');
});

test('the menu dismisses on its launcher, link, outside click, and Escape', async ({ page }) => {
  await page.goto('/');
  const menu = page.getByLabel('Menu', { exact: true });
  const destinations = page.getByRole('navigation', { name: 'Menu destinations' });
  await menu.click();
  await expect(destinations).toBeVisible();
  await menu.click();
  await expect(destinations).toBeHidden();
  await menu.click();
  await page.getByRole('contentinfo').getByText('Platfolio · Open source', { exact: true }).click();
  await expect(destinations).toBeHidden();
  await menu.focus();
  await menu.press('Enter');
  await expect(destinations).toBeVisible();
  await menu.press('Escape');
  await expect(destinations).toBeHidden();
  await expect(menu).toBeFocused();
  await menu.click();
  await destinations.getByRole('link', { name: 'How it works', exact: true }).click();
  await expect(page).toHaveURL(/#how-it-works$/);
  await expect(destinations).toBeHidden();
});

test('changing the header theme recolors the text and keeps the same four-color ring asset', async ({ page }) => {
  await page.goto('/');
  const ring = page.locator('.site-menu .platfolio-ring');
  const wordmark = page.locator('.brand .platfolio-wordmark');
  const theme = page.getByLabel('Theme', { exact: true });
  const style = await ring.evaluate((element) => getComputedStyle(element).backgroundImage);
  expect(style).toMatch(/favicon/);
  for (const [mode, inversion] of [['Dark', '1'], ['Light', '0']] as const) {
    await theme.click();
    await page.getByRole('button', { name: mode, exact: true }).click();
    await expect(wordmark).toHaveCSS('filter', new RegExp('invert\\(' + inversion + '\\)'));
    await expect(ring).toHaveCSS('background-image', style);
    await expect(ring).toHaveCSS('filter', 'none');
  }
});
