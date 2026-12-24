import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { identity, mailLink, site as origin } from './local-mail.ts';
import { openSection } from './section-link.ts';
test.skip(!['localhost', '127.0.0.1'].includes(new URL(origin).hostname), 'Uses the local Compose account fixture.');

test('profile edits appear on the authorized public projection and the username is not a credential field', async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'wide-light', 'This case updates one shared local profile fixture.');
  const handle = 'profile-' + randomUUID().slice(0, 12);
  await page.goto(origin + '/dashboard/account');
  await page.locator('#username').fill('adrian');
  await page.locator('#password').fill('platfolio-dev-only');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(origin + '/dashboard/account');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Profile');
  const appearance = page.locator('#appearance');
  await appearance.getByLabel('Theme').click();
  await appearance.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const username = page.getByLabel('Username', { exact: true });
  await expect(username).toHaveAttribute('autocomplete', 'off');
  await expect(username).toHaveAttribute('data-lpignore', 'true');
  await username.fill(handle);
  await page.getByLabel('Display name').fill('Local profile rehearsal');
  await page.getByLabel('Bio').fill('Only the approved profile fields are public.');
  await page.getByText('Use image link', { exact: true }).click();
  await page.getByLabel('Avatar image URL').fill('https://images.example.test/profile.png');
  await page.getByLabel('Show my public profile').check();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('status')).toHaveText('Profile saved.');
  await expect(username).toHaveValue(handle);
  await page.getByText('Upload image', { exact: true }).click();
  await page.getByLabel('Choose an image').setInputFiles({
    name: 'avatar.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWMwCauAIwbiOACfQxAhy9HBjAAAAABJRU5ErkJggg==', 'base64'),
  });
  await page.getByRole('button', { name: 'Upload avatar', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Avatar saved.');
  const avatar = await page.locator('img.profile-avatar').getAttribute('src');
  expect(avatar).toMatch(/\/assets\/profile-avatars\/[a-f0-9]{64}$/);

  const reader = await browser.newContext();
  try {
    const publicPage = await reader.newPage();
    await publicPage.goto(origin + '/people/' + handle);
    await expect(publicPage.getByRole('heading', { level: 1 })).toHaveText('Local profile rehearsal');
    await expect(publicPage.getByText('adrian@example.com', { exact: true })).toHaveCount(0);
    const asset = await reader.request.get(avatar!);
    expect(asset.status()).toBe(200);
    expect(asset.headers()['content-type']).toBe('image/webp');
    expect(asset.headers()['cache-control']).toContain('no-store');
    await page.getByLabel('Show my public profile').uncheck();
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByRole('status')).toHaveText('Profile saved.');
    expect((await publicPage.reload())?.status()).toBe(404);
    expect((await reader.request.get(avatar!)).status()).toBe(404);
    expect((await page.request.get(avatar!)).status()).toBe(200);
  } finally {
    await reader.close();
  }
});

test('verifies a secondary email, changes the primary address, and sends recovery there', async ({ page, browser }) => {
  test.setTimeout(65_000);
  const username = 'email-test-' + randomUUID().slice(0, 13);
  const first = username + '@example.com';
  const second = 'secondary-' + first;
  const password = 'local-mail-fixture!2';
  const emails = '/dashboard/account/emails';
  await page.goto('/sign-in?next=' + encodeURIComponent(emails));
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.locator('#firstName').fill('Mail');
  await page.locator('#lastName').fill('Rehearsal');
  await page.locator('#email').fill(first);
  await page.locator('#username').fill(username);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();
  await page.goto(await mailLink(first, /verify/i));
  const confirmation = page.getByRole('link', { name: /verify email address|continue to platfolio/i });
  if (await confirmation.isVisible()) await confirmation.click();
  await page.locator('#password-new').fill(password);
  await page.locator('#password-confirm').fill(password);
  await page.getByRole('button', { name: 'Save new password', exact: true }).click();
  await page.goto(emails);
  if (new URL(page.url()).origin === identity) {
    await page.locator('#username').fill(first);
    await page.locator('#password').fill(password);
    await page.locator('#kc-login').click();
  }
  await expect(page.getByRole('heading', { name: 'Emails', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole('listitem').filter({ hasText: first }).getByText('Verified', { exact: true })).toBeVisible();
  await page.getByLabel('Email address', { exact: true }).fill(second);
  await page.getByRole('button', { name: 'Add and send link' }).click();
  await expect(page.getByRole('status')).toHaveText('Check the inbox for your verification link.');
  const entry = page.getByRole('listitem').filter({ hasText: second });
  await expect(entry.getByText('Unverified', { exact: true })).toBeVisible();
  const verification = await mailLink(second, /verify/i);
  const other = await browser.newContext();
  try {
    const unsolicited = await other.newPage();
    await unsolicited.goto(verification);
    await expect(unsolicited.getByText(/sign in to the Platfolio account that requested/i)).toBeVisible();
    await page.reload();
    await expect(entry.getByText('Unverified', { exact: true })).toBeVisible();
  } finally {
    await other.close();
  }
  await page.goto(verification);
  await expect(page).toHaveURL(origin + emails);
  await expect(entry.getByText('Verified', { exact: true })).toBeVisible();
  await entry.getByRole('link', { name: 'Make primary' }).click();
  await page.getByRole('button', { name: 'Confirm primary email' }).click();
  await expect(entry.getByText('Primary', { exact: true })).toBeVisible();
  const original = page.getByRole('listitem').filter({ has: page.getByText(first, { exact: true }) });
  await expect(original.getByText('Verified', { exact: true })).toBeVisible();
  await openSection(page, 'Account', 'Password');
  await expect(page.getByText(second, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toHaveText('Check your email for a password reset link.');
  const reset = await mailLink(second, /reset|update your account/i);
  expect(new URL(reset).origin).toBe(identity);
  await page.getByRole('link', { name: 'Manage email addresses' }).click();
  await original.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(original).toHaveCount(0);
  await expect(entry.getByText('Verified', { exact: true })).toBeVisible();
});
