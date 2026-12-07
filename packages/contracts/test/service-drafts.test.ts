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
  } finally {
    if (reopened !== store) await reopened.close();
  }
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
