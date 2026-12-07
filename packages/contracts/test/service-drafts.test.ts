import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MemoryStore } from '../src/memory-store.ts';
import { applyMigrations, dropSchema } from '../src/migrations.ts';
import type { Store } from '../src/persistence.ts';
import { PostgresStore } from '../src/postgres-store.ts';

const digest = 'sha256:' + 'c'.repeat(64);

async function verifyDrafts(store: Store, reconnect: () => Store) {
  const team = await store.createTeam({ name: 'service-team' });
  assert.ok(team.ok);
  const teamId = team.value.id;
  const people = async (subject: string) => {
    const result = await store.resolvePerson({ issuer: 'https://identity.fixture.test', subject });
    assert.ok(result.ok);
    return result.value.person.id;
  };
  const [owner, member, stranger] = await Promise.all(['owner', 'member', 'outside'].map(people));
  assert.ok(owner && member && stranger);
  assert.ok((await store.putTeamMember({ teamId, personId: owner, role: 'owner' })).ok);
  assert.ok((await store.putTeamMember({ teamId, personId: member, role: 'member' })).ok);
  const appId = randomUUID();
  assert.ok(await store.reserveAppDraft({ id: appId, operationId: randomUUID(), teamId, authorId: owner,
    slug: 'shared-identity', displayName: 'Shared Identity', kind: 'shared_service', requestDigest: digest, inputDigest: digest,
    createdAt: new Date().toISOString(), compose: { filename: 'compose.yaml', digest, text: 'services:\n  web:\n    image: example\n' } }));
  for (const name of ['staging', 'production']) {
    const result = await store.createAppEnvironment({ actorId: owner, key: randomUUID(), requestHash: digest,
      draft: { teamId, appId, name, revision: 'initial', mappings: { definitionDigest: digest, services: [] } } });
    assert.equal(result.status, 'saved');
  }
  const address = { installationId: 'test-spoke', teamId, appId, environment: 'production', personId: owner };
  const input = { name: 'Shared Identity', capability: 'identity', version: '1.0', audience: 'allowed_teams' as const,
    availability: 'connect_running' as const, allowedHubTeamIds: ['eligible'] };
  const request = { ...address, id: randomUUID(), requestKey: digest, input };
  const reopened = reconnect();
  try {
    assert.equal((await store.serviceDrafts.save({ ...request, personId: member })).status, 'forbidden');
    assert.equal((await store.serviceDrafts.save({ ...request, personId: stranger })).status, 'hidden');
    assert.equal((await store.serviceDrafts.save({ ...request, environment: 'absent' })).status, 'hidden');
    const [first, retry] = await Promise.all([store.serviceDrafts.save(request), reopened.serviceDrafts.save({ ...request, id: randomUUID() })]);
    assert.equal(first.status, 'saved');
    assert.deepEqual(retry, first);
    assert.equal((await reopened.serviceDrafts.save({ ...request, input: { ...input, name: 'Changed' } })).status, 'conflict');
    assert.equal((await reopened.serviceDrafts.save({ ...request, environment: 'staging' })).status, 'conflict');
    assert.deepEqual(await reopened.serviceDrafts.list({ ...address, personId: member }), first.status === 'saved' ? [first.draft] : null);
    assert.equal(await reopened.serviceDrafts.list({ ...address, personId: stranger }), undefined);
    assert.deepEqual(await reopened.serviceDrafts.list({ ...address, environment: 'staging' }), []);
    assert.deepEqual(await reopened.serviceDrafts.list({ ...address, installationId: 'unrelated-spoke' }), []);
    await verifyPublication(store, reopened, address, owner);
  } finally {
    if (reopened !== store) await reopened.close();
  }
}

