import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readProductContract } from '@platfolio/api-contract/product';
import { MemoryStore } from '@platfolio/contracts';
import type { BootConfig } from '@platfolio/control-plane';
import { runnerDigest, runnerRawKey, serverOwnerFingerprint, signServerOwnerSetup }
  from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { bindLocalServerOwnerSetup } from '../src/server-owner-setup.ts';

const read = (file: string) => readFileSync(new URL('../../../docs/' + file, import.meta.url), 'utf8');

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

  const ticket = issue();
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
