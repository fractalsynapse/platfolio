import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { createPkcePair } from '../../../../scripts/browser-auth.ts';
import { hubSignInScope, hubSignInService } from '../../../control-plane/src/hub-sign-in-service.ts';
import { captureLayout } from './capture-layout.ts';
import { site } from './local-mail.ts';

async function signIn(target: Page, name: string, password: string) {
  await expect(target.locator('#username')).toBeVisible({ timeout: 10_000 });
  await target.locator('#username').fill(name);
  await target.locator('#password').fill(password);
  await target.locator('#kc-login').click();
}

async function verifyAccountNavigation(page: Page) {
  const nav = page.getByRole('navigation', { name: 'Account settings' });
  const picker = nav.getByLabel('Account section: Sign-in methods');
  const active = nav.getByRole('link', { name: 'Sign-in methods', exact: true });
  if (page.viewportSize()!.width === 360) {
    await expect(picker).toBeVisible();
    await expect(active).toHaveCount(0);
    await picker.press('Enter');
    await expect(active).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link')).toHaveCount(5);
    await picker.press('Enter');
    await picker.blur();
    await expect(active).toHaveCount(0);
  } else {
    await expect(picker).toBeHidden();
    await expect(nav.getByRole('link')).toHaveCount(5);
    await expect(active).toHaveAttribute('aria-current', 'page');
    await expect(active.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    const prefs = nav.getByRole('link', { name: 'Notification preferences' });
    expect((await prefs.boundingBox())!.height).toBeLessThanOrEqual(44);
  }
}

async function verifyManagedClient(page: Page, hub: { issuer: string; name: string; password: string;
  managed: { id: string; callback: string; api: string; ownerToken: string; ownerId: string } }) {
  const { issuer, managed: { id: clientId, callback } } = hub;
  const { verifier, challenge, method } = createPkcePair();
  const state = randomUUID();
  const authorize = new URL(issuer + '/protocol/openid-connect/auth');
  authorize.search = new URLSearchParams({ client_id: clientId, redirect_uri: callback, response_type: 'code',
    scope: 'openid ' + hubSignInScope, code_challenge: challenge, code_challenge_method: method, state }).toString();
  const invalid = new URL(authorize);
  invalid.searchParams.set('redirect_uri', new URL('/other', callback).href);
  expect((await page.request.get(invalid.href, { maxRedirects: 0 })).status()).toBe(400);
  await page.goto(authorize.href);
  await signIn(page, hub.name, hub.password);
  await expect(page).toHaveURL((url) => url.origin + url.pathname === callback);
  await expect(page.getByText('Local managed callback', { exact: true })).toBeVisible();
  const returned = new URL(page.url()).searchParams;
  assert.ok(returned.get('state') === state && returned.get('iss') === issuer, 'Keycloak must bind the callback to the issuer and attempt');
  const code = returned.get('code');
  assert.ok(code, 'The exact callback must receive an authorization code');
  const response = await fetch(issuer + '/protocol/openid-connect/token', {
    method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId,
      redirect_uri: callback, code_verifier: verifier, code }),
  });
  assert.equal(response.status, 200);
  const { access_token: token } = await response.json() as { access_token: string };
  const service = hubSignInService(undefined, { issuer, clientId }, fetch);
  assert.ok(await service.verify(token, service.candidates[0]!), 'The managed token must have the dedicated audience, issuer and scope');
  await verifyManagedLink(page, hub, token);
}

