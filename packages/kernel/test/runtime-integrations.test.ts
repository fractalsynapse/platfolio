import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { MemoryStore, PostgresStore } from '@platfolio/contracts';
import { applyMigrations, dropSchema } from '../../contracts/src/migrations.ts';
import { type IntegrationState, type IntegrationSwitch } from '../../contracts/src/integration-state.ts';
import { runtimeIntegrationManifest } from '../../contracts/src/runtime-integration.ts';
import { cordisIntegrationDriver, runtimeIntegrations, type IntegrationDriver } from '../src/runtime-integrations.ts';

const bundle = Buffer.from('export default () => ({ dns: { value: "ready" } });');
const digest = (value: Uint8Array) => 'sha256:' + createHash('sha256').update(value).digest('hex');
const actorId = 'fixture-owner';

function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

async function retain(state: IntegrationState, name: string, version: string) {
  const tarball = Buffer.from(name + version);
  return state.retain({
    bundle, tarball, evidence: { bundleDigest: digest(bundle), tarballDigest: digest(tarball),
      integrity: 'sha512-' + createHash('sha512').update(tarball).digest('base64'),
      manifest: runtimeIntegrationManifest.parse({
        name, version, platfolioIntegration: { format: 1, entry: './index.mjs', sdk: '^1.0.0',
          capabilities: [{
            name: 'dns',
            targets: [{ role: 'hub', process: 'api' }, { role: 'spoke', process: 'installation-worker' }],
            permissions: [{ operation: 'read-zone', access: 'read', resource: 'dns-zone' }],
          }],
        },
      }),
    },
  });
}

async function approve(state: IntegrationState, release: Awaited<ReturnType<typeof retain>>, official: boolean) {
  const submission = await state.submit({ id: randomUUID(), requestKey: randomUUID(), teamId: 'fixture-team',
    actorId, release, source: 'https://example.invalid/fixture', notes: 'fixture', proof: 'provenance',
    status: 'in_review', submittedAt: new Date().toISOString() });
  assert.ok(submission);
  const decision = { id: submission.id, requestKey: randomUUID(), actorId, expectedDigest: release.evidence.bundleDigest,
    expectedStatus: 'in_review', action: 'approve_and_publish', reason: 'Fixture verification' } as const;
  assert.equal(await state.decide(decision), undefined);
  assert.equal((await state.decide({ ...decision, verified: { kind: official ? 'platfolio_attestation' : 'npm_provenance',
    evidence: 'verified fixture' } }))?.status, 'published');
  return submission;
}

async function verifyScopes(state: IntegrationState) {
  const official = '@platfolio/dns-fixture';
  const community = '@platfolio-fixtures/dns';
  const v1 = await retain(state, official, '1.0.0');
  const v2 = await retain(state, official, '2.0.0');
  const communityRelease = await retain(state, community, '1.0.0');
  const officialSubmission = await approve(state, v1, true);
  await approve(state, v2, true);
  await approve(state, communityRelease, false);
  const east = { kind: 'team', teamId: 'east' } as const;
  const west = { kind: 'team', teamId: 'west' } as const;
  const driver = cordisIntegrationDriver();
  const runtime = runtimeIntegrations(state, { trusted: { api: driver }, sandbox: {} }, assert.fail);
  const hub = { package: official, action: 'enable', actorId, expectedRevision: 0, installationRole: 'hub' } as const;
  assert.equal((await runtime.change({ ...hub, scope: east, releaseId: v1.id, changeId: randomUUID() })).kind, 'changed');
  assert.equal((await runtime.change({ ...hub, scope: west, releaseId: v2.id, changeId: randomUUID() })).kind, 'changed');
  assert.equal(await runtime.use(east, official, 'api', 'dns', async (binding, pin) => {
    assert.deepEqual(binding, { value: 'ready' });
    return pin.releaseId;
  }), v1.id);
  assert.equal(await runtime.use(west, official, 'api', 'dns', async (_binding, pin) => pin.releaseId), v2.id);
  assert.equal((await runtime.change({ ...hub, scope: west, package: community, releaseId: communityRelease.id, changeId: randomUUID() })).kind, 'inadmissible');
  assert.equal((await state.decide({ id: officialSubmission.id, requestKey: randomUUID(), actorId, expectedStatus: 'published',
    expectedDigest: v1.evidence.bundleDigest, action: 'withdraw', reason: 'Fixture withdrawal' }))?.status, 'withdrawn');
  assert.equal(await runtime.use(east, official, 'api', 'dns', async () => assert.fail('withdrawn release ran')), undefined);
  assert.equal((await state.artifact(v1.id))?.evidence.bundleDigest, digest(bundle));
  runtime.close();
}

