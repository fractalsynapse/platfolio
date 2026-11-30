import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createIdentityFixture, CustomerHostingCommandSchema, defaultIdentityConfig, FakeInfraProvider, marketplacePlatformDescriptorDigest,
  physicalServiceName, samplePlan, signToken, type MarketplacePlatformAcquisition, type StateSnapshot,
} from '@platfolio/contracts';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import type { SuccessOf } from '@platfolio/api-contract/generated/types';
import { buildCapabilities } from '../src/capabilities.ts';
import { customerLaunch } from '../src/customer-launch.ts';

const at = '2026-11-27T00:00:00Z';
const teamId = 'release-test-team';
const instanceId = 'inst-release-fixture';
const platformId = 'fixture.portal';

function fixture(version: string, hex: string) {
  const plan = samplePlan({ instanceId, teamId, provider: 'railway', planHash: hex.repeat(64) });
  for (const environment of plan.environments) {
    for (const service of environment.services) {
      service.digest = 'sha256:' + hex.repeat(64);
      service.image = 'ghcr.io/platfolio-fixtures/portal:' + version;
    }
  }
  const service = plan.environments[0]!.services[0]!;
  const descriptor = { platformId, version, installer: 'compose-bundle@1', images: [service.image + '@' + service.digest],
    bundle: { compose: 'services: {}', inventory: 'variables: []', offer: 'maintenance' as const } };
  const release = { platformId, version, descriptorDigest: marketplacePlatformDescriptorDigest(descriptor) };
  const receipt: MarketplacePlatformAcquisition = {
    id: 'receipt-' + version, teamId: 'hub-buyer', acquiredAt: at, variant: 'hosted-application', release: { ...descriptor, ...release },
  };
  return { plan, receipt, release };
}

