import { expect, type Browser } from '@playwright/test';
import { identity, site } from './local-mail.ts';

export async function verifyWorkspaceDomainSignIn(browser: Browser) {
  const alias = new URL(site);
  alias.hostname = 'localhost';
  const context = await browser.newContext();
  try {
    const probe = async (target: string | URL, id = 'fixture-workspace-domain') => {
      const response = await context.request.get(new URL('/version.json', target).href, { headers: { 'X-Platfolio-Workspace-Domain': id } });
      expect(response.ok()).toBe(true);
      return response.headers()['x-platfolio-workspace-domain-sign-in'];
    };
    expect(await probe(alias)).toBe('pending');
    expect(await probe(site)).toBeUndefined();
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
    expect(await probe(alias)).toBe('verified');
    expect(await probe(alias, 'a-different-attachment')).toBeUndefined();
    expect(await probe(site)).toBeUndefined();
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
    expect(await probe(alias)).toBe('verified');
  } finally {
    await context.close();
  }
}
