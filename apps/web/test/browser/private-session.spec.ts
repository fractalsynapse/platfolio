import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const site = process.env.PLAYWRIGHT_SPOKE_ORIGIN;
const issuer = process.env.PLAYWRIGHT_SPOKE_IDENTITY_ORIGIN;
const loopback = (origin: string | undefined) => origin && ['localhost', '127.0.0.1'].includes(new URL(origin).hostname);

test.skip(!loopback(site) || !loopback(issuer), 'Requires a separately seeded local Compose spoke.');

test('private operator replaces a temporary password and reaches the workspace through the local issuer', async ({ page }) => {
  const suffix = randomUUID().slice(0, 12);
  const username = 'first-owner-' + suffix;
  const token = await fetch(issuer + '/realms/master/protocol/openid-connect/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: 'admin-cli', grant_type: 'password', username: 'platfolio-admin', password: 'platfolio-dev-only' }),
  });
  expect(token.status).toBe(200);
  const credential = await token.json() as { access_token: string };
  const headers = { Authorization: 'Bearer ' + credential.access_token, 'Content-Type': 'application/json' };
  const users = issuer + '/admin/realms/platfolio/users';
  const created = await fetch(users, { method: 'POST', headers, body: JSON.stringify({
    username, email: username + '@example.com', firstName: 'Private', lastName: 'Owner', enabled: true, emailVerified: true,
    credentials: [{ type: 'password', value: 'temporary-local-fixture!2', temporary: true }],
  }) });
  expect(created.status).toBe(201);
  const ownedUser = new URL(created.headers.get('location')!, issuer).pathname;
  try {
    // The local seeder scopes the test role to specific accounts. Give this fixture the same local role.
    const query = new URLSearchParams({ clientId: 'platfolio-api' });
    const clients = await fetch(issuer + '/admin/realms/platfolio/clients?' + query, { headers });
    const [client] = await clients.json() as { id: string }[];
    expect(client).toBeDefined();
    const roles = issuer + '/admin/realms/platfolio/clients/' + client!.id + '/roles/platfolio.user';
    const role = await (await fetch(roles, { headers })).json();
    const assigned = await fetch(issuer + ownedUser + '/role-mappings/clients/' + client!.id, {
      method: 'POST', headers, body: JSON.stringify([role]),
    });
    expect(assigned.status).toBe(204);

    await page.goto(site + '/dashboard');
    expect(new URL(page.url()).origin).toBe(issuer);
    await expect(page.getByRole('link', { name: /forgot password/i })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create an account' })).toHaveCount(0);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill('temporary-local-fixture!2');
    await page.locator('#kc-login').click();
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
    await expect(page.getByText(new URL(site!).host, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByLabel('New password', { exact: true }).fill('permanent-local-fixture!3');
    await page.getByLabel('Confirm new password', { exact: true }).fill('permanent-local-fixture!3');
    await page.getByRole('button', { name: 'Save new password' }).click();
    await expect(page).toHaveURL(site + '/dashboard');
    await expect(page.getByRole('heading', { name: 'Your workspaces' })).toBeVisible();
  } finally {
    await fetch(issuer + ownedUser, { method: 'DELETE', headers, redirect: 'error' });
  }
});