test('private release requests adopt observed pins, preserve legacy redeploy, and enforce instance scope', async (t) => {
  const identity = createIdentityFixture();
  const original = fixture('1.4.0', 'a');
  const next = fixture('1.5.0', 'b');
  let acquisitions = 0;
  let syncs = 0;
  const worker = customerLaunch({ teamId, siteOrigin: 'https://site.example.test', workerUrl: 'http://127.0.0.1:9091',
    workerKey: 'private-worker-key-for-test-only' }, async (_input, init) => {
    const command = CustomerHostingCommandSchema.parse(JSON.parse(String(init?.body)));
    if (command.action === 'registry-release-status' || command.action === 'registry-release-sync') {
      assert.deepEqual(command.body, original.receipt);
      if (command.action === 'registry-release-status') return Response.json({ state: 'available' });
      syncs += 1;
      return Response.json({ state: 'syncing' });
    }
    if (command.action !== 'marketplace-verify-install') return new Response(null, { status: 404 });
    acquisitions += 1;
    assert.deepEqual(command.body.release, next.release);
    assert.equal(command.body.target.id, instanceId);
    return Response.json({ receipt: next.receipt, plan: next.plan });
  });
  const railway = new FakeInfraProvider({ name: 'railway' });
  const app = await createKernel({
    identity: defaultIdentityConfig(identity), identityKeys: [identity.jwk], infrastructure: [railway],
    store: { driver: 'memory' }, server: { port: 0 },
    extensions: buildCapabilities({ build: { version: null, commit: 'c'.repeat(40), buildTime: at }, customerLaunch: worker }),
  });
  t.after(() => disposeKernel(app));
  const owner = await app.store.resolvePerson({ issuer: identity.issuer, subject: 'owner' });
  const member = await app.store.resolvePerson({ issuer: identity.issuer, subject: 'member' });
  assert.ok(owner.ok && member.ok);
  assert.ok((await app.store.seedInstallationTeam({ id: teamId, name: 'workspace', personId: owner.value.person.id })).ok);
  assert.ok((await app.store.putTeamMember({ teamId, personId: member.value.person.id, role: 'member' })).ok);
  const inserted = await app.store.recordMarketplaceInstall({
    id: instanceId, teamId, provider: 'railway', template: platformId, name: 'portal', state: 'pending',
    desiredPlanHash: original.plan.planHash, createdAt: at, updatedAt: at,
  }, { receipt: original.receipt, plan: original.plan });
  assert.ok(inserted.ok);

  const readState = railway.readState.bind(railway);
  let digestDrift = true;
  t.mock.method(railway, 'readState', async (id: string): Promise<StateSnapshot> => {
    const snapshot = await readState(id);
    return { ...snapshot, services: snapshot.services.map((service) => ({ ...service,
      name: physicalServiceName(service.name, service.environment), deploymentId: 'initial-' + service.environment,
      deployedDigest: digestDrift ? 'sha256:' + 'f'.repeat(64) : service.image.split('@')[1]!,
    })) };
  });
  const instance = '/api/v1/instances/' + instanceId;
  const path = instance + '/release-updates';
  const request = (url: string, body?: object, subject = 'owner') => fetch('http://127.0.0.1:' + app.server.address.port + url, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + signToken(identity, { scope: 'platfolio.user', subject }), 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const registry = instance + '/registry-release';
  assert.deepEqual(await (await request(registry)).json(), { state: 'available' });
  assert.equal((await request(registry, {}, 'member')).status, 403);
  assert.equal((await request(registry, {}, 'outsider')).status, 404);
  assert.equal(syncs, 0);
  const sync = await request(registry, {});
  assert.equal(sync.status, 202);
  assert.deepEqual(await sync.json(), { state: 'syncing' });
  assert.equal(syncs, 1);
  assert.deepEqual((await app.store.getMarketplaceInstall(teamId, 'portal'))?.receipt, original.receipt);

  assert.equal((await request(instance + '/hosting/apply', {})).status, 200);
  const payload = { release: next.release, expectedRelease: original.release, idempotencyKey: randomUUID() };
  assert.equal((await request(path + '/stage', payload, 'member')).status, 403);
  assert.equal((await request(path + '/stage', payload, 'outsider')).status, 404);
  assert.equal((await request(path + '/stage', { ...payload, token: 'unrecognized-field' })).status, 400);
  assert.equal((await request(path + '/stage', payload)).status, 409, 'configured images cannot substitute for a deployed digest');
  assert.equal(acquisitions, 0);
  digestDrift = false;
  const response = await request(path + '/stage', payload);
  assert.equal(response.status, 202, await response.clone().text());
  const recorded = await response.json() as SuccessOf<'stageMarketplaceRelease'>;
  assert.equal(recorded.state, 'recorded');
  assert.equal(recorded.receiptId, next.receipt.id);
  assert.deepEqual(await (await request(path + '/stage', payload)).json(), recorded);
  assert.equal(acquisitions, 1);
  assert.equal((await request(path + '/stage', { ...payload, expectedRelease: next.release })).status, 409);
  const status = await request(path + '/' + recorded.id, undefined, 'member');
  assert.equal(status.status, 200, await status.clone().text());
  const saved = await status.json() as SuccessOf<'getMarketplaceReleaseUpdate'>;
  assert.deepEqual(saved.active?.release, original.release);
  assert.equal(saved.active?.services[0]?.deploymentId, 'initial-staging');
  assert.equal((await request(path + '/' + recorded.id, undefined, 'outsider')).status, 404);
  const promote = { expectedRelease: original.release, idempotencyKey: randomUUID(), stagingOperationId: recorded.id };
  assert.equal((await request(path + '/promote', promote)).status, 409);

  const evidence = { ...saved.active!, release: next.release, receiptId: next.receipt.id, planHash: next.plan.planHash,
    services: [{ name: 'api', digest: 'sha256:' + 'b'.repeat(64), deploymentId: 'verified-stage' }] };
  assert.equal((await app.store.verifyMarketplaceReleaseUpdate(instanceId, recorded.id, { ...evidence, services: saved.active!.services })).ok, false);
  assert.ok((await app.store.verifyMarketplaceReleaseUpdate(instanceId, recorded.id, evidence)).ok);
  const promotion = await request(path + '/promote', promote);
  assert.equal(promotion.status, 202, await promotion.clone().text());
  const restore = await request(path + '/restore', {
    release: original.release, expectedRelease: next.release, environment: 'staging', checkpointId: randomUUID(), idempotencyKey: randomUUID(),
  });
  assert.equal(restore.status, 202, await restore.clone().text());

  assert.equal((await request(instance + '/redeploy', { environment: 'staging' })).status, 202);
  const pinned = await app.store.getMarketplaceInstall(teamId, 'portal');
  assert.deepEqual(pinned?.receipt, original.receipt);
  assert.ok((await readState(instanceId)).services.every(({ image }) => image === original.receipt.release.images[0]));
});
