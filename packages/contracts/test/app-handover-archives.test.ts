import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { AppHandoverReviewSchema } from '../src/app-handover-archive.ts';
import type { AppHandoverVerificationInput } from '../src/app-handover-verification.ts';
import { MemoryStore } from '../src/memory-store.ts';
import { applyMigrations, dropSchema } from '../src/migrations.ts';
import type { Store } from '../src/persistence.ts';
import { PostgresStore } from '../src/postgres-store.ts';

const composeDigest = 'sha256:' + 'a'.repeat(64);
const at = new Date().toISOString();
const expiresAt = new Date(Date.parse(at) + 3600_000).toISOString();
const environment = 'staging';

async function fixture(store: Store, hasRestorePoint = false) {
  const team = await store.createTeam({ name: 'handover-team' });
  const outsider = await store.createTeam({ name: 'handover-outsider' });
  assert.ok(team.ok && outsider.ok);
  const teamId = team.value.id;
  async function person(subject: string, role: 'owner' | 'member') {
    const found = await store.resolvePerson({ issuer: 'https://identity.fixture.test', subject });
    assert.ok(found.ok);
    const personId = found.value.person.id;
    assert.ok((await store.putTeamMember({ teamId, personId, role })).ok);
    return personId;
  }
  const [actorId, recipientId, teammateId] = await Promise.all([
    person('owner', 'owner'), person('recipient', 'member'), person('teammate', 'member'),
  ]);
  const appId = randomUUID();
  const scope = { teamId, appId, environment } as const;
  const revision = 'initial';
  assert.ok(await store.reserveAppDraft({ id: appId, operationId: randomUUID(), teamId, authorId: actorId,
    slug: 'starter-web', displayName: 'Starter Web', kind: 'hosted_application', requestDigest: composeDigest,
    inputDigest: composeDigest, createdAt: at,
    compose: { filename: 'compose.yaml', digest: composeDigest, text: 'services:\n  web:\n    image: example\n' } }));
  assert.equal((await store.createAppEnvironment({ actorId, key: randomUUID(), requestHash: composeDigest,
    draft: { teamId, appId, name: environment, revision, mappings: { definitionDigest: composeDigest, services: [] } },
  })).status, 'saved');

  async function review(document: object, expiry = expiresAt) {
    const id = randomUUID();
    const approvalId = randomUUID();
    assert.ok(await store.reserveWorkspaceReview({ id, teamId, actorId, requestKey: id,
      intentDigest: composeDigest, digest: composeDigest, expiresAt: expiry, document }));
    return { id, teamId, actorId, approvalId, approve: async () => {
      assert.ok(await store.approveWorkspaceReview(id, actorId, composeDigest, approvalId, at));
    } };
  }
  const plan = await review({ kind: 'deployment', mappingRevision: revision, plan: { action: 'deploy', scope } });
  await plan.approve();
  const queued = await store.reserveAppDeployment({ ...plan, ...scope, mappingRevision: revision, action: 'deploy', createdAt: at });
  assert.ok(queued);
  const active = await store.writeAppDeployment({ ...queued, revision: 1, state: 'succeeded' });
  assert.ok(active);
  const archive = Buffer.from([0x50, 0x4b, 0, 255]);
  const archiveDigest = 'sha256:' + createHash('sha256').update(archive).digest('hex');
  const document = AppHandoverReviewSchema.parse({ kind: 'app-handover', appId, environment, recipientId,
    destination: 'recovery-host', deploymentId: active.id, deploymentRevision: active.revision, archiveDigest,
    appliedDigest: composeDigest, filename: 'starter-web-staging-handover.zip', source: { kind: 'release', version: '0.1.0' },
    images: [{ service: 'web', digest: composeDigest }],
    ...(hasRestorePoint ? { restorePointId: randomUUID(), cutoff: at, backupSchema: 'starter-v1' } : {}) });
  const { approve, ...ready } = await review(document);
  const input = { ...ready, archive, archiveDigest };
  const address = { ...scope, id: ready.id, personId: recipientId };
  const confirmation: AppHandoverVerificationInput = { archiveDigest, destination: document.destination,
    checks: { checksums: true, data: hasRestorePoint ? 'confirmed' : 'not-applicable', identity: 'confirmed', health: true } };
  assert.equal(await store.appHandoverArchives.publish(input), false);
  await approve();
  const { archive: _archive, ...approval } = input;
  assert.equal(await store.appHandoverArchives.published(approval), false);
  assert.equal(await store.appHandoverArchives.read(address), undefined);
  assert.equal(await store.appHandoverArchives.summarize(address), undefined);
  assert.equal(await store.appHandoverArchives.recordDestination(address, confirmation), undefined);
  assert.equal(await store.appHandoverArchives.publish({ ...input, archive: Uint8Array.of(1) }), false);
  assert.equal(await store.appHandoverArchives.publish({ ...input, approvalId: randomUUID() }), false);
  assert.equal(await store.appHandoverArchives.publish({ ...input, teamId: outsider.value.id }), false);
  const stale = await review({ ...document, deploymentRevision: 0 });
  await stale.approve();
  assert.equal(await store.appHandoverArchives.publish({ ...input, id: stale.id, approvalId: stale.approvalId }), false);
  return { input, address, teammateId, outsiderTeam: outsider.value.id, confirmation, document };
}

