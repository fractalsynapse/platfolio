import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { AppBuild } from '../src/app-build.ts';
import { MemoryStore } from '../src/memory-store.ts';
import { applyMigrations, dropSchema } from '../src/migrations.ts';
import type { Store } from '../src/persistence.ts';
import { PostgresStore } from '../src/postgres-store.ts';

const repository = 'platfolio-fixtures/prepared-images';
const commit = 'a'.repeat(40);
const digest = 'sha256:' + 'a'.repeat(64);
const tag = '1.0.0-rc.2';
const competingTag = '1.0.0-rc.3';
const environment = 'production';
const createdAt = '2026-12-01T12:00:00.000Z';
const entries = [{ service: 'web', source: 'build' }, { service: 'db', source: 'compose_image' }] as const;

async function verifyBuildSelection(store: Store) {
  const owner = await store.resolvePerson({ issuer: 'https://identity.fixture.test', subject: 'publisher' });
  assert.ok(owner.ok);
  const actorId = owner.value.person.id;
  const teamId = 'fixture-publisher';
  assert.ok((await store.seedInstallationTeam({ id: teamId, name: 'publisher', personId: actorId })).ok);
  const appId = randomUUID();
  assert.ok(await store.reserveAppDraft({ id: appId, operationId: randomUUID(), teamId, authorId: actorId,
    slug: 'prepared-images', displayName: 'Prepared images', kind: 'hosted_application', requestDigest: digest, inputDigest: digest,
    createdAt, compose: { filename: 'compose.yaml', digest, text: 'services:\n  web:\n    build: .\n  db:\n    image: postgres:17\n',
      repositorySource: { repository, commit, tag, composePath: 'compose.yaml' } } }));
  assert.equal((await store.createAppEnvironment({ actorId, key: randomUUID(), requestHash: digest,
    draft: { teamId, appId, name: environment, revision: 'initial', mappings: { definitionDigest: digest, services: [] } } })).status, 'saved');

  const scope = { teamId, appId, environment, pinDigest: digest };
  async function succeed(input: Pick<AppBuild, 'source' | 'preparation'>, minute: number) {
    const at = new Date(Date.parse(createdAt) + minute * 60_000).toISOString();
    const reserved = await store.reserveAppBuild({ ...scope, actorId, id: randomUUID(), composeDigest: digest, definitionCommit: commit,
      createdAt: at, requestKey: minute.toString(16).padStart(64, '0'), ...input });
    assert.ok(reserved);
    const services = input.preparation?.entries.map(({ service }) => service) ?? ['web'];
    const result = await store.writeAppBuild({ ...reserved, state: 'succeeded', revision: 1, verifiedArtifacts: {
      verifiedAt: at, artifacts: services.map((service) => ({ service, digest, mediaType: 'application/vnd.oci.image.manifest.v1+json',
        repository: 'registry.fixture.test/apps/prepared-images/' + service })),
    } });
    assert.ok(result);
    return result.id;
  }

  const source = { repository, commit, workflow: 'build.yaml', tag };
  const original = await succeed({ source, preparation: { hostingRevision: 'initial', entries: [...entries] } }, 0);
  const nextTag = await succeed({ source: { ...source, tag: competingTag } }, 1);
  assert.equal((await store.findVerifiedAppBuild(scope))?.id, nextTag);
  assert.equal((await store.findVerifiedAppBuild({ ...scope, prepared: { tag, entries: [...entries] } }))?.id, original);
  assert.equal(await store.findVerifiedAppBuild({ ...scope, prepared: { tag: competingTag, entries: [...entries] } }), undefined);

  const movedTag = await succeed({ source: { ...source, commit: 'b'.repeat(40) },
    preparation: { hostingRevision: 'initial', entries: [...entries] } }, 2);
  assert.equal((await store.findVerifiedAppBuild(scope))?.id, movedTag);
  const partial = await succeed({ source, preparation: { hostingRevision: 'initial', entries: [entries[0]] } }, 3);
  assert.equal((await store.findVerifiedAppBuild({ ...scope, prepared: { tag, entries: [entries[0]] } }))?.id, partial);
  assert.equal((await store.findVerifiedAppBuild({ ...scope, prepared: { tag, entries: [...entries] } }))?.id, original);
  assert.equal(await store.findVerifiedAppBuild({ ...scope, prepared: { tag, entries: [{ service: 'db', source: 'build' }] } }), undefined);
  assert.equal(await store.findVerifiedAppBuild({ ...scope, environment: 'staging', prepared: { tag, entries: [...entries] } }), undefined);
}

test('prepared image selection uses the exact tag and requested services in memory', () => verifyBuildSelection(new MemoryStore()));

const connectionString = process.env.PLATFOLIO_DB_URL;
test('prepared image selection uses the exact tag and requested services in PostgreSQL', { skip: !connectionString }, async (t) => {
  const schema = 'prepared_build_' + randomUUID().replaceAll('-', '');
  await applyMigrations({ connectionString: connectionString!, schema });
  const store = new PostgresStore({ connectionString: connectionString!, schema });
  t.after(async () => {
    await store.close();
    await dropSchema(connectionString!, schema);
  });
  await verifyBuildSelection(store);
});
