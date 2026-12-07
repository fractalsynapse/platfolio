import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

export async function verifyStarterWebIdentity(app: string, issuer: string, username: string, password: string) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(app);
    await page.getByRole('link', { name: 'Sign in', exact: true }).click();
    const authorization = new URL(page.url());
    assert.equal(authorization.origin, issuer);
    assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(authorization.searchParams.get('redirect_uri'), app + '/auth/callback');
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await Promise.all([
      page.waitForURL((url) => url.origin === app && url.pathname === '/'),
      page.locator('#kc-form-login [type=submit]').click(),
    ]);
    const session = await context.request.get(app + '/api/session');
    assert.equal(session.status(), 200);
    const user = await session.json() as { signedIn: boolean; subject: string };
    assert.ok(user.signedIn && user.subject && user.subject !== 'owner');
  } finally {
    await browser.close();
  }
}
