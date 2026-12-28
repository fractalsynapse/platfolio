import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createIdentityFixture, dropSchema } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { marketplaceCredentialDigest, marketplaceEnrollmentPlacement, sharedServiceDiscoveryPath,
  spokeMarketplaceEnrollment, type SharedServiceQuery } from '@platfolio/workspaces/marketplace-enrollment';
import { customerMarketplaceConnection } from '../../../packages/deployments/src/hosting/customer-marketplace-connection.ts';
import type { MarketplaceGrant } from '../../../packages/deployments/src/hosting/customer-openbao.ts';
import { productGateway } from '../src/product.ts';
import { verifyServiceRelayThroughHttp } from './fixtures/service-relay-acceptance.ts';
import { verifySpokeServiceRequests } from './fixtures/spoke-service-request-acceptance.ts';

test('live hub scope limits what a spoke worker can discover, with replay and disconnect checks', async (t) => {
  const identity = createIdentityFixture();
  const secret = randomBytes(32).toString('base64url');
  const hub = 'https://services.fixture.test';
  const database = process.env.PLATFOLIO_DB_URL;
  const schema = 'service_bridge_' + randomUUID().replaceAll('-', '');
  if (database) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  const env = { PLATFOLIO_INSTALLATION_ID: 'fixture-hub', PLATFOLIO_DEPLOY_PROFILE: 'hub',
    PLATFOLIO_API_ORIGIN: hub, PLATFOLIO_SITE_ORIGIN: hub, PLATFOLIO_IDENTITY_ISSUER: identity.issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: identity.audience, PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs',
    PLATFOLIO_HUB_BOOTSTRAP_KEY: secret, PLATFOLIO_CROSS_SPOKE_SERVICES: 'on', HOST: '127.0.0.1', PORT: '0' };
  const config = configFromEnv(env);
  const keys: typeof fetch = async () => Response.json({ keys: [identity.jwk] });
  const app = await boot(config, keys, [productGateway(config, env, keys)]);
  t.after(async () => { await app.stop(); if (database) await dropSchema(database, schema); });
  const { store } = app.ctx;
  const base = 'http://127.0.0.1:' + String(app.address.port);
  const path = sharedServiceDiscoveryPath;

  async function enroll(name: string, allowRelayKeyWrite = false, existingTeamId?: string) {
    const actor = await store.resolvePerson({ issuer: identity.issuer, subject: name });
    assert.ok(actor.ok);
    const placement = { spokeId: randomUUID(), intentId: randomUUID(), hubTeamId: existingTeamId ?? 'team-' + name,
      actorId: actor.value.person.id, hub };
    const { hubTeamId, spokeId } = placement;
    if (!existingTeamId) assert.ok((await store.seedInstallationTeam({ id: hubTeamId, personId: placement.actorId, name, displayName: name })).ok);
    const proof = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, placement), hub);
    const registryDigest = marketplaceCredentialDigest(proof.credential);
    assert.ok(await store.issueMarketplaceEnrollment(hubTeamId, spokeId, 'fixture-code', new Date(Date.now() + 60_000).toISOString()));
    assert.ok(await store.redeemMarketplaceEnrollment(spokeId, 'fixture-code', registryDigest, new Date().toISOString()));
    let grant: MarketplaceGrant = { hub, installationId: spokeId, credential: proof.credential, claimed: true };
    let version = 1;
    const worker = customerMarketplaceConnection(hub, {
      status: async () => 'ready', readMarketplaceGrant: async () => ({ grant, version }),
      async writeMarketplaceGrant(next, expected) {
        assert.ok(allowRelayKeyWrite, 'Discovery must not write to Vault');
        assert.equal(expected, version++);
        grant = next;
      },
    }, async (resource, init) => {
      const url = new URL(String(resource));
      assert.equal(url.origin, hub);
      // Both spokes and the hub boot in this process. Synchronous startup can
      // outlast an idle loopback socket before the client processes its close.
      const headers = new Headers(init?.headers);
      headers.set('Connection', 'close');
      return fetch(new URL(url.pathname + url.search, base), { ...init, headers });
    }, proof);
    return { placement, proof, worker, registryDigest, keyWrites: () => version - 1 };
  }

  const provider = await enroll('provider');
  const consumer = await enroll('consumer');
  const outsider = await enroll('outsider');
  const requestKey = 'fixture-service-publish';
  const advertisement: components['schemas']['ServiceAdvertisement'] = { serviceId: 'identity-selected', name: 'Selected identity',
    capability: 'oidc', version: '1', description: 'Reviewed identity service', availability: 'connect_running',
    audience: 'allowed_teams', allowedHubTeamIds: [consumer.placement.hubTeamId] };
  const publicAd = { ...advertisement, serviceId: 'identity-public', name: 'Public identity', audience: 'public' as const };
  delete publicAd.allowedHubTeamIds;
  function publish(input: typeof advertisement, token = provider.proof.sharedServicePublicationProof({ ...input, requestKey }),
    serviceId = input.serviceId) {
    return fetch(base + path + '/' + serviceId, { method: 'PUT',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', 'Idempotency-Key': requestKey },
      body: JSON.stringify(input) });
  }
  const get = (query: SharedServiceQuery, token = consumer.proof.sharedServiceDiscoveryProof(query), hiddenTeam?: string) => {
    const url = new URL(base + path);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
    if (hiddenTeam) url.searchParams.set('teamId', hiddenTeam);
    return fetch(url, { headers: { authorization: 'Bearer ' + token } });
  };
  assert.equal((await fetch(base + path)).status, 401);
  assert.deepEqual(await (await get({})).json(), { items: [] });
  assert.equal((await publish(advertisement, provider.proof.proof())).status, 401);
  assert.equal((await publish(advertisement, undefined, 'mismatched-service')).status, 422);
  assert.equal((await publish({ ...advertisement, name: 'Modified' },
    provider.proof.sharedServicePublicationProof({ ...advertisement, requestKey }))).status, 401);
  assert.equal((await publish({ ...advertisement, availability: 'deploy_release', releaseId: 'unknown-release' })).status, 422);
  const [first, retry] = await Promise.all([publish(advertisement), publish(advertisement)]);
  assert.equal(first.status, 200);
  assert.equal(retry.status, 200);
  const published = await first.json();
  assert.deepEqual(await retry.json(), published);
  assert.deepEqual(published, { id: advertisement.serviceId, name: advertisement.name, capability: 'oidc', version: '1',
    audience: 'allowed_teams', availability: 'connect_running', publicationState: 'published' });
  assert.equal((await publish({ ...advertisement, name: 'Alternate' })).status, 409);
  assert.equal((await publish(advertisement, outsider.proof.sharedServicePublicationProof({ ...advertisement, requestKey }))).status, 404);
  assert.equal((await publish(publicAd)).status, 200);

  const page1 = await consumer.worker.sharedServices({ capability: 'oidc', limit: 1 });
  assert.equal(page1.status, 200);
  const { items, nextCursor } = page1.body as components['schemas']['ServiceContractPage'];
  assert.deepEqual(items.map(({ id }) => id), [publicAd.serviceId]);
  assert.ok(nextCursor);
  const page2 = await consumer.worker.sharedServices({ capability: 'oidc', limit: 1, cursor: nextCursor });
  assert.deepEqual(page2.body, { items: [published] });
  const outsiderProof = outsider.proof.sharedServiceDiscoveryProof({ capability: 'oidc', limit: 1, cursor: nextCursor });
  assert.equal((await get({ capability: 'oidc', limit: 1, cursor: nextCursor }, outsiderProof)).status, 400);
  const filter = { serviceId: advertisement.serviceId };
  const forbidden = await get(filter, outsider.proof.sharedServiceDiscoveryProof(filter), consumer.placement.hubTeamId);
  assert.deepEqual(await forbidden.json(), { items: [] });
  assert.equal((await get(filter, consumer.proof.sharedServiceDiscoveryProof({}))).status, 401);
  assert.deepEqual((await consumer.worker.sharedServices(filter)).body, { items: [published] });
  assert.deepEqual((await consumer.worker.sharedServices({ contractVersion: '2' })).body, { items: [] });
  const profile = await store.updateTeamPresentation({ teamId: provider.placement.hubTeamId, actorId: provider.placement.actorId, revision: 0,
    profile: { displayName: 'Public service publisher', public: true, bio: 'Not included in discovery' },
    proof: { id: randomUUID(), contentHash: 'sha256:' + 'c'.repeat(64) } });
  assert.ok(profile.ok);
  const providerProfile = { handle: 'provider', displayName: 'Public service publisher', public: true };
  assert.deepEqual((await consumer.worker.sharedServices(filter)).body, { items: [{ ...published, provider: providerProfile }] });
  assert.deepEqual((await outsider.worker.sharedServices(filter)).body, { items: [] });

  const retirementKey = randomUUID();
  const withdrawal = { ...filter, requestKey: retirementKey };
  const retire = (token: string, serviceId = withdrawal.serviceId, key = retirementKey) => fetch(base + path + '/' + serviceId, {
    method: 'DELETE', headers: { authorization: 'Bearer ' + token, 'Idempotency-Key': key },
  });
  const verifyRelayRevoked = await verifyServiceRelayThroughHttp(base, { id: advertisement.serviceId, version: advertisement.version }, provider, consumer, outsider,
    async () => {
      const token = provider.proof.sharedServiceWithdrawalProof(withdrawal);
      assert.equal((await retire(provider.proof.sharedServicePublicationProof({ ...advertisement, requestKey: retirementKey }))).status, 401);
      assert.equal((await retire(token, publicAd.serviceId)).status, 401);
      assert.equal((await retire(token, withdrawal.serviceId, randomUUID())).status, 401);
      assert.equal((await retire(consumer.proof.sharedServiceWithdrawalProof(withdrawal))).status, 404);
      const anotherInstallation = await enroll('provider-sibling', false, provider.placement.hubTeamId);
      assert.equal((await retire(anotherInstallation.proof.sharedServiceWithdrawalProof(withdrawal))).status, 404);
      const retired = { ...published, publicationState: 'retired' };
      assert.deepEqual(await provider.worker.withdrawService(withdrawal.serviceId, retirementKey), { status: 200, body: retired });
      const replay = await retire(token);
      assert.equal(replay.status, 200);
      assert.deepEqual(await replay.json(), retired);
      assert.deepEqual((await consumer.worker.sharedServices(filter)).body, { items: [] });
      assert.ok(!(await store.serviceAdvertisements.forTeams([consumer.placement.hubTeamId]))
        .some((record) => record.advertisement.serviceId === withdrawal.serviceId));
      assert.equal((await publish(advertisement)).status, 409);
      const sibling = await consumer.worker.sharedServices({ serviceId: publicAd.serviceId });
      assert.deepEqual(sibling.body, { items: [{ id: publicAd.serviceId, name: publicAd.name, capability: publicAd.capability,
        version: publicAd.version, audience: publicAd.audience, availability: publicAd.availability, publicationState: 'published', provider: providerProfile }] });
    });
  const workerEnrollment = await enroll('worker-relay', true);
  const workerKey = await workerEnrollment.worker.registerServiceRelay();
  assert.ok(workerKey);
  assert.deepEqual(await workerEnrollment.worker.registerServiceRelay(), workerKey);
  assert.equal(workerEnrollment.keyWrites(), 1);
  const inbox = await workerEnrollment.worker.serviceRelay({ kind: 'inbox', limit: 1 });
  assert.deepEqual(inbox, { status: 200, body: { items: [] } });

  await verifySpokeServiceRequests(t, await enroll('request-provider', true), await enroll('request-consumer', true), database);

  assert.ok(await store.revokeMarketplaceCredential(consumer.placement.spokeId, consumer.registryDigest));
  await verifyRelayRevoked();
  assert.equal((await consumer.worker.sharedServices(filter)).status, 404);
  assert.ok(await store.revokeMarketplaceCredential(provider.placement.spokeId, provider.registryDigest));
  assert.equal((await retire(provider.proof.sharedServiceWithdrawalProof(withdrawal))).status, 404);
  assert.deepEqual((await outsider.worker.sharedServices({})).body, { items: [] });
});
