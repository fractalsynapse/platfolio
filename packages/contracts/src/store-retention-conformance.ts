import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { marketplacePlatformDescriptorDigest } from './marketplace-release.ts';
import type { Store } from './persistence.ts';

export async function proveRetentionRetry(store: Store, teamName: string) {
  const owner = await store.resolvePerson({ issuer: 'https://identity.fixture.test', subject: teamName });
  assert.ok(owner.ok);
  const teamId = 'retention-' + randomUUID();
  const personId = owner.value.person.id;
  const team = await store.seedInstallationTeam({ id: teamId, personId, name: teamName, displayName: teamName });
  assert.ok(team.ok);

  const acquiredAt = new Date().toISOString();
  const receiptId = 'receipt-' + randomUUID();
  const releaseId = 'fixture-release';
  const descriptor = { platformId: 'fixture-platform', version: '0.1.0', installer: 'compose-bundle@1',
    images: ['ghcr.io/platfolio-fixtures/web:0.1.0@sha256:' + 'a'.repeat(64)],
    bundle: { compose: 'services: {}', inventory: 'variables: []', offer: 'free' as const } };
  const descriptorDigest = marketplacePlatformDescriptorDigest(descriptor);
  const request = { teamId, personId, releaseId, requestDigest: 'sha256:' + 'b'.repeat(64) };
  assert.equal((await store.reserveSpokeAcquisition(request)).status, 'pending');
  assert.equal((await store.saveSpokeAcquisition(request, {
    receipt: { id: receiptId, teamId, releaseId, acquiredAt, pin: { kind: 'release', releaseId,
      digest: 'sha256:' + descriptorDigest, recipeDigest: 'sha256:' + 'c'.repeat(64) } },
    acquisition: { id: receiptId, teamId, acquiredAt, variant: 'hosted-application', release: { ...descriptor, descriptorDigest } },
  })).status, 'saved');

  const id = randomUUID();
  const row = { id, teamId, personId, receiptId, requestDigest: 'd'.repeat(64), createdAt: acquiredAt };
  assert.deepEqual(await store.reserveSpokeRetention(row), row);
  const key = 'e'.repeat(64);
  assert.equal(await store.reserveSpokeRetentionRetry(id, 'outside-team', key), false);
  const concurrent = await Promise.all([store.reserveSpokeRetentionRetry(id, personId, key),
    store.reserveSpokeRetentionRetry(id, personId, key)]);
  assert.equal(concurrent.filter(Boolean).length, 1);
  assert.equal(await store.reserveSpokeRetentionRetry(id, personId, key), false);
  assert.equal(await store.reserveSpokeRetentionRetry(id, personId, 'f'.repeat(64)), true);
  assert.deepEqual(await store.readSpokeRetention(id, personId), row);
  return { status: 'pass' as const, detail: 'one owner reservation per retry key preserves the original operation' };
}
