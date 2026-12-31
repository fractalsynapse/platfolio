import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { approvedProductContribution, readProductContract } from '@platfolio/api-contract/product';
import { MemoryStore } from '@platfolio/contracts';
import type { BootConfig } from '@platfolio/control-plane';
import { runtimeIntegrationManifest } from '../../../packages/contracts/src/runtime-integration.ts';
import { runnerDigest, runnerRawKey, serverOwnerFingerprint, signServerOwnerSetup }
  from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { bindLocalServerOwnerSetup } from '../src/server-owner-setup.ts';
import { productContributionPolicy } from '../src/product-contribution.ts';

const read = (file: string) => readFileSync(new URL('../../../design/' + file, import.meta.url), 'utf8');

test('pinned staging Server predecessors retain their reviewed Fleet contributions during upgrades', () => {
  const contract = readProductContract({ openapi: read('openapi.yaml'), mcp: read('mcp.yaml'), sitemap: read('sitemap.yaml') });
  const source = JSON.parse(readFileSync(new URL('../../../integrations/server/package.json', import.meta.url), 'utf8'));
  const contribution = approvedProductContribution(contract, source.name)!;
  const accepts = productContributionPolicy(contract);
  const predecessors = [
    ['0.0.0-staging.51873337855.1', 'sha256:3e5678eb7e37d8b4cee58acdfe19bfb51fab312771e994d15ef71f9b5603edf6'],
    ['0.0.0-staging.51924299736.1', 'sha256:eaa5e899507d1f8ce69789aaca67a29285fde56f145107d6199d82702d0f928b'],
    ['0.0.0-staging.52140527958.1', 'sha256:21e571f8b1eb16bf08d997c796d16eecb4f0b33feab428f5d294fcbcaccc732f'],
    ['0.0.0-staging.52153894768.1', 'sha256:21e571f8b1eb16bf08d997c796d16eecb4f0b33feab428f5d294fcbcaccc732f'],
    ['0.0.0-staging.52184769118.1', 'sha256:0dcad487d4cf19d687545087b435d53d1de532a931383b2638f09440445e589c'],
    ['0.0.0-staging.52903765089.2', 'sha256:683ed9acec9c70988d95138284f78e8e57083414938aa6b79b9d074be9073e8c'],
  ] as const;
  for (const [version, schemaDigest] of predecessors) {
    const manifest = runtimeIntegrationManifest.parse({ ...source, version,
      platfolioIntegration: { ...source.platfolioIntegration, productContribution: { ...contribution, schemaDigest } } });
    assert.notEqual(contribution.schemaDigest, schemaDigest);
    assert.equal(accepts(manifest), true);
    assert.equal(accepts({ ...manifest, version: version.slice(0, -1) + '3' }), false);
    assert.equal(accepts({ ...manifest, version: '0.13.18' }), false);
    const installed = manifest.platfolioIntegration.productContribution!;
    const previousOperations = installed.operationIds.filter(name => name !== 'getDelegatedServerFleetRemovalCapacity');
    const previousManifest = { ...manifest, platfolioIntegration: { ...manifest.platfolioIntegration,
      productContribution: { ...installed, operationIds: previousOperations } } };
    assert.equal(accepts(previousManifest), version !== '0.0.0-staging.52903765089.2');
    assert.equal(accepts({ ...previousManifest, platfolioIntegration: { ...previousManifest.platfolioIntegration,
      productContribution: { ...previousManifest.platfolioIntegration.productContribution, schemaDigest: contribution.schemaDigest } } }), false);
    manifest.platfolioIntegration.productContribution!.operationIds.push('revealLocalServerSpokeBootstrap');
    assert.equal(accepts(manifest), false);
  }
});

