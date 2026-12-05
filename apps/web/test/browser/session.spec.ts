import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const site = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173').origin;
const identity = new URL(process.env.PLAYWRIGHT_IDENTITY_ORIGIN ?? 'http://localhost:8081').origin;
const mailpit = new URL(process.env.PLAYWRIGHT_MAILPIT_ORIGIN ?? 'http://localhost:8025').origin;

test.skip(![site, identity, mailpit].every((origin) => ['localhost', '127.0.0.1'].includes(new URL(origin).hostname)),
  'The operator and mailbox fixtures are local to Compose.');

async function mailLink(email: string, expectedSubject: RegExp) {
  let messageId: string | undefined;
  await expect.poll(async () => {
    const response = await fetch(mailpit + '/api/v1/search?' + new URLSearchParams({ query: 'to:' + email }));
    const inbox = await response.json() as { messages: { ID: string; Subject: string }[] };
    messageId = inbox.messages.find(({ Subject }) => expectedSubject.test(Subject))?.ID;
    return Boolean(messageId);
  }, { timeout: 15_000 }).toBe(true);
  const response = await fetch(mailpit + '/api/v1/message/' + messageId);
  const message = await response.json() as { Text: string };
  const link = message.Text.match(/https?:\/\/[^\s<>]+\/login-actions\/action-token\?[^\s<>]+/)?.[0];
  if (!link || new URL(link).origin !== identity) throw new Error('Mail should contain a link to the local issuer');
  return link;
}

test('registration verification opened in another browser can proceed to sign-in, then reset by email', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const suffix = randomUUID().slice(0, 12);
  const username = 'registration-' + suffix;
  const email = username + '@example.com';
  const password = 'initial-local-fixture!2';
  const changed = 'changed-local-fixture!3';
  await page.goto('/sign-in?next=%2Fdocs');
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.locator('#firstName').fill('Local');
  await page.locator('#lastName').fill('Tester');
  await page.locator('#email').fill(email);
  await page.locator('#username').fill(username);
  await expect(page.locator('#password')).toHaveCount(0);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible();

  const separate = await browser.newContext();
  try {
    const verification = await separate.newPage();
    await verification.goto(await mailLink(email, /verify/i));
    await verification.getByRole('link', { name: /verify email address|continue to platfolio/i }).click();
    await expect(verification.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
    await verification.locator('#password-new').fill(password);
    await verification.locator('#password-confirm').fill(password);
    await verification.getByRole('button', { name: /submit|save password/i }).click();
    await verification.goto(site + '/sign-in?next=%2Fdocs');
    if (new URL(verification.url()).origin === identity) {
      await verification.locator('#username').fill(email);
      await verification.locator('#password').fill(password);
      await verification.locator('#kc-login').click();
    }
    await expect(verification).toHaveURL(site + '/docs');
    await verification.getByRole('button', { name: 'Sign out' }).click();
    await verification.goto(site + '/sign-in?next=%2Fdocs');
    await verification.getByRole('link', { name: /forgot password/i }).click();
    await verification.locator('#username').fill(email);
    await verification.getByRole('button', { name: 'Request reset link' }).click();
    await verification.goto(await mailLink(email, /reset/i));
    if (!await verification.locator('#password-new').isVisible()) {
      await verification.getByRole('link', { name: 'Continue to Platfolio' }).click();
    }
    await verification.locator('#password-new').fill(changed);
    await verification.locator('#password-confirm').fill(changed);
    await verification.getByRole('button', { name: /submit|save password/i }).click();
    await verification.goto(site + '/sign-in?next=%2Fdocs');
    if (new URL(verification.url()).origin === identity) {
      await verification.locator('#username').fill(email);
      await verification.locator('#password').fill(changed);
      await verification.locator('#kc-login').click();
    }
    await expect(verification).toHaveURL(site + '/docs');
    await expect(verification.getByRole('button', { name: 'Sign out' })).toBeVisible();
  } finally {
    await separate.close();
  }
});

test('sign-in opens Keycloak directly and resumes the protected page', async ({ page, context }) => {
  await page.goto('/dashboard');
  expect(new URL(page.url()).origin).toBe(identity);
  await expect(page.getByRole('link', { name: /forgot password/i })).toBeVisible();
  await expect(page.getByRole('link', { name: /register|create an account/i })).toBeVisible();

  await page.locator('#username').fill('adrian');
  await page.locator('#password').fill('platfolio-dev-only');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(site + '/dashboard');
  await expect(page.getByRole('heading', { name: 'Your workspaces' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(0);

  const session = (await context.cookies(site)).find(({ name }) => name === 'platfolio-session');
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe('Lax');
  expect(session?.value).toMatch(/^[a-zA-Z0-9_-]{43}$/);
  expect(session!.expires - Date.now() / 1000).toBeGreaterThan(29 * 24 * 60 * 60);

  await page.goto('/');
  await expect(page).toHaveURL(site + '/dashboard');
  await page.goto('/sign-in?next=%2Fdocs');
  await expect(page).toHaveURL(site + '/docs');
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(site + '/');
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  expect((await context.cookies(site)).some(({ name }) => name === 'platfolio-session')).toBe(false);
  await page.goto('/dashboard');
  expect(new URL(page.url()).origin).toBe(identity);
  await expect(page.locator('#kc-login')).toBeVisible();
});

test('a sign-in return cannot leave the current installation and a foreign issuer is refused', async ({ page }) => {
  await page.goto('/sign-in?next=%2F%2Fredirect.example.test');
  const auth = new URL(page.url());
  expect(auth.origin).toBe(identity);
  const state = auth.searchParams.get('state');
  expect(state).toBeTruthy();
  const wrong = await page.goto('/callback?' + new URLSearchParams({ state: state!, iss: 'https://foreign.example.test/realms/platfolio' }));
  expect(wrong?.status()).toBe(400);
  await page.goto(auth.href);
  await page.locator('#username').fill('adrian');
  await page.locator('#password').fill('platfolio-dev-only');
  await page.locator('#kc-login').click();
  await expect(page).toHaveURL(site + '/dashboard');
});