type HandoverFixture = Awaited<ReturnType<typeof fixture>>;

async function recordVerification(store: Store, concurrent: Store, { address, confirmation, input, teammateId, outsiderTeam }: HandoverFixture) {
  const originalOwner = { ...address, personId: input.actorId };
  const unrelatedMember = { ...address, personId: teammateId };
  assert.equal(await store.appHandoverArchives.readDestination(address), undefined);
  assert.equal(await store.appHandoverArchives.recordDestination(originalOwner, confirmation), undefined);
  assert.equal(await store.appHandoverArchives.recordDestination(unrelatedMember, confirmation), undefined);
  assert.equal(await store.appHandoverArchives.recordDestination({ ...address, teamId: outsiderTeam }, confirmation), undefined);
  assert.equal(await store.appHandoverArchives.recordDestination({ ...address, environment: 'production' }, confirmation), undefined);
  assert.equal(await store.appHandoverArchives.recordDestination(address, { ...confirmation, archiveDigest: composeDigest }), undefined);
  assert.equal(await store.appHandoverArchives.recordDestination(address, { ...confirmation, destination: 'other-host' }), undefined);
  const differentData = confirmation.checks.data === 'confirmed' ? 'not-applicable' : 'confirmed';
  assert.equal(await store.appHandoverArchives.recordDestination(address,
    { ...confirmation, checks: { ...confirmation.checks, data: differentData } }), undefined);
  assert.equal(await store.appHandoverArchives.recordDestination(address,
    { ...confirmation, checks: { ...confirmation.checks, health: false } } as unknown as AppHandoverVerificationInput), undefined);
  const [first, retry] = await Promise.all([store.appHandoverArchives.recordDestination(address, confirmation),
    concurrent.appHandoverArchives.recordDestination(address, confirmation)]);
  assert.ok(first);
  assert.deepEqual(retry, first);
  assert.deepEqual(first, { ...confirmation, recipientId: address.personId, recordedAt: first.recordedAt });
  assert.ok(Date.parse(first.recordedAt) >= Date.parse(at));
  assert.equal(await store.appHandoverArchives.recordDestination(address,
    { ...confirmation, checks: { ...confirmation.checks, identity: 'not-applicable' } }), undefined);
  assert.deepEqual(await store.appHandoverArchives.readDestination(originalOwner), first);
  assert.equal(await store.appHandoverArchives.readDestination(unrelatedMember), undefined);
  return first;
}

