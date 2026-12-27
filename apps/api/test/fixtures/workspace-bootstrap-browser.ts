import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { generateKeyPairSync, pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium, type Page } from '@playwright/test';
import { installationBootstrap, type BootConfig } from '@platfolio/control-plane';
import { readProductContract } from '@platfolio/api-contract/product';
import { MemoryStore } from '@platfolio/contracts';
import { bindLocalServerOwnerSetup } from '../../src/server-owner-setup.ts';
import { installationOwnerHash } from '../../../identity/src/installation-owner-policy.ts';
import {
  runnerDigest, runnerRawKey, serverOwnerFingerprint, signServerOwnerSetup, type WorkspaceBootstrapPurpose,
} from '../../../../integrations/server/src/fleet/server-runner-wire.ts';
import { loopbackPorts } from './loopback-ports.ts';

const image = process.argv[2];
if (!image) throw new Error('Specify the locally built Platfolio identity image');
const execute = promisify(execFile);
const docker = (...args: string[]) => execute('docker', args, { timeout: 60_000 });
const root = await mkdtemp(join(tmpdir(), 'platfolio-workspace-bootstrap-'));
const browser = await chromium.launch();
const callback = createServer((_request, response) => response.end('Platfolio workspace sign-in verified'));
await new Promise<void>((ready, reject) => callback.once('error', reject).listen(0, '127.0.0.1', ready));
const callbackPort = callback.address();
assert.ok(callbackPort && typeof callbackPort !== 'string');
const site = 'http://127.0.0.1:' + callbackPort.port;
const ownerEmail = 'owner@example.test';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');

function storedVerifier(password: string) {
  const salt = randomBytes(installationOwnerHash.saltBytes);
  return {
    verifier: pbkdf2Sync(password, salt, installationOwnerHash.iterations, installationOwnerHash.bits / 8, 'sha256').toString('base64'),
    salt: salt.toString('base64'),
  };
}

async function openSignIn(page: Page, target: string, username: string, password: string) {
  await page.goto(target, { waitUntil: 'domcontentloaded' });
  if (new URL(page.url()).origin === site) throw new Error('Unexpected existing workspace browser session');
  await page.locator('#username').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#kc-login').click();
}

async function rotate(target: string, username: string, temporary: string, admin: boolean) {
  const session = await browser.newContext();
  const replacement = randomBytes(32).toString('base64url');
  const expected = (url: URL) => admin ? url.pathname.startsWith('/admin/master/console') : url.origin === site && url.pathname === '/callback';
  try {
    const page = await session.newPage();
    await openSignIn(page, target, username, temporary);
    await page.getByRole('heading', { name: 'Choose a new password' }).waitFor();
    await page.getByLabel('New password', { exact: true }).fill(replacement);
    await page.getByLabel('Confirm new password', { exact: true }).fill(replacement);
    await page.getByRole('button', { name: 'Save new password' }).click();
    await page.waitForURL(expected);
    await session.clearCookies();
    await openSignIn(page, target, username, temporary);
    await page.getByText(/invalid username or password/i).waitFor();
    const [, who] = await Promise.all([
      openSignIn(page, target, username, replacement),
      admin ? page.waitForResponse(response =>
        new URL(response.url()).pathname === '/admin/master/console/whoami' && response.ok()) : undefined,
    ]);
    await page.waitForURL(expected);
    if (who) {
      const authorization = await who.request().headerValue('authorization');
      assert.ok(authorization);
      const response = await fetch(new URL('/admin/realms/platfolio', target), { headers: { Authorization: authorization } });
      assert.equal(response.status, 200);
      const realm = await response.json() as Record<string, unknown>;
      assert.equal(realm.ssoSessionIdleTimeout, 604800);
      assert.equal(realm.ssoSessionIdleTimeoutRememberMe, 604800);
    }
  } finally {
    await session.close();
  }
}

