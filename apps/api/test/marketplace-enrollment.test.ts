import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createIdentityFixture, dropSchema } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { marketplaceEnrollmentPlacement, marketplaceEnrollmentPath, spokeMarketplaceEnrollment } from '@platfolio/workspaces/marketplace-enrollment';
import { customerMarketplaceConnection } from '../../../scripts/customer-marketplace-connection.ts';
import type { MarketplaceGrant } from '../../../scripts/customer-openbao.ts';
import { productGateway } from '../src/product.ts';
import { seedMarketplaceLaunch } from './fixtures/marketplace-launch.ts';

test('the spoke worker redeems one approved hub launch, reads its catalog, and observes revocation', async (t) => {
  const identity = createIdentityFixture();
  const issuer = identity.issuer;
  const secret = randomBytes(32).toString('base64url');
  const hub = 'https://hub.fixture.test';
  const env = { PLATFOLIO_INSTALLATION_ID: 'fixture-hub', PLATFOLIO_INSTALLATION_ROLE: 'hub',
    PLATFOLIO_API_ORIGIN: hub, PLATFOLIO_SITE_ORIGIN: hub, PLATFOLIO_IDENTITY_ISSUER: issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: identity.audience, PLATFOLIO_IDENTITY_JWKS_URI: issuer + '/certs',
    PLATFOLIO_HUB_BOOTSTRAP_KEY: secret, HOST: '127.0.0.1', PORT: '0' };
  const database = process.env.PLATFOLIO_DB_URL;
  const schema = 'enrollment_' + randomUUID().replaceAll('-', '');
  if (database) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  const config = configFromEnv(env);
  const keys: typeof fetch = async () => Response.json({ keys: [identity.jwk] });
  const app = await boot(config, keys, [productGateway(config, env, keys)]);
  t.after(async () => { await app.stop(); if (database) await dropSchema(database, schema); });
  const { placement, workerConfig } = await seedMarketplaceLaunch(app.ctx.store, issuer, hub, secret);
  const proof = spokeMarketplaceEnrollment(workerConfig, hub);
  const { hubTeamId, spokeId, intentId } = placement;
  const local = 'http://127.0.0.1:' + String(app.address.port);
  let available = true;
  let lostReply = true;
  let lostRevocationReply = true;
  const bridge = (token: string, data = { spokeId, intentId }) => fetch(new URL(marketplaceEnrollmentPath, local), {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'Idempotency-Key': 'fixture-enrollment-key' },
    body: JSON.stringify(data),
  });
  assert.equal((await bridge(proof.proof(Date.now() - 70_000))).status, 401);
  assert.equal((await bridge(proof.proof(), { spokeId: randomUUID(), intentId })).status, 403);
  const wrongTeam = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, { ...placement, hubTeamId: 'foreign-team' }), hub);
  assert.equal((await bridge(wrongTeam.proof())).status, 404);
  const request: typeof fetch = async (resource, init) => {
    const url = new URL(String(resource));
    assert.equal(url.origin, hub);
    if (!available) throw new Error('fixture hub unavailable');
    const response = await fetch(new URL(url.pathname + url.search, local), init);
    if (url.pathname === marketplaceEnrollmentPath && lostReply) {
      assert.equal(response.status, 200);
      lostReply = false;
      throw new Error('fixture lost reply after hub enrollment');
    }
    if (url.pathname.endsWith('/disconnect') && lostRevocationReply) {
      assert.equal(response.status, 204);
      lostRevocationReply = false;
      throw new Error('fixture lost reply after hub revocation');
    }
    return response;
  };
  let grant: MarketplaceGrant | undefined;
  let version = 0;
  const vault = { status: async () => 'ready' as const, readMarketplaceGrant: async () => ({ grant, version }),
    writeMarketplaceGrant: async (value: MarketplaceGrant, expected: number) => { assert.equal(version++, expected); grant = value; } };
  const worker = customerMarketplaceConnection(hub, vault, request, proof);
  assert.equal((await worker.managedStatus()).state, 'unconnected');
  assert.equal(await worker.connectManaged('wrong-team', undefined, 'fixture-request-key'), 'refused');
  assert.equal(await worker.connectManaged(hubTeamId, intentId, 'fixture-request-key'), 'unavailable');
  assert.equal(grant?.claimed, false);
  assert.deepEqual(await app.ctx.store.listMarketplaceInstallations(hubTeamId), [{ installationId: spokeId, state: 'connected' }]);
  const restarted = customerMarketplaceConnection(hub, vault, request, proof);
  assert.equal(await restarted.connectManaged(hubTeamId, intentId, 'fixture-restart-key'), 'enrolled');
  assert.equal((await restarted.managedStatus()).state, 'connected');
  assert.ok((await restarted.catalog()).length);
  assert.equal(version, 2);
  available = false;
  assert.equal((await restarted.managedStatus()).state, 'failed');
  available = true;
  const endpoint = '/api/v1/marketplace/installations/';
  const revoke = (id: string, credential: string) => fetch(local + endpoint + id + '/disconnect', {
    method: 'POST', headers: { authorization: 'Bearer ' + credential },
  });
  assert.equal((await revoke(randomUUID(), proof.credential)).status, 404);
  assert.equal((await revoke(spokeId, randomBytes(32).toString('base64url'))).status, 404);
  const target = await restarted.disconnectTarget();
  assert.ok(target);
  assert.equal(target.hubTeamId, hubTeamId);
  const planId = randomUUID();
  assert.equal(await restarted.disconnectManaged(target.revision + 1, planId), 'stale');
  assert.equal((await restarted.managedStatus()).state, 'connected');
  assert.equal(await restarted.disconnectManaged(target.revision, planId), 'unavailable');
  assert.equal((await restarted.managedStatus()).state, 'revoked');
  const recovered = customerMarketplaceConnection(hub, vault, request, proof);
  assert.equal(await recovered.disconnectManaged(target.revision, planId), 'revoked');
  assert.equal(await recovered.disconnectManaged(target.revision, planId), 'revoked');
  assert.equal(await recovered.disconnectManaged(target.revision, randomUUID()), 'stale');
  assert.deepEqual(await app.ctx.store.listMarketplaceInstallations(hubTeamId), [{ installationId: spokeId, state: 'disconnected' }]);
  assert.equal((await revoke(spokeId, proof.credential)).status, 204);
  assert.equal((await bridge(proof.proof())).status, 409);
  const oldGrant = await fetch(local + endpoint + spokeId + '/catalog', {
    method: 'POST', headers: { authorization: 'Bearer ' + proof.credential },
  });
  assert.equal(oldGrant.status, 404);
  available = false;
  assert.equal((await recovered.managedStatus()).state, 'revoked');
  assert.deepEqual(await restarted.catalog(), []);
  assert.equal(await recovered.canLaunchStarter(), false);
  assert.equal((await recovered.connection()).release?.version, '0.1.0');
});
