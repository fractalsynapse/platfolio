import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import { createIdentityFixture, dropSchema, marketplacePlatformDescriptorDigest, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { marketplaceAcquisitionPath, marketplaceEnrollmentPlacement, marketplaceEnrollmentPath, spokeMarketplaceEnrollment } from '@platfolio/workspaces/marketplace-enrollment';
import { customerMarketplaceConnection } from '../../../packages/deployments/src/hosting/customer-marketplace-connection.ts';
import type { MarketplaceGrant } from '../../../packages/deployments/src/hosting/customer-openbao.ts';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';
import { seedMarketplaceLaunch } from './fixtures/marketplace-launch.ts';

test('the spoke worker redeems one approved hub launch, reads its catalog, and observes revocation', async (t) => {
  const identity = createIdentityFixture();
  const issuer = identity.issuer;
  const secret = randomBytes(32).toString('base64url');
  const hub = 'https://hub.fixture.test';
  const env = { PLATFOLIO_INSTALLATION_ID: 'fixture-hub', PLATFOLIO_DEPLOY_PROFILE: 'hub',
    PLATFOLIO_API_ORIGIN: hub, PLATFOLIO_SITE_ORIGIN: hub, PLATFOLIO_IDENTITY_ISSUER: issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: identity.audience, PLATFOLIO_IDENTITY_JWKS_URI: issuer + '/certs',
    PLATFOLIO_HUB_BOOTSTRAP_KEY: secret, PLATFOLIO_CROSS_SPOKE_SERVICES: 'on', HOST: '127.0.0.1', PORT: '0' };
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
  const bridge = (token: string, data: { spokeId: string; intentId: string } = { spokeId, intentId }) => fetch(new URL(marketplaceEnrollmentPath, local), {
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
  const platform = await app.ctx.store.createMarketplacePlatform(hubTeamId, {
    slug: 'fixture-starter', title: 'Fixture starter', variant: 'starter-template',
  });
  assert.ok(platform.ok);
  const descriptor = { platformId: platform.value.id, version: '0.1.0',
    source: { repo: 'platfolio-fixtures/source-fixture', revision: 'a'.repeat(40) },
    installer: 'compose-source@1' as const, images: [] };
  assert.equal(await app.ctx.store.publishMarketplacePlatformRelease(hubTeamId, descriptor), 'created');
  const now = new Date().toISOString();
  const releaseId = 'fixture-starter-0.1.0';
  const composeDigest = 'sha256:' + 'b'.repeat(64);
  const readPublications = app.ctx.store.readMarketplaceCatalogPublications.bind(app.ctx.store);
  t.mock.method(app.ctx.store, 'readMarketplaceCatalogPublications', async () => [...await readPublications(), {
    platform: platform.value, descriptor, visibility: 'published', publisher: 'fixture-publisher', summary: 'Fixture source starter',
    releaseId, firstPublishedAt: now, publishedAt: now, delivery: 'source', composeDigest, acquisitions: 0,
  }]);
  const requestKey = 'fixture-acquisition-key';
  const selection = { releaseId, requestKey };
  const issue = (token: string, input: { releaseId: string; orderId?: string } = { releaseId }) =>
    fetch(new URL(marketplaceAcquisitionPath, local), {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json',
        'Idempotency-Key': requestKey }, body: JSON.stringify(input),
    });
  assert.equal((await issue(proof.proof())).status, 401);
  assert.equal((await issue(proof.acquisitionProof(selection), { releaseId: 'changed-release' })).status, 401);
  assert.equal((await issue(wrongTeam.acquisitionProof(selection))).status, 404);
  assert.equal((await issue(proof.acquisitionProof({ ...selection, orderId: 'foreign-order' }), { releaseId, orderId: 'foreign-order' })).status, 404);
  const [receipt, replay] = await Promise.all([issue(proof.acquisitionProof(selection)), issue(proof.acquisitionProof(selection))]);
  assert.equal(receipt.status, 200);
  assert.equal(replay.status, 200);
  const acquired = await receipt.json() as components['schemas']['Receipt'];
  assert.deepEqual(await replay.json(), acquired);
  assert.equal(acquired.teamId, hubTeamId);
  assert.equal(acquired.releaseId, releaseId);
  assert.deepEqual(acquired.pin, { kind: 'source', digest: 'sha256:' + marketplacePlatformDescriptorDigest(descriptor),
    sourceCommit: descriptor.source.revision, composeDigest });
  assert.doesNotMatch(JSON.stringify(acquired), /source-fixture/);
  const acquiredByWorker = await restarted.acquireProduct({ releaseId }, requestKey);
  assert.equal(acquiredByWorker.status, 200);
  assert.ok('body' in acquiredByWorker);
  assert.deepEqual(acquiredByWorker.body.receipt, acquired);
  assert.equal(acquiredByWorker.body.acquisition.release.source?.repo, descriptor.source.repo);
  const readArtifacts = (installationId: string, key: string, id: string) =>
    fetch(local + '/api/v1/marketplace/installations/' + installationId + '/receipt-artifacts', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
  assert.equal((await readArtifacts(spokeId, proof.credential, 'some-other-acquisition')).status, 404);
  assert.equal((await readArtifacts(randomUUID(), proof.credential, acquired.id)).status, 404);

  available = false;
  assert.equal((await restarted.managedStatus()).state, 'failed');
  available = true;
  const endpoint = '/api/v1/marketplace/installations/';
  const revoke = (id: string, credential: string) => fetch(local + endpoint + id + '/disconnect', {
    method: 'POST', headers: { authorization: 'Bearer ' + credential },
  });
  assert.equal((await revoke(randomUUID(), proof.credential)).status, 404);
  assert.equal((await revoke(spokeId, randomBytes(32).toString('base64url'))).status, 404);
  const relayKey = await restarted.registerServiceRelay();
  const signingKey = await restarted.serviceBindingSigningKey(proof.credential);
  assert.ok(relayKey && signingKey);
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
  assert.equal((await issue(proof.acquisitionProof(selection))).status, 404);
  assert.equal((await readArtifacts(spokeId, proof.credential, acquired.id)).status, 404);
  assert.equal((await restarted.acquireProduct({ releaseId }, requestKey)).status, 409);

  available = false;
  assert.equal((await recovered.managedStatus()).state, 'revoked');
  assert.equal(await recovered.serviceRelayIdentity(), undefined);
  assert.equal(await recovered.serviceBindingSigningKey(proof.credential), undefined);
  assert.equal(await recovered.serviceBindingRevocationKey(randomUUID()), undefined);
  assert.ok(await recovered.serviceBindingRevocationKey(spokeId) === signingKey.privateKey);
  assert.deepEqual(await restarted.catalog(), []);
  assert.equal(await recovered.canLaunchStarter(), false);
  assert.equal((await recovered.connection()).release?.version, '0.1.0');
  available = true;

  const rest = createProductClient({ baseUrl: local + '/api/v2' });
  const headersFor = (subject: string, azp = 'platfolio-web') => ({
    Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', extra: { azp } }),
  });
  const readSpoke = () => rest.GET('/teams/{teamId}/spokes/{spokeId}', { headers: headersFor('launch-owner'),
    params: { path: { teamId: hubTeamId, spokeId: intentId } } });
  const before = (await readSpoke()).data;
  assert.ok(before?.evidence?.some(({ reference }) => reference === 'marketplace-disconnected'));
  const originalDeployment = await app.ctx.store.getInstallationJournal(hubTeamId, placement.actorId, intentId);
  const open = (headers = headersFor('launch-owner'), resource = intentId, key = 'marketplace-reauth-fixture-key') =>
    rest.POST('/teams/{teamId}/connections', { headers,
      params: { path: { teamId: hubTeamId }, header: { 'Idempotency-Key': key } },
      body: { integrationId: 'marketplace', label: 'Platfolio marketplace', continuation: 'marketplace-setup', resource } });
  assert.equal((await open(headersFor('unrelated-owner'))).response.status, 404);
  assert.equal((await open(headersFor('launch-owner', 'fixture-machine'))).response.status, 403);
  assert.equal((await open(headersFor('launch-owner'), randomUUID())).response.status, 404);
  const expiredId = randomUUID();
  const expired = await app.ctx.store.reserveMarketplaceReauthorization({
    id: expiredId, installationId: spokeId, teamId: hubTeamId, actorId: placement.actorId, requestKey: 'expired-fixture-key',
    now: new Date(Date.now() - 3000).toISOString(), expiresAt: new Date(Date.now() - 1000).toISOString(),
  });
  assert.ok(expired);
  assert.equal((await bridge(proof.proof(Date.now(), expiredId), { spokeId, intentId: expiredId })).status, 409);
  const [authorized, duplicate] = await Promise.all([open(), open()]);
  assert.ok(authorized.data, JSON.stringify(authorized.error));
  assert.deepEqual(duplicate.data, authorized.data);
  const renewedId = authorized.data.id;
  assert.notEqual(renewedId, intentId);
  assert.equal(authorized.data.href, 'https://fixture-spoke.up.railway.app/dashboard/setup?enrollmentIntentId=' + renewedId);
  assert.equal((await bridge(proof.proof(), { spokeId, intentId: renewedId })).status, 403);
  assert.equal((await bridge(proof.proof(Date.now(), renewedId), { spokeId: randomUUID(), intentId: renewedId })).status, 403);
  assert.equal(await recovered.connectManaged(hubTeamId, intentId, 'old-enrollment-after-revocation'), 'refused');
  lostReply = true;
  assert.equal(await recovered.connectManaged(hubTeamId, renewedId, 'new-enrollment-response-lost'), 'unavailable');
  assert.equal(grant?.revokedBy, planId);
  const retried = customerMarketplaceConnection(hub, vault, request, proof);
  assert.equal(await retried.connectManaged(hubTeamId, renewedId, 'new-enrollment-retry'), 'enrolled');
  assert.equal((await retried.managedStatus()).state, 'connected');
  assert.equal((await retried.connection()).release?.version, '0.1.0');
  assert.notEqual(grant?.credential, proof.credential);
  assert.deepEqual((await retried.serviceRelayIdentity())?.keys.public, relayKey);
  assert.equal((await retried.serviceBindingSigningKey(proof.credentialFor(renewedId)))?.publicKey, signingKey.publicKey);
  const afterRotation = await issue(proof.acquisitionProof(selection, renewedId));
  assert.equal(afterRotation.status, 200);
  assert.deepEqual(await afterRotation.json(), acquired);
  assert.equal((await revoke(spokeId, proof.credential)).status, 404);
  assert.equal(await retried.disconnectManaged(target.revision, planId), 'stale');
  assert.equal(await retried.canLaunchStarter(), true);
  const after = (await readSpoke()).data;
  assert.ok(after);
  assert.equal(after.evidence?.some(({ reference }) => reference === 'marketplace-disconnected'), false);
  assert.deepEqual(await app.ctx.store.getInstallationJournal(hubTeamId, placement.actorId, intentId), originalDeployment);

  const ociListingId = 'retained-fixture-platform';
  const imageDigest = 'sha256:' + '3'.repeat(64);
  const pin = `registry.fixture.test/releases/${ociListingId}/0.1.1/keycloak:release@${imageDigest}`;
  const oci = { platformId: ociListingId, version: '0.1.1', installer: 'compose-bundle@1', images: [pin],
    bundle: { compose: 'services: {}', inventory: 'variables: []', offer: 'free' as const,
      deployment: { configuration: 'platform: {}', services: { keycloak: pin } } } };
  assert.equal(await app.ctx.store.recoverMarketplaceCatalogRelease({
    platform: { id: ociListingId, publisherTeamId: hubTeamId, slug: 'retained-fixture', title: 'Retained fixture', variant: 'shared-service' },
    descriptor: oci, summary: 'Reviewed immutable release', sourceCommit: '4'.repeat(40), visibility: 'unlisted',
  }), 'created');
  const discovered = await rest.GET('/platforms', { params: { query: { q: 'Retained fixture' } } });
  assert.equal(discovered.response.status, 200);
  assert.deepEqual(discovered.data?.items, []);
  const listing = (await rest.GET('/platforms/{listingId}', { params: { path: { listingId: ociListingId } } })).data;
  assert.equal(listing?.status, 'unlisted');
  assert.equal(listing.kind, 'shared_service');
  const ociReleaseId = listing?.latestReleaseId;
  assert.ok(ociReleaseId);
  const release = (await rest.GET('/platforms/{listingId}/releases/{releaseId}', {
    params: { path: { listingId: ociListingId, releaseId: ociReleaseId } },
  })).data;
  assert.ok(release);
  assert.deepEqual(release.pin.images, [{ service: 'keycloak', digest: imageDigest }]);
  assert.equal(release.pin.digest, 'sha256:' + marketplacePlatformDescriptorDigest(oci));
  assert.doesNotMatch(JSON.stringify(release), /registry\.fixture\.test/);

  const mcp = new Client({ name: 'restored-catalog-verification', version: '0.1.0' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  try {
    await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', local), {
      requestInit: { headers: { Authorization: 'Bearer ' + signToken(identity, {
        audience: hub + '/mcp', scope: 'catalog:read', extra: { azp: 'fixture-mcp' },
      }) } },
    }));
    const mcpRelease = await mcp.callTool({ name: 'platfolio_get_platform_release',
      arguments: { listingId: ociListingId, releaseId: ociReleaseId } });
    assert.deepEqual(mcpRelease.structuredContent, { ok: true, result: release });
  } finally { await mcp.close(); }
  const bought = await retried.acquireProduct({ releaseId: ociReleaseId }, 'fixture-oci-acquisition');
  assert.equal(bought.status, 200);
  assert.ok('body' in bought);
  assert.deepEqual(bought.body.receipt.pin, release.pin);
  assert.deepEqual(bought.body.acquisition.release.bundle, oci.bundle);
  assert.deepEqual(await retried.acquireProduct({ releaseId: ociReleaseId }, 'fixture-oci-acquisition'), bought);
  const preserved = await issue(proof.acquisitionProof(selection, renewedId));
  assert.equal(preserved.status, 200);
  assert.deepEqual(await preserved.json(), acquired);
  assert.deepEqual(await app.ctx.store.getMarketplacePublisherRelease(hubTeamId, platform.value.id, '0.1.0'), descriptor);

});