test('the shared first-sign-in contract keeps Server 0.13.17 mounted during an upgrade', () => {
  const contract = readProductContract({ openapi: read('openapi.yaml'), mcp: read('mcp.yaml'), sitemap: read('sitemap.yaml') });
  const source = JSON.parse(readFileSync(new URL('../../../integrations/server/package.json', import.meta.url), 'utf8'));
  const contribution = approvedProductContribution(contract, source.name)!;
  const manifest = runtimeIntegrationManifest.parse({ ...source, version: '0.13.17', platfolioIntegration: {
    ...source.platfolioIntegration, productContribution: {
      ...contribution,
      schemaDigest: 'sha256:0f2b8dd7db72060bb5aedda1bec1045042905f7348fd04e628f7f0ec0712d291',
    },
  } });
  const accepts = productContributionPolicy(contract);
  assert.notEqual(contribution.schemaDigest, manifest.platfolioIntegration.productContribution!.schemaDigest);
  assert.equal(accepts(manifest), true);
  assert.equal(accepts({ ...manifest, version: '0.13.18' }), false);
  const earlierCandidate = { ...manifest, version: '0.0.0-staging.51402831257.1', platfolioIntegration: {
    ...manifest.platfolioIntegration, productContribution: {
      ...contribution, schemaDigest: 'sha256:347c25b00479e16ae4c6dbbd2d761899ba8f923dea53441ebe77312908814d46',
    },
  } };
  assert.equal(accepts(earlierCandidate), true);
  assert.equal(accepts({ ...earlierCandidate, version: '0.13.18' }), false);
  manifest.platfolioIntegration.productContribution!.operationIds.push('revealLocalServerSpokeBootstrap');
  assert.equal(accepts(manifest), false);
});

test('Server owner setup enforces ticket scope and single use before changing the private password', async () => {
  const contract = readProductContract({ openapi: read('openapi.yaml'), mcp: read('mcp.yaml'), sitemap: read('sitemap.yaml') });
  const key = generateKeyPairSync('ed25519');
  const { publicKey, privateKey } = key;
  const now = Date.now();
  const verifier = randomBytes(32).toString('base64url');
  const workspace = {
    hubSite: 'https://hub.example.test', hubApi: 'https://hub-api.example.test',
    spokeId: 'owner-setup-fixture', teamId: 'fixture-team', runnerId: 'fixture-runner',
    placementId: 'fixture-placement', bindingRevision: 3,
    site: 'https://workspace.private.example.test', api: 'https://workspace-api.private.example.test',
    identity: 'https://workspace-identity.private.example.test', owner: serverOwnerFingerprint('owner@example.test'),
  };
  const trust = { ...workspace, issuerKey: runnerRawKey(publicKey) };
  const secret = randomBytes(32).toString('hex');
  const siteKey = randomBytes(32).toString('hex');
  const config = { issuer: workspace.identity + '/realms/platfolio', customerLaunch: { ownerSubject: 'local-owner', teamId: 'local-workspace-team' },
    privateSetupKey: secret } as BootConfig;
  let temporary = true;
  const password = 'fixture-owner-password';
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/token')) return Response.json({ access_token: 'mock-local-keycloak-grant' });
    if (url.pathname.endsWith('/users/local-owner')) return Response.json({ requiredActions: temporary ? ['UPDATE_PASSWORD'] : [] });
    if (url.pathname.endsWith('/installation-owner-password')) {
      const value = (JSON.parse(String(init?.body)) as { password: string }).password;
      const expected = createHmac('sha256', secret).update('platfolio-server-owner-password-v1\0').update(value).digest('base64url');
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ' + expected);
      if (!temporary) return new Response(null, { status: 409 });
      if (value !== password) return new Response(null, { status: 422 });
      temporary = false;
      return new Response(null, { status: 204 });
    }
    return Response.json({});
  };
  const routes = bindLocalServerOwnerSetup(contract, new MemoryStore().serverRunners, config, {
    PLATFOLIO_SERVER_OWNER_SETUP: JSON.stringify(trust), PLATFOLIO_WEB_SESSION_KEY: siteKey,
  }, workspace.spokeId, workspace.site, workspace.api, request, () => now);
  const [exchange, finish] = routes;
  assert.ok(exchange && finish);
  const issue = (fields: object = {}) => signServerOwnerSetup({
    ...workspace, id: randomUUID(), browserChallenge: runnerDigest(verifier), issuedAt: now - 1000,
    expiresAt: now + 120_000, ...fields,
  }, privateKey);
  const redeem = (ticket: string, browserVerifier = verifier, origin = workspace.site) => exchange.request(
    new Request(workspace.api + exchange.path, {
      method: 'POST', body: JSON.stringify({ ticket, browserVerifier }), headers: { Origin: origin },
    }));
  assert.equal((await redeem(issue(), 'x'.repeat(43))).status, 403);
  assert.equal((await redeem(issue({ teamId: 'another-team' }))).status, 403);
  assert.equal((await redeem(issue({ bindingRevision: 2 }))).status, 403);
  assert.equal((await redeem(issue({ expiresAt: now }))).status, 403);
  assert.equal((await redeem(issue(), verifier, workspace.hubSite)).status, 403);

  assert.equal((await redeem(issue({ issuedAt: now + 5_001 }))).status, 403);
  assert.equal((await redeem(issue({ issuedAt: now + 3_000, expiresAt: now + 2_000 }))).status, 403);
  // The private runner can be a few seconds behind the hub.
  const ticket = issue({ issuedAt: now + 1_500 });
  const exchanges = await Promise.all([redeem(ticket), redeem(ticket)]);
  assert.deepEqual(exchanges.map(result => result.status).sort(), [204, 409]);
  const accepted = exchanges.find(result => result.ok)!;
  const handle = accepted.headers.get('set-cookie')?.match(/^__Host-platfolio-server-owner=([A-Za-z0-9_-]{43});/)?.[1];
  assert.ok(handle);
  const apply = (provided: string, value: string, localHandle = handle) => finish.request(new Request(workspace.api + finish.path, {
    method: 'POST', body: JSON.stringify({ handle: localHandle, password: value }),
    headers: { Authorization: 'Bearer ' + provided },
  }));
  assert.equal((await apply('wrong-key', password)).status, 403);
  assert.equal((await apply(siteKey, 'fixture-invalid-password')).status, 422);
  assert.equal((await apply(siteKey, password)).status, 204);
  assert.equal((await apply(siteKey, password)).status, 409);
  assert.equal((await redeem(issue())).status, 409);
});

