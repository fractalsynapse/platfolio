import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createIdentityFixture, defaultIdentityConfig, marketplacePlatformDescriptorDigest, signToken } from '@platfolio/contracts';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import { capabilitiesForRole } from '../src/routes.ts';

test('the hub exposes seller-owned release and service offers independently of acquisition', async (t) => {
  const fixture = createIdentityFixture();
  const sellerId = randomUUID();
  const buyerId = randomUUID();
  const build = { version: null, commit: 'a'.repeat(40), buildTime: new Date(0).toISOString() };
  const config = { provider: 'fake' as const, identity: defaultIdentityConfig(fixture), identityKeys: [fixture.jwk],
    store: { driver: 'memory' as const }, server: { port: 0 } };
  const hub = await createKernel({ ...config,
    extensions: capabilitiesForRole({ build, marketplaceEnabled: true, marketplacePublisherTeam: sellerId }, 'hub') });
  t.after(() => disposeKernel(hub));
  const spoke = await createKernel({ ...config, extensions: capabilitiesForRole({ build, marketplaceEnabled: false }, 'private') });
  t.after(() => disposeKernel(spoke));

  const token = (subject: string) => signToken(fixture, { scope: 'platfolio.user', subject });
  async function seedOwner(teamId: string, subject: string) {
    const person = await hub.store.resolvePerson({ issuer: fixture.issuer, subject });
    assert.ok(person.ok);
    assert.ok((await hub.store.seedInstallationTeam({ id: teamId, name: subject, personId: person.value.person.id })).ok);
    return token(subject);
  }
  const seller = await seedOwner(sellerId, 'seller');
  const buyer = await seedOwner(buyerId, 'buyer');
  const member = await hub.store.resolvePerson({ issuer: fixture.issuer, subject: 'member' });
  assert.ok(member.ok);
  assert.ok((await hub.store.putTeamMember({ teamId: sellerId, personId: member.value.person.id, role: 'member' })).ok);

  const serviceId = randomUUID();
  const publicPath = (project: string) => `/api/v1/marketplace/projects/${project}/offers`;
  const hubUrl = `http://127.0.0.1:${hub.server.address.port}`;
  const put = (team: string, id: string, revision: number, offer: object, bearer?: string) => fetch(
    `${hubUrl}/api/v1/teams/${team}/marketplace/offers/${id}/revisions/${revision}`, {
      method: 'PUT', headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
      body: JSON.stringify(offer),
    },
  );
  const price = { amountMinor: 900, currency: 'USD' };
  const service = { kind: 'service', service: 'development-participation', projectId: 'platfolio', title: 'Development subscription',
    available: true, monthlyPriorityCredits: 20, price };
  assert.deepEqual(await (await fetch(hubUrl + publicPath('platfolio'))).json(), []);
  assert.equal((await fetch(`http://127.0.0.1:${spoke.server.address.port}` + publicPath('platfolio'))).status, 404);
  assert.equal((await put(sellerId, serviceId, 1, service)).status, 401);
  assert.equal((await put(sellerId, serviceId, 1, service, token('member'))).status, 403);
  assert.equal((await put(sellerId, serviceId, 1, service, buyer)).status, 404);
  assert.equal((await put(buyerId, serviceId, 1, service, buyer)).status, 404);
  const serviceResult = await put(sellerId, serviceId, 1, service, seller);
  assert.equal(serviceResult.status, 200, await serviceResult.clone().text());
  assert.deepEqual(await serviceResult.json(), { id: serviceId, sellerTeamId: sellerId, revision: 1, offer: service });
  assert.deepEqual(await (await fetch(hubUrl + publicPath('platfolio'))).json(),
    [{ id: serviceId, sellerTeamId: sellerId, revision: 1, offer: service }]);

  const platform = await hub.store.createMarketplacePlatform(sellerId, { slug: 'portal', title: 'Portal', variant: 'hosted-application' });
  assert.ok(platform.ok);
  const descriptor = { platformId: platform.value.id, version: '0.1.0', installer: 'compose-bundle@1',
    images: [`registry.example.test/portal@sha256:${'a'.repeat(64)}`],
    bundle: { compose: 'services: {}', inventory: 'variables: []', offer: 'maintenance' as const } };
  const free = { ...descriptor, version: '0.1.1', bundle: { ...descriptor.bundle, offer: 'free' as const } };
  assert.equal(await hub.store.publishMarketplacePlatformRelease(sellerId, descriptor), 'created');
  assert.equal(await hub.store.publishMarketplacePlatformRelease(sellerId, free), 'created');
  const selection = { platformId: descriptor.platformId, version: descriptor.version, descriptorDigest: marketplacePlatformDescriptorDigest(descriptor) };
  const release = { kind: 'release', release: selection, title: 'Portal maintenance', maintenanceDays: 30, available: true, price };
  const releaseId = randomUUID();
  assert.equal((await put(buyerId, releaseId, 1, release, buyer)).status, 404);
  assert.equal((await put(sellerId, releaseId, 1, { ...release, release: { ...selection, descriptorDigest: 'b'.repeat(64) } }, seller)).status, 409);
  assert.equal((await put(sellerId, releaseId, 1, { ...release, release: { ...selection, version: free.version,
    descriptorDigest: marketplacePlatformDescriptorDigest(free) } }, seller)).status, 409);
  const released = await put(sellerId, releaseId, 1, release, seller);
  assert.equal(released.status, 200, await released.clone().text());
  assert.deepEqual(await (await fetch(hubUrl + publicPath(platform.value.id))).json(),
    [{ id: releaseId, sellerTeamId: sellerId, revision: 1, offer: release }]);
  const id = randomUUID();
  const credential = '2'.repeat(64);
  assert.ok(await hub.store.issueMarketplaceEnrollment(buyerId, id, '1'.repeat(64), '2099-01-01T00:00:00Z'));
  assert.ok(await hub.store.redeemMarketplaceEnrollment(id, '1'.repeat(64), credential, new Date().toISOString()));
  assert.equal(await hub.store.hasMarketplaceAcquisition(id, credential, selection), false);
  assert.equal(await hub.store.acquireMarketplacePlatformRelease(id, credential, selection, true), undefined);
});
