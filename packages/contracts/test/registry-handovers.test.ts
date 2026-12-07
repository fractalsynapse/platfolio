import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { handoverDigest, HandoverDocumentNameSchema, type HandoverVerification } from '../src/handover-evidence.ts';
import { applyMigrations, dropSchema } from '../src/migrations.ts';
import type { Store } from '../src/persistence.ts';
import { PostgresStore } from '../src/postgres-store.ts';

const digest = 'sha256:' + 'a'.repeat(64);
const at = new Date().toISOString();
const installationId = 'fixture-spoke';

async function fixture(store: Store) {
  const team = await store.createTeam({ name: 'handover-team' });
  assert.ok(team.ok);
  const teamId = team.value.id;
  const resolve = async (subject: string, role: 'owner' | 'member') => {
    const found = await store.resolvePerson({ issuer: 'https://identity.fixture.test', subject });
    assert.ok(found.ok);
    const personId = found.value.person.id;
    assert.ok((await store.putTeamMember({ teamId, personId, role })).ok);
    return personId;
  };
  const actorId = await resolve('owner', 'owner');
  const recipientId = await resolve('recipient', 'member');
  const other = await resolve('other-owner', 'owner');
  const appId = randomUUID();
  const environment = 'production';
  const scope = { teamId, appId, environment, installationId };
  const revision = 'initial';
  assert.ok(await store.reserveAppDraft({ id: appId, operationId: randomUUID(), teamId, authorId: actorId,
    slug: 'starter-web', displayName: 'Starter Web', kind: 'hosted_application', requestDigest: digest, inputDigest: digest, createdAt: at,
    compose: { filename: 'compose.yaml', digest, text: 'services:\n  web:\n    image: example\n' } }));
  assert.equal((await store.createAppEnvironment({ actorId, key: randomUUID(), requestHash: digest,
    draft: { teamId, appId, name: environment, revision, mappings: { definitionDigest: digest, services: [] } },
  })).status, 'saved');

  async function review(document: object) {
    const id = randomUUID();
    const approvalId = randomUUID();
    const expiresAt = new Date(Date.parse(at) + 600_000).toISOString();
    assert.ok(await store.reserveWorkspaceReview({ id, teamId, actorId, requestKey: id,
      intentDigest: digest, digest, expiresAt, document }));
    return { id, approvalId, approve: async () => {
      assert.ok(await store.approveWorkspaceReview(id, actorId, digest, approvalId, at));
    } };
  }
  const original = await review({ kind: 'deployment', mappingRevision: revision, plan: { action: 'deploy', scope } });
  await original.approve();
  const queued = await store.reserveAppDeployment({ ...scope, id: original.id, approvalId: original.approvalId, actorId,
    mappingRevision: revision, action: 'deploy', createdAt: at });
  assert.ok(queued);
  const active = await store.writeAppDeployment({ ...queued, revision: 1, state: 'succeeded' });
  assert.ok(active);
  const documents = HandoverDocumentNameSchema.options.slice(0, 5).map((name) => ({ name, text: 'fixture ' + name }));
  const details = { recipientId, destination: 'Recovery workspace', source: { kind: 'release', platformId: 'starter-web',
    releaseId: 'starter-web-oci-010', version: '0.1.0' }, images: [{ service: 'web', digest }] };
  const selection = { kind: 'registry-handover', appId, environment, installationId, details,
    deploymentId: active.id, deploymentRevision: active.revision, appliedDigest: digest, documentsDigest: handoverDigest(documents) };
  const pending = await review(selection);
  const input = { id: pending.id, approvalId: pending.approvalId, teamId, actorId, digest, documents };
  const target = { ...scope, id: pending.id, personId: recipientId };
  const verification: HandoverVerification = { digest, destination: details.destination,
    checks: { images: details.images, health: true, data: 'not_applicable', identity: 'confirmed', dependencies: 'not_applicable' } };
  assert.equal(await store.registryHandovers.publish(input), undefined);
  assert.equal(await store.registryHandovers.record(target, verification), undefined);
  await pending.approve();
  assert.equal(await store.registryHandovers.publish({ ...input, documents: documents.slice(0, 4) }), undefined);
  const stale = await review({ ...selection, deploymentRevision: 0 });
  await stale.approve();
  assert.equal(await store.registryHandovers.publish({ ...input, id: stale.id, approvalId: stale.approvalId }), undefined);
  return { input, target, verification, other, owner: { ...target, personId: actorId } };
}

const connectionString = process.env.PLATFOLIO_DB_URL;
test('the registry handover stays scoped through concurrent writes and PostgreSQL reconnect', { skip: !connectionString }, async (t) => {
  assert.ok(connectionString);
  const schema = 'registry_handover_' + randomUUID().replaceAll('-', '');
  const options = { connectionString, schema };
  const first = new PostgresStore(options);
  const second = new PostgresStore(options);
  const reopened = new PostgresStore(options);
  t.after(async () => {
    await Promise.all([first.close(), second.close(), reopened.close()]);
    await dropSchema(connectionString, schema);
  });
  await applyMigrations(options);
  const { input, target, verification, other, owner } = await fixture(first);
  const [left, right] = await Promise.all([first.registryHandovers.publish(input), second.registryHandovers.publish(input)]);
  assert.ok(left);
  assert.deepEqual(right, left);
  assert.equal(await first.registryHandovers.read({ ...target, personId: other }), undefined);
  assert.equal(await first.registryHandovers.read({ ...target, installationId: 'other-spoke' }), undefined);
  assert.equal(await first.registryHandovers.record(owner, verification), undefined);
  const [recorded, replay] = await Promise.all([
    first.registryHandovers.record(target, verification), second.registryHandovers.record(target, verification),
  ]);
  assert.ok(recorded);
  assert.deepEqual(recorded, replay);
  assert.equal(await second.registryHandovers.record(target, { ...verification, destination: 'Wrong destination' }), undefined);
  await Promise.all([first.close(), second.close()]);
  assert.deepEqual((await reopened.registryHandovers.read(target, true))?.documents, input.documents);
  assert.deepEqual((await reopened.registryHandovers.read(owner))?.verification, recorded);
  assert.ok((await reopened.changeTeamMember(input.teamId, input.actorId, target.personId, null)).ok);
  assert.equal(await reopened.registryHandovers.read(target, true), undefined);
  assert.equal(await reopened.registryHandovers.record(target, verification), undefined);
  assert.deepEqual((await reopened.registryHandovers.read(owner))?.verification, recorded);
});