try {
  for (const provider of ['server', 'railway'] as const) {
    const [port] = await loopbackPorts(1);
    assert.ok(port);
    const identity = 'http://127.0.0.1:' + port;
    const providerName = 'platfolio-workspace-' + provider + '-' + randomBytes(4).toString('hex');
    const operator = randomUUID();
    const setupSecret = randomBytes(32).toString('hex');
    const webSecret = randomBytes(32).toString('hex');
    const workspace = {
      hubSite: 'https://hub.example.test', hubApi: 'https://hub-api.example.test', teamId: 'fixture-team',
      spokeId: 'fixture-workspace', bindingRevision: 1, runnerId: 'fixture-runner', placementId: 'fixture-placement',
      owner: serverOwnerFingerprint(ownerEmail), site, api: 'https://api.workspace.example.test', identity,
    };
    const trust = { ...workspace, issuerKey: runnerRawKey(publicKey) };
    const bootstrap = installationBootstrap(randomBytes(32).toString('base64url'));
    const record = { teamId: workspace.teamId, id: workspace.spokeId, personId: 'fixture-owner' };
    const passwords = provider === 'railway' ? {
      owner: bootstrap.password(record, 'production'), admin: bootstrap.password(record, 'production', 'identity-admin'),
    } : { owner: randomBytes(36).toString('base64url'), admin: randomBytes(36).toString('base64url') };
    const owner = provider === 'railway' ? await bootstrap.verifier(record, 'production') : storedVerifier(passwords.owner);
    const admin = provider === 'railway' ? await bootstrap.verifier(record, 'production', 'identity-admin') : storedVerifier(passwords.admin);
    const env = {
      PLATFOLIO_DEPLOY_PROFILE: 'spoke', PLATFOLIO_SITE_ORIGIN: site, PLATFOLIO_INSTALL_OWNER_EMAIL: ownerEmail,
      PLATFOLIO_INSTALL_OWNER_SUBJECT: operator, PLATFOLIO_PRIVATE_SETUP_KEY: setupSecret,
      PLATFOLIO_INSTALL_OWNER_VERIFIER: owner.verifier, PLATFOLIO_INSTALL_OWNER_SALT: owner.salt,
      PLATFOLIO_IDENTITY_ADMIN_VERIFIER: admin.verifier, PLATFOLIO_IDENTITY_ADMIN_SALT: admin.salt,
      JAVA_OPTS_KC_HEAP: '-Xms128m -Xmx512m',
      ...(provider === 'server' ? { PLATFOLIO_SERVER_OWNER_SETUP: JSON.stringify(trust) } : {}),
    };
    const envFile = join(root, 'identity.env');
    await writeFile(envFile, Object.entries(env).map(([name, value]) => name + '=' + value).join('\n') + '\n', { mode: 0o600 });
    try {
      await docker('run', '--detach', '--rm', '--name', providerName, '--memory', '1700m', '--cpus', '3',
        '--env-file', envFile, '-p', '127.0.0.1:' + port + ':8080', image, 'start-private', '--http-enabled=true',
        '--db=dev-file', '--hostname=' + identity);
      const realm = identity + '/realms/platfolio';
      let ready = false;
      for (let attempt = 0; attempt < 120 && !ready; attempt++) {
        ready = await fetch(realm, { signal: AbortSignal.timeout(1000) }).then(result => result.ok, () => false);
        if (!ready) await delay(500);
      }
      assert.ok(ready, 'The local private identity service did not start');
      const ownerTarget = new URL(realm + '/protocol/openid-connect/auth');
      const verifier = randomBytes(32).toString('base64url');
      ownerTarget.search = new URLSearchParams({ client_id: 'platfolio-web', redirect_uri: site + '/callback', response_type: 'code',
        scope: 'openid', code_challenge: Buffer.from(runnerDigest(verifier).slice(7), 'hex').toString('base64url'), code_challenge_method: 'S256' }).toString();
      const adminTarget = identity + '/admin/master/console/';

      let ownerPassword = passwords.owner;
      let adminPassword = passwords.admin;
      let serverStatus: (() => Promise<{ owner: string; identity_admin: string }>) | undefined;
      if (provider === 'server') {
        await writeFile(join(root, 'owner'), passwords.owner, { mode: 0o600 });
        await writeFile(join(root, 'identity_admin'), JSON.stringify({ ...admin, password: passwords.admin }), { mode: 0o600 });
        const docs = (name: string) => readFile(new URL('../../../../design/' + name, import.meta.url), 'utf8');
        const [openapi, sitemap, mcp] = await Promise.all(['openapi.yaml', 'sitemap.yaml', 'mcp.yaml'].map(docs));
        const contract = readProductContract({ openapi: openapi!, sitemap: sitemap!, mcp: mcp! });
        const [exchange, , reveal, observe] = bindLocalServerOwnerSetup(contract, new MemoryStore().serverRunners, {
          issuer: realm, customerLaunch: { ownerSubject: operator, teamId: 'team-' + operator }, privateSetupKey: setupSecret,
        } as BootConfig, { ...env, PLATFOLIO_WEB_SESSION_KEY: webSecret }, workspace.spokeId, site, workspace.api, fetch, Date.now, root);
        assert.ok(exchange && reveal && observe);
        const authorization = 'Bearer ' + webSecret;
        serverStatus = async () => {
          const result = await observe.request(new Request(workspace.api + observe.path, { headers: { Authorization: authorization } }));
          assert.equal(result.status, 200);
          return result.json() as Promise<{ owner: string; identity_admin: string }>;
        };
        async function disclose(purpose: WorkspaceBootstrapPurpose) {
          const at = Date.now();
          const ticket = signServerOwnerSetup({ ...workspace, credentialPurpose: purpose,
            id: randomUUID(), browserChallenge: runnerDigest(verifier), issuedAt: at, expiresAt: at + 180_000 }, privateKey);
          const accepted = await exchange!.request(new Request(workspace.api + exchange!.path, {
            method: 'POST', headers: { Origin: site }, body: JSON.stringify({ ticket, browserVerifier: verifier }),
          }));
          assert.equal(accepted.status, 204);
          const response = await reveal!.request(new Request(workspace.api + reveal!.path, {
            method: 'POST', headers: { Origin: site, Authorization: authorization, 'X-Platfolio-Bootstrap-Purpose': purpose,
              Cookie: accepted.headers.get('Set-Cookie')!.split(';')[0]! },
          }));
          assert.equal(response.status, 200);
          const disclosed = await response.json() as { username: string; temporaryPassword: string };
          assert.equal(disclosed.username, purpose === 'owner' ? ownerEmail : 'admin');
          return disclosed.temporaryPassword;
        }
        ownerPassword = await disclose('owner');
        adminPassword = await disclose('identity_admin');
      }
      await rotate(ownerTarget.href, ownerEmail, ownerPassword, false);
      if (serverStatus) assert.deepEqual(await serverStatus(), { owner: 'complete', identity_admin: 'available' });
      await rotate(adminTarget, 'admin', adminPassword, true);
      if (serverStatus) assert.deepEqual(await serverStatus(), { owner: 'complete', identity_admin: 'complete' });
      console.log(provider + ' owner and Keycloak administrator rotated their own temporary passwords and signed in again');
    } finally {
      await docker('stop', providerName).catch(() => undefined);
    }
  }
} finally {
  await browser.close();
  await new Promise<void>(done => callback.close(() => done()));
  await rm(root, { recursive: true });
}