async function verifyManagedLink(page: Page, { managed, issuer, name, password }: Parameters<typeof verifyManagedClient>[1], token: string) {
  const local = { authorization: 'Bearer ' + managed.ownerToken };
  const federated = { authorization: 'Bearer ' + token };
  const api = managed.api + '/api/v2';
  const session = () => fetch(api + '/account/session', { headers: federated });
  const link = (path: string, data: object) => fetch(api + '/account/' + path, { method: 'POST',
    headers: { ...local, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify(data) });
  assert.equal((await session()).status, 401, 'An unlinked managed token must not grant local access');
  const reserved = await link('continuations', { routeId: 'account-sign-in' });
  assert.equal(reserved.status, 200);
  const { id } = await reserved.json() as { id: string };
  const begin = await link('hub-link', { continuation: id });
  assert.equal(begin.status, 200);
  const { href } = await begin.json() as { href: string };
  const authorize = new URL(href);
  assert.equal(authorize.origin + authorize.pathname, issuer + '/protocol/openid-connect/auth');
  assert.ok(authorize.searchParams.get('client_id') === managed.id && authorize.searchParams.get('redirect_uri') === managed.callback,
    'The account link must authorize the automatically registered app and its exact callback');
  await page.context().clearCookies();
  await page.goto(href);
  await signIn(page, name, password);
  await expect(page).toHaveURL((url) => url.origin + url.pathname === managed.callback);
  await expect(page.getByText('Local managed callback', { exact: true })).toBeVisible();
  const query = new URL(page.url()).searchParams;
  const confirmation = { state: query.get('state'), issuer: query.get('iss'), code: query.get('code') };
  assert.ok(confirmation.issuer === issuer && confirmation.state && confirmation.code);
  assert.equal((await link('hub-link/confirmation', confirmation)).status, 204);
  assert.equal((await link('hub-link/confirmation', confirmation)).status, 409);
  const accepted = await session();
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json() as { subjectId: string }).subjectId, managed.ownerId);
  const tools = await fetch(managed.api + '/mcp', { method: 'POST', headers: { ...federated,
    'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(tools.status, 401, 'A linked browser credential must not authorize MCP');
  assert.equal((await fetch(api + '/account/hub-link', { method: 'DELETE', headers: { ...local, 'Idempotency-Key': randomUUID() } })).status, 204);
  assert.equal((await session()).status, 401, 'The prior hub token must lose access after unlinking');
  assert.equal((await fetch(api + '/account/session', { headers: local })).status, 200, 'The owner keeps local access');
}

export async function verifyHubFederation(page: Page, info: TestInfo, config: string) {
  const hub = JSON.parse(config) as Parameters<typeof verifyManagedClient>[1] & { project: string; config: string };
  assert.match(hub.project, /^platfolio-private-setup-[a-f0-9]{8}$/);
  const viewport = page.viewportSize();
  const methods = site + '/dashboard/account/sign-in-methods';
  const browser = page.context().browser()!;
  const managedBrowser = await browser.newContext();
  try { await verifyManagedClient(await managedBrowser.newPage(), hub); }
  finally { await managedBrowser.close(); }
  const enterHub = async (target: Page) => {
    await expect(target).toHaveURL((url) => url.href.startsWith(hub.issuer + '/protocol/openid-connect/auth'));
    await signIn(target, hub.name, hub.password);
  };
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.getByRole('link', { name: 'Sign-in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Workspace sign-in' })).toBeVisible();
  await captureLayout(page, info, 'federation-disabled');
  await page.getByRole('link', { name: 'Open account sign-in methods' }).click();
  await expect(page.getByText('Unavailable', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Link hub account' })).toHaveCount(0);
  await captureLayout(page, info, 'federation-method-disabled', { prepare: () => verifyAccountNavigation(page) });
  await page.goto(site + '/dashboard/administration?view=sign-in');
  await page.getByRole('link', { name: 'Review enabling' }).click();
  await page.getByRole('button', { name: 'Enable hub sign-in' }).click();
  await expect(page.getByRole('heading', { name: 'Hub sign-in is ready' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: 'Back to Sign-in' }).click();
  await page.getByRole('link', { name: 'Open account sign-in methods' }).click();
  await expect(page.getByRole('button', { name: 'Link hub account' })).toBeVisible();
  await expect(page.getByText('Unlinked', { exact: true })).toBeVisible();
  await captureLayout(page, info, 'federation-unlinked');

  const separate = await browser.newContext();
  try {
    const unaffiliated = await separate.newPage();
    await unaffiliated.goto(methods);
    await unaffiliated.getByRole('link', { name: 'Continue with Platfolio Hub' }).click();
    await enterHub(unaffiliated);
    await expect(unaffiliated.getByRole('status').filter({ hasText: 'This hub account has no access to this workspace.' })).toBeVisible();
    await expect(unaffiliated.locator('#kc-login')).toBeVisible();
  } finally { await separate.close(); }

  await page.getByRole('button', { name: 'Link hub account' }).click();
  await enterHub(page);
  await expect(page.getByRole('status').filter({ hasText: 'Hub account linked.' })).toBeVisible();
  await page.goto(methods);
  await expect(page.getByRole('link', { name: 'Unlink', exact: true })).toBeVisible();
  await captureLayout(page, info, 'federation-linked');

  const linkedBrowser = await browser.newContext();
  try {
    const linkedUser = await linkedBrowser.newPage();
    await linkedUser.goto(methods);
    await linkedUser.getByRole('link', { name: 'Continue with Platfolio Hub' }).click();
    await enterHub(linkedUser);
    await expect(linkedUser).toHaveURL(methods);
    await expect(linkedUser.getByText('Hub sign-in uses your existing private account.')).toBeVisible();
    const ownerWorkspace = await page.request.get(site + '/dashboard/teams/workspace');
    const linkedWorkspace = await linkedUser.request.get(site + '/dashboard/teams/workspace');
    expect(ownerWorkspace.status()).toBe(200);
    expect(linkedWorkspace.status()).toBe(200);
    const unlink = page.getByRole('link', { name: 'Unlink', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Unlink hub account?' });
    const cancel = dialog.getByRole('link', { name: 'Cancel' });
    const checkDialog = async () => {
      await expect(dialog.and(page.locator('dialog:modal'))).toBeVisible();
      await expect(cancel).toBeFocused();
    };
    const beforeDialog = page.url();
    await unlink.focus();
    await unlink.press('Enter');
    await checkDialog();
    await expect(page).toHaveURL(beforeDialog);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(unlink).toBeFocused();
    await expect(page.getByText('Linked', { exact: true })).toBeVisible();

    await page.goto(methods + '?confirm=unlink');
    await checkDialog();
    await cancel.click();
    await expect(page).toHaveURL(methods);
    await expect(unlink).toBeFocused();
    await captureLayout(page, info, 'federation-confirm-unlink', { prepare: async () => {
      await unlink.click();
      await checkDialog();
    } });
    await unlink.click();
    await dialog.getByRole('button', { name: 'Unlink hub account' }).click();
    await expect(page.getByText('Hub account unlinked.')).toBeVisible();
    await linkedUser.goto(methods);
    await expect(linkedUser.locator('#kc-login')).toBeVisible();
  } finally { await linkedBrowser.close(); }

  await promisify(execFile)('docker', ['compose', '--env-file', '/dev/null', '-p', hub.project, '-f', hub.config, 'stop', 'hub-identity']);
  await assert.rejects(fetch(hub.issuer, { signal: AbortSignal.timeout(1000) }), 'The hub issuer must be offline for the local sign-in check');
  const offline = await browser.newContext();
  try {
    const owner = await offline.newPage();
    await owner.goto(site + '/dashboard/administration?view=sign-in');
    await signIn(owner, 'owner@fixture.test', 'fixture-permanent-owner-password-9876543210');
    await expect(owner.getByRole('heading', { name: 'Workspace sign-in' })).toBeVisible();
    await owner.getByRole('link', { name: 'Review disabling' }).click();
    await owner.getByRole('button', { name: 'Disable hub sign-in' }).click();
    await expect(owner.getByRole('heading', { name: 'Hub sign-in disabled' })).toBeVisible({ timeout: 20_000 });
  } finally {
    await offline.close();
    if (viewport) await page.setViewportSize(viewport);
  }
}
