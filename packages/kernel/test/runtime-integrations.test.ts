import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { MemoryStore, PostgresStore } from '@platfolio/contracts';
import { applyMigrations, dropSchema } from '../../contracts/src/migrations.ts';
import { type IntegrationState, type IntegrationSwitch, type StagingIntegrationEvidence } from '../../contracts/src/integration-state.ts';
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

async function retain(state: IntegrationState, name: string, version: string, candidate?: StagingIntegrationEvidence) {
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
  }, candidate);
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

test('Knowledge has a hub-wide pin independent of an existing team integration', async () => {
  const store = new MemoryStore();
  const state = store.runtimeIntegrations;
  const dns = await retain(state, '@platfolio/dns-fixture', '1.0.0');
  await approve(state, dns, true);
  const workspace = { kind: 'workspace' } as const;
  const team = { kind: 'team', teamId: 'east' } as const;
  const runtime = runtimeIntegrations(state, { trusted: { api: cordisIntegrationDriver() }, sandbox: {} }, assert.fail);
  const knowledgeBundle = Buffer.from('export default () => ({ "knowledge-marketplace": { project: () => [] } });');
  const tarball = Buffer.from('treeseed-fixture');
  const manifest = runtimeIntegrationManifest.parse({
    name: '@platfolio/treeseed', version: '1.0.0', platfolioIntegration: {
      format: 1, sdk: '1.0.0', entry: './index.mjs', capabilities: [{
        name: 'knowledge-marketplace', targets: [{ role: 'hub', process: 'api' }],
        permissions: [{ operation: 'project-knowledge', resource: 'collection-export', access: 'read' }],
      }], productContribution: {
        namespace: 'treeseed', sdk: '1.0.0', schemaDigest: digest(knowledgeBundle), routeIds: [], operationIds: ['listKnowledge'], tools: [],
      },
    },
  });
  const knowledge = await state.retain({ bundle: knowledgeBundle, tarball, evidence: {
    manifest, bundleDigest: digest(knowledgeBundle), tarballDigest: digest(tarball),
    integrity: 'sha512-' + createHash('sha512').update(tarball).digest('base64'),
  } });
  const enable = { actorId, installationRole: 'hub', expectedRevision: 0, action: 'enable' } as const;
  assert.equal((await runtime.change({ ...enable, scope: team, package: dns.evidence.manifest.name, releaseId: dns.id, changeId: randomUUID() })).kind, 'changed');
  const activate = { ...enable, package: manifest.name, releaseId: knowledge.id };
  assert.equal((await runtime.change({ ...activate, scope: workspace, changeId: randomUUID() })).kind, 'inadmissible');
  await state.retainPublication({ ...knowledge, placement: 'hub_and_spokes', publisher: 'east', publishedAt: new Date().toISOString() });
  assert.equal((await runtime.change({ ...activate, scope: team, changeId: randomUUID() })).kind, 'inadmissible');
  assert.equal((await runtime.change({ ...activate, scope: workspace, changeId: randomUUID() })).kind, 'changed');
  assert.equal(await runtime.use(workspace, manifest.name, 'api', 'knowledge-marketplace', (binding, pin) => {
    assert.equal(typeof (binding as { project?: unknown }).project, 'function');
    return Promise.resolve(pin.releaseId);
  }), knowledge.id);
  assert.equal((await runtime.change({ ...activate, scope: workspace, action: 'disable', expectedRevision: 1, changeId: randomUUID() })).kind, 'changed');
  assert.equal(await runtime.use(workspace, manifest.name, 'api', 'knowledge-marketplace', async () => assert.fail('disabled integration ran')), undefined);
  assert.equal(await runtime.use(team, dns.evidence.manifest.name, 'api', 'dns', async (_binding, pin) => pin.releaseId), dns.id);
  runtime.close();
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

async function candidateScope(state: IntegrationState) {
  const name = '@platfolio/staging-fixture';
  const stable = await retain(state, name, '1.0.0');
  await approve(state, stable, true);
  const version = '0.0.0-staging.42.1';
  const candidate: StagingIntegrationEvidence = {
    channel: 'staging_candidate', receiptId: 'staging-42-1', installationId: 'staging-hub', teamId: 'fixture-team',
    commit: 'a'.repeat(40), validationRunId: '42', validationAttempt: 1, buildRunId: '42', buildAttempt: 1,
    manifestDigest: digest(Buffer.from('candidate fixture')), tarballDigest: digest(Buffer.from(name + version)),
  };
  const release = await retain(state, name, version, candidate);
  await assert.rejects(() => retain(state, name, version));
  await assert.rejects(() => retain(state, name, '0.0.0-staging.42.2', candidate));
  const row = {
    id: 'stage-review', actorId, requestKey: randomUUID(), teamId: 'fixture-team', release, notes: 'Fixture',
    source: 'fixture', proof: 'provenance', status: 'in_review', submittedAt: new Date().toISOString(),
  } as const;
  assert.ok(await state.submit(row));
  assert.equal((await state.submit({ ...row, actorId: 'second-reviewer', requestKey: randomUUID() }))?.id, row.id);
  assert.equal(await state.decide({ id: row.id, actorId, requestKey: randomUUID(), expectedDigest: release.evidence.bundleDigest,
    action: 'approve_and_publish', expectedStatus: 'in_review', reason: 'invalid promotion',
    verified: { kind: 'platfolio_attestation', evidence: 'fixture' } }), undefined);
  const approveStage = { id: row.id, actorId, requestKey: randomUUID(),
    action: 'approve_for_staging', expectedStatus: 'in_review', expectedManifestDigest: candidate.manifestDigest,
    reason: 'approved exact candidate' } as const;
  assert.equal(await state.decide({ ...approveStage, expectedManifestDigest: candidate.tarballDigest }), undefined);
  assert.equal((await state.decide(approveStage))?.status, 'admitted');
  assert.equal((await state.decide(approveStage))?.status, 'admitted');
  assert.equal(await state.publication(release.id), undefined);
  assert.deepEqual((await state.catalog(name, undefined, 10)).map(item => item.id), [stable.id]);
  assert.deepEqual((await state.admittedCandidates(candidate.installationId, candidate.teamId, undefined, 10)).map(item => item.id), [release.id]);
  assert.deepEqual(await state.admittedCandidates(candidate.installationId, 'other-team', undefined, 10), []);
  const drivers = { trusted: { api: cordisIntegrationDriver() }, sandbox: {} };
  const staging = runtimeIntegrations(state, drivers, assert.fail, undefined, proof => proof.installationId === 'staging-hub');
  const other = runtimeIntegrations(state, drivers, assert.fail);
  try {
    const scope = { kind: 'team', teamId: candidate.teamId } as const;
    const base = { scope, package: name, actorId, installationRole: 'hub', action: 'enable', expectedRevision: 0 } as const;
    assert.equal((await staging.change({ ...base, releaseId: stable.id, changeId: randomUUID() })).kind, 'changed');
    const upgrade = { ...base, action: 'update', expectedRevision: 1, releaseId: release.id, changeId: randomUUID(),
      candidate: { installationId: candidate.installationId, manifestDigest: candidate.manifestDigest } } as const;
    assert.equal((await other.change(upgrade)).kind, 'inadmissible');
    assert.equal((await staging.change({ ...upgrade, scope: { kind: 'team', teamId: 'foreign' }, expectedRevision: 0,
      action: 'enable', changeId: randomUUID() })).kind, 'inadmissible');
    assert.equal((await staging.change(upgrade)).kind, 'changed');
    assert.equal(await staging.use(scope, name, 'api', 'dns', async (_adapter, pin) => pin.releaseId), release.id);
    assert.equal(await other.use(scope, name, 'api', 'dns', async () => assert.fail('candidate reached another installation')), undefined);
    assert.equal((await state.decide({ ...approveStage, action: 'withdraw', expectedStatus: 'admitted', requestKey: randomUUID() }))?.status, 'withdrawn');
    assert.equal(await staging.use(scope, name, 'api', 'dns', async () => assert.fail('withdrawn candidate ran')), undefined);
    const recorded = { scope, revision: 2, bundleDigest: release.evidence.bundleDigest };
    assert.equal(await staging.use(scope, name, 'api', 'dns', async (_adapter, pin) => pin.releaseId, recorded), release.id);
    assert.equal(await other.use(scope, name, 'api', 'dns', async () => assert.fail('recorded candidate reached an unconfigured installation'), recorded), undefined);
    const rolled = await staging.change({ ...base, action: 'rollback', expectedRevision: 2, releaseId: stable.id, changeId: randomUUID() });
    assert.equal(rolled.kind, 'changed');
    assert.equal(await staging.use(scope, name, 'api', 'dns', async (_adapter, pin) => pin.releaseId), stable.id);
  } finally {
    staging.close();
    other.close();
  }
}
test('staging candidate admission is private, revision scoped and supports retained rollback', async () => {
  const store = new MemoryStore();
  await candidateScope(store.runtimeIntegrations);
  await store.close();
});
test('Postgres stores private candidate admission and rollback separately from publication',
  { skip: !process.env.PLATFOLIO_DB_URL }, async t => {
  const connectionString = process.env.PLATFOLIO_DB_URL!;
  const schema = 'staging_candidate_fixture_' + randomUUID().replaceAll('-', '');
  await applyMigrations({ connectionString, schema });
  const store = new PostgresStore({ connectionString, schema });
  t.after(async () => { await store.close(); await dropSchema(connectionString, schema); });
  await candidateScope(store.runtimeIntegrations);
});
