import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, type Browser } from '@playwright/test';

const loopback = (port: number) => 'http://127.0.0.1:' + port;

async function localPorts(count: number) {
  const sockets = Array.from({ length: count }, () => createServer());
  try {
    return await Promise.all(sockets.map((socket) => new Promise<number>((resolve, reject) => {
      socket.once('error', reject);
      socket.listen(0, '127.0.0.1', () => {
        const address = socket.address();
        if (!address || typeof address === 'string') reject(new Error('Could not reserve a loopback port.'));
        else resolve(address.port);
      });
    })));
  } finally {
    await Promise.all(sockets.map((socket) => new Promise<void>((resolve) => socket.close(() => resolve()))));
  }
}

function binding(role: 'source' | 'destination', keycloak: string, port: number, databasePort: number) {
  const realm = `starter-${role}`;
  const issuer = `${keycloak}/realms/${realm}`;
  const origin = loopback(port);
  const callback = `${origin}/auth/callback`;
  const clientSecret = randomBytes(32).toString('hex');
  const user = { id: randomUUID(), username: `${role}-reader`, password: randomBytes(24).toString('hex') };
  const environment = { OIDC_ISSUER: issuer, OIDC_JWKS_URI: `${issuer}/protocol/openid-connect/certs`,
    OIDC_CLIENT_ID: realm, OIDC_REDIRECT_URI: callback, OIDC_CLIENT_SECRET: clientSecret };
  const configuration = {
    realm, enabled: true, sslRequired: 'none',
    clients: [{ clientId: realm, enabled: true, protocol: 'openid-connect', secret: clientSecret, publicClient: false,
      standardFlowEnabled: true, directAccessGrantsEnabled: false, redirectUris: [callback],
      attributes: { 'pkce.code.challenge.method': 'S256' } }],
    users: [{ id: user.id, username: user.username, enabled: true, emailVerified: true, email: `${user.username}@example.test`,
      firstName: 'Starter', lastName: 'Reader', credentials: [{ type: 'password', value: user.password, temporary: false }] }],
  };
  return { realm, issuer, origin, callback, port, databasePort, user, environment, configuration };
}

type Binding = ReturnType<typeof binding>;

export async function prepareHandoverIdentity(directory: string) {
  const [identityPort, sourcePort, destinationPort, sourceDatabase, destinationDatabase] = await localPorts(5);
  const keycloak = loopback(identityPort!);
  const source = binding('source', keycloak, sourcePort!, sourceDatabase!);
  const destination = binding('destination', keycloak, destinationPort!, destinationDatabase!);
  await mkdir(directory, { mode: 0o700 });
  await Promise.all([source, destination].map(({ realm, configuration }) =>
    writeFile(join(directory, `${realm}-realm.json`), JSON.stringify(configuration), { mode: 0o600, flag: 'wx' })));
  return { keycloak, identityPort, source, destination };
}

export async function waitForHandoverIdentity(bindings: readonly Binding[], signal: AbortSignal) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const ready = await Promise.all(bindings.map(async ({ issuer }) => {
      try {
        const response = await fetch(`${issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(2000) });
        if (!response.ok) return false;
        const discovery = await response.json();
        return typeof discovery === 'object' && discovery !== null && 'issuer' in discovery && discovery.issuer === issuer;
      } catch { return false; }
    }));
    if (ready.every(Boolean)) return;
    await delay(500, undefined, { signal });
  }
  throw new Error('The isolated application realms did not become ready.');
}

async function signIn(browser: Browser, binding: Binding) {
  const context = await browser.newContext();
  const page = await context.newPage();
  assert.equal((await context.request.get(`${binding.origin}/api/session`)).status(), 401);
  await page.goto(binding.origin);
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  const authorize = new URL(page.url());
  assert.equal(authorize.origin + authorize.pathname, binding.issuer + '/protocol/openid-connect/auth');
  assert.equal(authorize.searchParams.get('redirect_uri'), binding.callback);
  assert.equal(authorize.searchParams.get('client_id'), binding.environment.OIDC_CLIENT_ID);
  await page.locator('#username').fill(binding.user.username);
  await page.locator('#password').fill(binding.user.password);
  await page.locator('#kc-login').click();
  await page.waitForURL(binding.origin + '/');
  const session = await context.request.get(`${binding.origin}/api/session`);
  assert.equal(session.status(), 200);
  assert.deepEqual(await session.json(), { signedIn: true, subject: binding.user.id });
  return (await context.cookies(binding.origin)).find(({ name }) => name === 'starter_session');
}

export async function verifyHandoverIdentity(source: Binding, destination: Binding) {
  const browser = await chromium.launch();
  try {
    const sourceSession = await signIn(browser, source);
    assert.ok(sourceSession);
    await signIn(browser, destination);
    const crossSession = await fetch(`${destination.origin}/api/session`, { signal: AbortSignal.timeout(3000),
      headers: { cookie: `${sourceSession.name}=${sourceSession.value}` } });
    assert.equal(crossSession.status, 401, 'The source app session must not be accepted at the destination.');
    const start = await fetch(`${source.origin}/login`, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
    assert.equal(start.status, 302);
    const redirect = start.headers.get('location');
    assert.ok(redirect);
    const wrongCallback = new URL(redirect);
    wrongCallback.searchParams.set('redirect_uri', destination.callback);
    const refused = await fetch(wrongCallback, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
    assert.equal(refused.status, 400, 'The source client must reject the destination callback.');
  } finally { await browser.close(); }
}