async function assertCustody(store: Store, { input, address, teammateId, outsiderTeam, confirmation, document }: HandoverFixture) {
  const { archive: _archive, ...approval } = input;
  assert.equal(await store.appHandoverArchives.published(approval), true);
  assert.equal(await store.appHandoverArchives.published({ ...approval, actorId: teammateId }), false);
  const stored = await store.appHandoverArchives.read(address);
  assert.ok(stored);
  assert.deepEqual(stored.archive, Uint8Array.from(input.archive));
  assert.equal(stored.digest, input.archiveDigest);
  stored.archive.fill(0);
  assert.deepEqual((await store.appHandoverArchives.read(address))?.archive, Uint8Array.from(input.archive));
  assert.equal(await store.appHandoverArchives.read({ ...address, personId: teammateId }), undefined);
  assert.equal(await store.appHandoverArchives.read({ ...address, appId: randomUUID() }), undefined);
  assert.equal(await store.appHandoverArchives.read({ ...address, environment: 'production' }), undefined);
  assert.equal(await store.appHandoverArchives.read({ ...address, teamId: outsiderTeam }), undefined);
  const ownerView = { ...address, personId: input.actorId };
  const ownerArchive = await store.appHandoverArchives.read(ownerView);
  assert.deepEqual(ownerArchive?.archive, Uint8Array.from(input.archive));
  const record = await store.appHandoverArchives.readDestination(ownerView);
  assert.ok(record);
  const summary = await store.appHandoverArchives.summarize(address);
  assert.deepEqual(summary, { id: address.id, publishedAt: stored.createdAt, selection: document, verification: record });
  assert.deepEqual(await store.appHandoverArchives.summarize(ownerView), summary);
  assert.equal(await store.appHandoverArchives.summarize({ ...address, environment: 'production' }), undefined);
  assert.equal(await store.appHandoverArchives.summarize({ ...address, appId: randomUUID() }), undefined);
  assert.equal(await store.appHandoverArchives.summarize({ ...address, teamId: outsiderTeam }), undefined);
  assert.equal((await store.changeTeamMember(address.teamId, input.actorId, address.personId, null)).ok, true);
  assert.equal(await store.appHandoverArchives.read(address), undefined);
  assert.equal(await store.appHandoverArchives.readDestination(address), undefined);
  assert.equal(await store.appHandoverArchives.summarize(address), undefined);
  assert.equal(await store.appHandoverArchives.recordDestination(address, confirmation), undefined);
  assert.deepEqual(await store.appHandoverArchives.readDestination(ownerView), record);
  assert.equal(await store.appHandoverArchives.publish(input), false);
  assert.equal(await store.appHandoverArchives.published(approval), false);
  assert.ok((await store.putTeamMember({ teamId: address.teamId, personId: teammateId, role: 'owner' })).ok);
  const coOwner = { ...address, personId: teammateId };
  assert.equal(await store.appHandoverArchives.read(coOwner), undefined);
  assert.equal(await store.appHandoverArchives.summarize(coOwner), undefined);
  assert.deepEqual(await store.appHandoverArchives.summarize(ownerView), summary);
  assert.ok((await store.changeTeamMember(address.teamId, teammateId, input.actorId, 'member')).ok);
  assert.equal(await store.appHandoverArchives.summarize(ownerView), undefined);
  assert.equal(await store.appHandoverArchives.read(ownerView), undefined);
}

test('memory archive custody keeps one reviewed copy and rechecks recipient access', async () => {
  const store = new MemoryStore();
  const attempt = await fixture(store);
  assert.deepEqual(await Promise.all([store.appHandoverArchives.publish(attempt.input),
    store.appHandoverArchives.publish(attempt.input)]), [true, true]);
  await recordVerification(store, store, attempt);
  await assertCustody(store, attempt);
});

const connectionString = process.env.PLATFOLIO_DB_URL;
test('PostgreSQL keeps the same reviewed archive across concurrent applies and restart', { skip: !connectionString }, async (t) => {
  assert.ok(connectionString);
  const schema = `handover_${randomUUID().replaceAll('-', '')}`;
  const options = { connectionString, schema };
  const first = new PostgresStore(options);
  const concurrent = new PostgresStore(options);
  const restarted = new PostgresStore(options);
  t.after(async () => {
    await Promise.all([first.close(), concurrent.close(), restarted.close()]);
    await dropSchema(connectionString, schema);
  });
  await applyMigrations(options);
  const attempt = await fixture(first, true);
  assert.deepEqual(await Promise.all([first.appHandoverArchives.publish(attempt.input),
    concurrent.appHandoverArchives.publish(attempt.input)]), [true, true]);
  const original = await first.appHandoverArchives.read(attempt.address);
  assert.ok(original);
  const recorded = await recordVerification(first, concurrent, attempt);
  await Promise.all([first.close(), concurrent.close()]);
  assert.deepEqual(await restarted.appHandoverArchives.read(attempt.address), original);
  assert.deepEqual(await restarted.appHandoverArchives.readDestination(attempt.address), recorded);
  assert.equal(await restarted.appHandoverArchives.publish(attempt.input), true);
  assert.deepEqual(await restarted.appHandoverArchives.read(attempt.address), original);
  await assertCustody(restarted, attempt);
});