async function verifyPublication(store: Store, reopened: Store, address: Parameters<Store['serviceDrafts']['list']>[0], owner: string) {
  const { installationId, teamId, appId, environment } = address;
  const saved = await store.serviceDrafts.save({ ...address, id: randomUUID(), requestKey: 'sha256:' + 'b'.repeat(64), input: {
    name: 'Workspace Identity', capability: 'identity', version: '1.0', audience: 'workspace', availability: 'connect_running',
  } });
  assert.equal(saved.status, 'saved');
  assert.deepEqual(await reopened.serviceDrafts.discover(installationId), []);
  const scope = { installationId, teamId, appId, environment };
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(createdAt) + 600_000).toISOString();
  async function reserve(document: object) {
    const id = randomUUID();
    assert.ok(await store.reserveWorkspaceReview({ id, teamId, actorId: owner, digest, requestKey: id, intentDigest: digest, expiresAt, document }));
    return { id, approvalId: randomUUID() };
  }
  const deployment = await reserve({ kind: 'deployment', mappingRevision: 'initial', plan: { scope, action: 'deploy' } });
  assert.ok(await store.approveWorkspaceReview(deployment.id, owner, digest, deployment.approvalId, createdAt));
  const running = await store.reserveAppDeployment({ ...scope, ...deployment, actorId: owner, mappingRevision: 'initial', action: 'deploy', createdAt });
  assert.ok(running);
  const active = await store.writeAppDeployment({ ...running, revision: 1, state: 'succeeded', observed: [{ service: 'web', digest, deploymentId: 'fixture-web' }] });
  assert.ok(active);
  const selection = { kind: 'service-publication', serviceId: saved.draft.id, deploymentId: active.id, deploymentRevision: active.revision, plan: { scope } };
  const review = await reserve(selection);
  const request = { ...address, ...selection, planId: review.id, approvalId: review.approvalId, digest };
  assert.equal(await store.serviceDrafts.publish(request), undefined);
  assert.ok(await store.approveWorkspaceReview(review.id, owner, digest, review.approvalId, createdAt));
  assert.ok(await store.writeAppDeployment({ ...active, revision: 2 }));
  assert.equal(await reopened.serviceDrafts.publish(request), undefined);
  assert.deepEqual(await reopened.serviceDrafts.discover(installationId), []);
  const refresh = await reserve({ ...selection, deploymentRevision: 2 });
  assert.ok(await store.approveWorkspaceReview(refresh.id, owner, digest, refresh.approvalId, createdAt));
  const confirmed = { ...request, planId: refresh.id, approvalId: refresh.approvalId, deploymentRevision: 2 };
  const [first, retry] = await Promise.all([store.serviceDrafts.publish(confirmed), reopened.serviceDrafts.publish(confirmed)]);
  assert.ok(first?.publication);
  assert.deepEqual(retry, first);
  assert.deepEqual(await reopened.serviceDrafts.publication(installationId, owner, refresh.id), first);
  assert.deepEqual(await reopened.serviceDrafts.discover(installationId), [first]);
  assert.deepEqual(await reopened.serviceDrafts.discover('unrelated-installation'), []);

  const external = await store.serviceDrafts.save({ ...address, id: randomUUID(), requestKey: 'sha256:' + 'd'.repeat(64), input: {
    ...saved.draft.input, audience: 'public', publicDescription: 'Reviewed partner sign-in.',
  } });
  assert.equal(external.status, 'saved');
  const externalSelection = { ...selection, serviceId: external.draft.id, deploymentRevision: 2, hubTeamId: 'fixture-hub-team' };
  const externalReview = await reserve(externalSelection);
  const proof = { ...address, ...externalSelection, planId: externalReview.id, approvalId: externalReview.approvalId, digest };
  assert.equal(await store.serviceDrafts.publish(proof, 'start_hub'), undefined);
  assert.ok(await store.approveWorkspaceReview(externalReview.id, owner, digest, externalReview.approvalId, createdAt));
  assert.equal(await store.serviceDrafts.publish(proof, 'verify_hub'), undefined);
  assert.equal(await store.serviceDrafts.publish({ ...proof, hubTeamId: 'different-team' }, 'start_hub'), undefined);
  const pending = await store.serviceDrafts.publish(proof, 'start_hub');
  assert.ok(pending?.publicationAttempt);
  assert.equal(pending.publication, undefined);
  assert.deepEqual(await reopened.serviceDrafts.publication(installationId, owner, externalReview.id), pending);
  assert.deepEqual(await reopened.serviceDrafts.discover(installationId), [first]);
  const second = await reserve(externalSelection);
  assert.ok(await store.approveWorkspaceReview(second.id, owner, digest, second.approvalId, createdAt));
  assert.equal(await store.serviceDrafts.publish({ ...proof, planId: second.id, approvalId: second.approvalId }, 'start_hub'), undefined);
  const verified = await reopened.serviceDrafts.publish(proof, 'verify_hub');
  assert.ok(verified?.publication);
  assert.deepEqual(verified.publicationAttempt, pending.publicationAttempt);
  assert.deepEqual(await store.serviceDrafts.publish(proof, 'start_hub'), verified);
  assert.deepEqual(await reopened.serviceDrafts.discover(installationId), [first]);

  const retirement = await reserve({ kind: 'service-retirement', serviceId: first.id, publicationPlanId: refresh.id, plan: { scope } });
  const retirementProof = { ...address, serviceId: first.id, publicationPlanId: refresh.id,
    planId: retirement.id, approvalId: retirement.approvalId, digest };
  assert.equal(await store.serviceDrafts.retire(retirementProof, 'start'), undefined);
  assert.ok(await store.approveWorkspaceReview(retirement.id, owner, digest, retirement.approvalId, createdAt));
  assert.equal(await store.serviceDrafts.retire(retirementProof, 'finish'), undefined);
  assert.equal(await store.serviceDrafts.retire({ ...retirementProof, environment: 'staging' }, 'start'), undefined);
  const closing = await store.serviceDrafts.retire(retirementProof, 'start');
  assert.ok(closing?.retirement);
  assert.equal(closing.retirement.retiredAt, undefined);
  assert.deepEqual(await reopened.serviceDrafts.discover(installationId), []);
  const retired = await reopened.serviceDrafts.retire(retirementProof, 'finish');
  assert.ok(retired?.retirement?.retiredAt);
  assert.deepEqual(await reopened.serviceDrafts.publishedService(installationId, first.id), retired);
  assert.deepEqual(await store.serviceDrafts.retire(retirementProof, 'finish'), retired);
  assert.deepEqual(await store.serviceDrafts.publish(confirmed), retired);
  assert.deepEqual(await reopened.serviceDrafts.discover(installationId), []);
}

test('a private service draft is isolated by app environment, with stable retries and owner-only writes', async () => {
  const store = new MemoryStore();
  try { await verifyDrafts(store, () => store); } finally { await store.close(); }
});

const connectionString = process.env.PLATFOLIO_DB_URL;
test('PostgreSQL persists one scoped service draft across concurrent requests and a fresh store', { skip: !connectionString }, async () => {
  const schema = 'platfolio_service_draft_' + randomUUID().replaceAll('-', '_');
  await applyMigrations({ connectionString: connectionString!, schema });
  const connect = () => new PostgresStore({ connectionString: connectionString!, schema });
  const store = connect();
  try { await verifyDrafts(store, connect); }
  finally { await store.close(); await dropSchema(connectionString!, schema); }
});
