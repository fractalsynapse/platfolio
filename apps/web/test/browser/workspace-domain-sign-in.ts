import { expect, type Browser } from '@playwright/test';
import { identity, site } from './local-mail.ts';

export async function verifyWorkspaceDomainSignIn(browser: Browser) {
  const alias = new URL(site);
  alias.hostname = 'localhost';
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(new URL('/dashboard', alias).href);
    const authorization = new URL(page.url());
    expect(authorization.origin).toBe(identity);
    expect(authorization.searchParams.get('redirect_uri')).toBe(new URL('/callback', alias).href);
    await page.locator('#username').fill('owner@fixture.test');
    await page.locator('#password').fill('fixture-permanent-owner-password-9876543210');
    await page.locator('#kc-login').click();
    await expect(page).toHaveURL(new URL('/dashboard/setup', alias).href);
    await expect(page.getByRole('heading', { name: 'Set up email' })).toBeVisible();
    const session = (await context.cookies(alias.href)).find(({ name }) => name === 'platfolio-session');
    expect(session).toMatchObject({ domain: 'localhost', httpOnly: true, sameSite: 'Lax' });
    expect((await context.cookies(site)).some(({ name }) => name === 'platfolio-session')).toBe(false);
    // The two addresses deliberately share no browser session. Each is trusted for its own forms.
    const rejected = await context.request.post(new URL('/sign-out', alias).href, { headers: { Origin: site } });
    expect(rejected.status()).toBe(403);
    await page.reload();
    await expect(page).toHaveURL(new URL('/dashboard/setup', alias).href);
    const signedOut = await context.request.post(new URL('/sign-out', alias).href, {
      headers: { Origin: alias.origin }, maxRedirects: 0,
    });
    expect(signedOut.status()).toBe(303);
    expect((await context.cookies(alias.href)).some(({ name }) => name === 'platfolio-session')).toBe(false);
  } finally {
    await context.close();
  }
}
