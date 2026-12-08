import { expect, type Page, type TestInfo } from '@playwright/test';
import { captureLayout } from './capture-layout.ts';

export async function shareProfileFollow(page: Page, info: TestInfo) {
  await page.goto('/dashboard/account');
  const sharing = page.getByRole('switch', { name: 'Share Starter Web OCI on my public profile' });
  const preview = page.getByRole('complementary', { name: 'Public preview' });
  await expect(sharing).not.toBeChecked();
  await expect(preview.getByText('Starter Web OCI')).toHaveCount(0);
  await page.getByLabel('Username', { exact: true }).fill('starter-web-reader');
  await page.getByLabel('Display name').fill('Starter Web reader');
  await page.getByLabel('Show my public profile').check();
  await sharing.focus();
  await page.keyboard.press('Space');
  await expect(sharing).toBeChecked();
  await expect(preview.getByText('Starter Web OCI', { exact: true })).toBeVisible();
  await expect(preview.getByText('Starter Web reader', { exact: true })).toBeVisible();
  const link = new URL('/people/starter-web-reader', page.url()).href;
  const visitor = await page.context().browser()!.newContext();
  try {
    const publicPage = await visitor.newPage();
    expect((await publicPage.goto(link))?.status()).toBe(404);
    await page.getByRole('button', { name: 'Save profile' }).click();
    await expect(page.getByRole('status')).toHaveText('Profile saved.');
    await expect(sharing).toBeChecked();
    await captureLayout(page, info, 'profile-follow-settings');
    const shown = await publicPage.goto(link);
    expect(shown?.status()).toBe(200);
    const publicFollow = publicPage.getByRole('region', { name: 'Following' }).getByRole('link', { name: /Starter Web OCI/ });
    await expect(publicFollow).toBeVisible();
    const href = new URL((await publicFollow.getAttribute('href'))!);
    expect(href.origin).toBe(process.env.PLAYWRIGHT_MARKETPLACE_HUB);
    expect(href.pathname).toMatch(/^\/marketplace\/[^/]+$/);
    await expect(publicPage.getByText('owner@fixture.test', { exact: true })).toHaveCount(0);
    await captureLayout(publicPage, info, 'public-profile-follow');
  } finally {
    await visitor.close();
  }
  return link;
}

export async function verifyFollowRemoved(page: Page, profile: string, listing: string) {
  const visitor = await page.context().browser()!.newContext();
  try {
    const publicPage = await visitor.newPage();
    await publicPage.goto(profile);
    await expect(publicPage.getByRole('heading', { name: 'Starter Web reader' })).toBeVisible();
    await expect(publicPage.getByRole('region', { name: 'Following' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Follow platform', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Unfollow platform', exact: true })).toBeVisible();
    await publicPage.reload();
    await expect(publicPage.getByRole('region', { name: 'Following' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Unfollow platform', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Follow platform', exact: true })).toBeVisible();
    await page.goto(listing);
  } finally {
    await visitor.close();
  }
}