test('discloses each workspace credential only in the intended local browser session', async t => {
  const contract = readProductContract({ openapi: read('openapi.yaml'), mcp: read('mcp.yaml'), sitemap: read('sitemap.yaml') });
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  let now = Date.now();
  const verifier = randomBytes(32).toString('base64url');
  const email = 'owner@example.test';
  const workspace = {
    hubSite: 'https://hub.example.test', hubApi: 'https://hub-api.example.test',
    spokeId: 'owner-setup-fixture', teamId: 'fixture-team', runnerId: 'fixture-runner',
    placementId: 'fixture-placement', bindingRevision: 3,
    site: 'https://workspace.private.example.test', api: 'https://workspace-api.private.example.test',
    identity: 'https://workspace-identity.private.example.test', owner: serverOwnerFingerprint(email),
  };
  const trust = { ...workspace, issuerKey: runnerRawKey(publicKey) };
  const secret = randomBytes(32).toString('hex');
  const siteKey = randomBytes(32).toString('hex');
  const config = { issuer: workspace.identity + '/realms/platfolio', customerLaunch: { ownerSubject: 'local-owner', teamId: 'local-workspace-team' },
    privateSetupKey: secret } as BootConfig;
  const root = await mkdtemp(join(tmpdir(), 'platfolio-bootstrap-test-'));
  t.after(() => rm(root, { recursive: true }));
  const adminVerifier = randomBytes(64);
  const ownerPassword = randomBytes(36).toString('base64url');
  const adminPassword = randomBytes(36).toString('base64url');
  await writeFile(join(root, 'owner'), ownerPassword);
  await writeFile(join(root, 'identity_admin'), JSON.stringify({ verifier: adminVerifier.toString('base64'), password: adminPassword }));
  let ownerActive = true;
  let adminActive = true;
  let adminManaged = true;
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'http://identity.local');
    const owner = url.pathname.endsWith('/installation-owner-bootstrap');
    const expected = createHmac('sha256', owner ? secret : adminVerifier)
      .update(owner ? 'platfolio-server-owner-status-v1' : 'platfolio-identity-admin-status-v1').digest('base64url');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ' + expected);
    if (owner) return Response.json({ username: email, temporaryPasswordActive: ownerActive });
    assert.ok(url.pathname.endsWith('/identity-administrator'));
    return adminManaged ? Response.json({ temporaryPasswordActive: adminActive }) : Response.json({ managed: false }, { status: 404 });
  };
  const [exchange, replace, reveal, status] = bindLocalServerOwnerSetup(contract, new MemoryStore().serverRunners, config, {
    PLATFOLIO_SERVER_OWNER_SETUP: JSON.stringify(trust), PLATFOLIO_WEB_SESSION_KEY: siteKey,
    PLATFOLIO_INTERNAL_IDENTITY_ORIGIN: 'http://identity.local',
  }, workspace.spokeId, workspace.site, workspace.api, request, () => now, root);
  assert.ok(exchange && replace && reveal && status);
  const issue = (credentialPurpose: 'owner' | 'identity_admin', overrides: object = {}) => signServerOwnerSetup({
    ...workspace, credentialPurpose, id: randomUUID(), browserChallenge: runnerDigest(verifier), issuedAt: now - 1000,
    expiresAt: now + 120_000, ...overrides,
  }, privateKey);
  const redeem = (ticket: string) => exchange.request(new Request(workspace.api + exchange.path, {
    method: 'POST', body: JSON.stringify({ ticket, browserVerifier: verifier }), headers: { Origin: workspace.site },
  }));
  const authorization = 'Bearer ' + siteKey;
  const disclose = (purpose: string, cookie: string, bearer = authorization) => reveal.request(new Request(workspace.api + reveal.path, {
    method: 'POST', headers: { Origin: workspace.site, Cookie: cookie, Authorization: bearer, 'X-Platfolio-Bootstrap-Purpose': purpose },
  }));
  const observe = (bearer: string) => status.request(new Request(workspace.api + status.path, { headers: { Authorization: bearer } }));
  assert.equal((await observe('Bearer unknown')).status, 403);
  assert.deepEqual(await (await observe(authorization)).json(), { owner: 'available', identity_admin: 'available' });
  assert.equal((await redeem(issue('owner', { placementId: 'another-placement' }))).status, 403);
  const ownerTicket = issue('owner');
  const ownerSetup = await redeem(ownerTicket);
  const adminSetup = await redeem(issue('identity_admin'));
  assert.equal(ownerSetup.status, 204);
  assert.equal(adminSetup.status, 204);
  assert.equal((await redeem(ownerTicket)).status, 409);
  const ownerCookie = ownerSetup.headers.get('set-cookie')!.split(';')[0]!;
  const adminCookie = adminSetup.headers.get('set-cookie')!.split(';')[0]!;
  assert.equal((await disclose('identity_admin', ownerCookie)).status, 403);
  assert.equal((await disclose('owner', ownerCookie, 'Bearer unknown')).status, 403);
  assert.equal((await disclose('owner', adminCookie.replace('-identity_admin=', '-owner='))).status, 403);
  assert.equal((await replace.request(new Request(workspace.api + replace.path, { method: 'POST', headers: { Authorization: authorization },
    body: JSON.stringify({ handle: ownerCookie.split('=')[1], password: 'fixture-new-owner-password' }) }))).status, 409);
  const disclosure = await disclose('owner', ownerCookie);
  assert.equal(disclosure.headers.get('cache-control'), 'no-store');
  assert.equal(((await disclosure.json()) as { temporaryPassword: string }).temporaryPassword, ownerPassword);
  const retry = await (await disclose('owner', ownerCookie)).json() as { temporaryPassword: string };
  assert.equal(retry.temporaryPassword, ownerPassword);
  const admin = await (await disclose('identity_admin', adminCookie)).json() as { temporaryPassword: string; consoleUrl: string };
  assert.equal(admin.temporaryPassword, adminPassword);
  assert.equal(admin.consoleUrl, workspace.identity + '/admin/master/console/');
  ownerActive = false;
  assert.equal((await disclose('owner', ownerCookie)).status, 409);
  assert.equal((await disclose('identity_admin', adminCookie)).status, 200);
  now += 120_001;
  assert.equal((await disclose('identity_admin', adminCookie)).status, 403);
  adminActive = false;
  assert.deepEqual(await (await observe(authorization)).json(), { owner: 'complete', identity_admin: 'complete' });
  adminManaged = false;
  assert.equal((await redeem(issue('identity_admin'))).status, 409);
  assert.deepEqual(await (await observe(authorization)).json(), { owner: 'complete', identity_admin: 'unmanaged' });
});
