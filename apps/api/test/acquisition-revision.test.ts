import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MemoryStore } from '@platfolio/contracts';
import { appDrafts } from '../../../packages/deployments/src/app-drafts.ts';
import { fixtureOciAcquisition } from './fixtures/oci-acquisition.ts';

test('revise a saved acquired app before deployment, with the same listing and app identity', async () => {
  const store = new MemoryStore();
  const owner = await store.resolvePerson({ issuer: 'https://identity.fixture.test', subject: 'owner' });
  assert.ok(owner.ok);
  const scope = { teamId: 'fixture-team', personId: owner.value.person.id };
  assert.ok((await store.seedInstallationTeam({ id: scope.teamId, personId: scope.personId,
    name: 'fixture-team', displayName: 'Fixture team' })).ok);
  function fixture(version: string, platformId?: string) {
    const record = fixtureOciAcquisition({ version, ...(platformId ? { platformId } : {}) });
    record.acquisition.id = record.receipt.id = randomUUID();
    return record;
  }
  const original = fixture('1.0.0');
  const candidate = fixture('1.0.1');
  const other = fixture('1.0.2', 'other-listing');
  store.readSpokeAcquisition = async (teamId, id) => teamId === scope.teamId
    ? [original, candidate, other].find(({ receipt }) => receipt.id === id) : undefined;
  const apps = appDrafts(store, 'https://workspace.fixture.test', 'fixture-spoke', { verifyAcquisition: async () => true });
  const source = ({ receipt }: typeof original) =>
    ({ kind: 'acquisition' as const, receiptId: receipt.id, releaseId: receipt.releaseId });
  const first = await apps.prepare(scope, { slug: 'saved-app', displayName: 'Saved App', source: source(original) }, randomUUID());
  assert.equal(first.status, 202);
  assert.ok('body' in first && first.body.scope.appId);
  const appId = first.body.scope.appId;
  assert.equal((await apps.prepare(scope, { appId, source: source(other) }, randomUUID())).status, 422);
  const revision = { appId, source: source(candidate) };
  const key = randomUUID();
  const revised = await apps.prepare(scope, revision, key);
  assert.equal(revised.status, 202);
  assert.ok('body' in revised);
  assert.equal(revised.body.scope.appId, appId);
  assert.deepEqual(await apps.prepare(scope, revision, key), revised);
  const saved = await store.findAppDraft(scope.teamId, { id: appId });
  assert.equal(saved?.acquisition?.receiptId, candidate.receipt.id);
  assert.equal(saved?.slug, 'saved-app');
  assert.equal(original.receipt.pin.kind, 'release');
  const past = await store.findAppDefinition(scope.teamId, appId, original.receipt.pin.recipeDigest);
  assert.equal(past?.acquisition?.receiptId, original.receipt.id);
  store.listAppWork = async () => [{ id: randomUUID(), appId, environment: 'production',
    kind: 'deployment', createdAt: new Date().toISOString() }];
  assert.equal((await apps.prepare(scope, { appId, source: source(original) }, randomUUID())).status, 409);
});