test('approved versions resolve independently per hub team and community and withdrawn releases cannot run', async () => {
  const store = new MemoryStore();
  await verifyScopes(store.runtimeIntegrations);
  await store.close();
});

test('Postgres persists immutable artifacts, reviews and scoped revisions', { skip: !process.env.PLATFOLIO_DB_URL }, async t => {
  const connectionString = process.env.PLATFOLIO_DB_URL!;
  const schema = 'integration_fixture_' + randomUUID().replaceAll('-', '');
  await applyMigrations({ connectionString, schema });
  const store = new PostgresStore({ connectionString, schema });
  t.after(async () => { await store.close(); await dropSchema(connectionString, schema); });
  await verifyScopes(store.runtimeIntegrations);
  const competing = await retain(store.runtimeIntegrations, '@platfolio-fixtures/race', '1.0.0');
  const change = {
    scope: { kind: 'workspace' }, package: competing.evidence.manifest.name, releaseId: competing.id,
    installationRole: 'spoke', actorId, action: 'enable', expectedRevision: 0,
  } satisfies Omit<IntegrationSwitch, 'changeId'>;
  const changes = await Promise.all([store.runtimeIntegrations.switch({ ...change, changeId: randomUUID() }),
    store.runtimeIntegrations.switch({ ...change, changeId: randomUUID() })]);
  assert.deepEqual(changes.map(({ kind }) => kind).sort(), ['changed', 'stale']);
});

test('failed startup preserves the active binding, and a disabled spoke override drains started work', async () => {
  const state = new MemoryStore().runtimeIntegrations;
  const name = '@platfolio-fixtures/spoke-dns';
  const v1 = await retain(state, name, '1.0.0');
  const v2 = await retain(state, name, '2.0.0');
  const mounts = new Set<string>();
  const disposed = latch();
  const driver: IntegrationDriver = {
    async available() { return true; },
    async start({ revision }) {
      if (revision.releaseId === v2.id) throw new Error('failed candidate');
      mounts.add(revision.changeId);
      return { bindings: { dns: {} }, async dispose() { mounts.delete(revision.changeId); disposed.resolve(); } };
    },
  };
  const runtime = runtimeIntegrations(state, { trusted: {}, sandbox: { 'installation-worker': driver } }, assert.fail);
  const workspace = { kind: 'workspace' } as const;
  const north = { kind: 'platform', teamId: 'team', platformId: 'north' } as const;
  const south = { ...north, platformId: 'south' } as const;
  const defaults = { scope: workspace, package: name, actorId, installationRole: 'spoke' } as const;
  const original = { ...defaults, releaseId: v1.id, expectedRevision: 0, changeId: randomUUID(), action: 'enable' } as const;
  assert.equal((await runtime.change(original)).kind, 'changed');
  assert.equal((await runtime.change(original)).kind, 'replayed');
  const update = { ...original, releaseId: v2.id, expectedRevision: 1, changeId: randomUUID(), action: 'update' } as const;
  assert.equal((await runtime.change(update)).kind, 'unavailable');
  assert.equal((await state.current(workspace, name))?.releaseId, v1.id);
  const enabled = { ...original, scope: north, changeId: randomUUID() } as const;
  assert.equal((await runtime.change(enabled)).kind, 'changed');
  const started = latch();
  const finish = latch();
  const draining = runtime.use(north, name, 'installation-worker', 'dns', async (_binding, pin) => {
    started.resolve();
    await finish.promise;
    return pin.bundleDigest;
  });
  await started.promise;
  assert.equal((await runtime.change({ ...enabled, expectedRevision: 1, changeId: randomUUID(), action: 'disable' })).kind, 'changed');
  assert.ok(mounts.has(enabled.changeId));
  assert.equal(await runtime.use(north, name, 'installation-worker', 'dns', async () => true), undefined);
  assert.equal(await runtime.use(south, name, 'installation-worker', 'dns', async () => true), true);
  finish.resolve();
  assert.equal(await draining, digest(bundle));
  await disposed.promise;
  assert.ok(!mounts.has(enabled.changeId));
  runtime.close();

  const restarted = runtimeIntegrations(state, { trusted: {}, sandbox: { 'installation-worker': driver } }, assert.fail);
  assert.equal(await restarted.use(south, name, 'installation-worker', 'dns', async (_binding, pin) => pin.releaseId), v1.id);
  restarted.close();
});
