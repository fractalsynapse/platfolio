import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { MemoryStore } from '../../contracts/src/memory-store.ts';
import { PostgresStore } from '../../contracts/src/postgres-store.ts';
import { applyMigrations, dropSchema } from '../../contracts/src/migrations.ts';
import { queuedBuild, type AppBuild } from '../../contracts/src/app-build.ts';
import { queuedAppDeployment, type AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { sourceBuilds } from '../src/source-builds.ts';
import { deploymentExecution } from '../src/deployment-execution.ts';

const target = { id: '6ee83219-a157-4cb6-9074-d709e8748548', teamId: 'fixture-team',
  appId: 'c5c4277a-56cf-4ef7-8fe9-0966baaab28c', environment: 'staging' };
const scope = { teamId: target.teamId, appId: target.appId, environment: target.environment, installationId: 'fixture-spoke' };
const createdAt = '2026-12-01T12:00:00.000Z';
const updatedAt = '2026-12-01T12:15:00.000Z';
const actorId = 'fixture-owner';
const memberId = 'fixture-member';
const address = { ...target, personId: memberId };
const noProviderCall = async (): Promise<never> => assert.fail('Reading stored history needs no provider request.');

function scopedStore() {
  return Object.assign(new MemoryStore(), {
    async getTeamMember(teamId: string, personId: string) {
      if (teamId === target.teamId && (personId === actorId || personId === memberId)) {
        return { ok: true, value: { teamId, personId, role: personId === actorId ? 'owner' : 'member', addedAt: createdAt } } as const;
      }
      return { ok: false, code: 'not-found', what: 'member', id: personId } as const;
    },
  });
}

test('a scoped build read gives teammates a fixed connection label and keeps private recovery instructions in the operation', async (t) => {
  const commit = 'a'.repeat(40);
  const digest = 'sha256:' + 'b'.repeat(64);
  const retrying = queuedBuild({ ...target, actorId, createdAt, requestKey: 'c'.repeat(64),
    source: { repository: 'platfolio-fixtures/starter-web', commit, workflow: 'build.yaml' },
    definitionCommit: commit, composeDigest: digest, pinDigest: digest });
  let record: AppBuild = { ...retrying, state: 'failed', reason: 'connection', updatedAt };
  const store = Object.assign(scopedStore(), { readAppBuild: async () => record });
  const builds = sourceBuilds(store, 'https://workspace.example', scope.installationId, scope.teamId,
    { dispatch: noProviderCall, observe: noProviderCall, verify: noProviderCall });
  t.after(builds.close);

  const visible = await builds.deployment(address);
  assert.ok(visible);
  assert.deepEqual(visible.summary, { change: 'build_source', updatedAt, requestedBy: actorId, blocker: 'GitHub access needs attention' });
  assert.equal(visible.deployment.applied, undefined);
  assert.equal(visible.deployment.operationId, undefined);
  assert.equal(await builds.read(memberId, target.id), undefined);
  assert.match((await builds.read(actorId, target.id))!.body.blockers[0]!.message, /grant Actions write/);
  assert.equal(await builds.deployment({ ...address, personId: 'unrelated-user' }), undefined);
  assert.equal(await builds.deployment({ ...address, environment: 'production' }), undefined);

  record = { ...retrying, reason: 'connection', updatedAt };
  assert.deepEqual((await builds.deployment(address))?.summary, { change: 'build_source', updatedAt, requestedBy: actorId });
});

test('a scoped deployment read takes action and update time from the journal even when the provider sent no evidence', async (t) => {
  const record: AppDeploymentRecord = { ...queuedAppDeployment({ ...target, actorId, createdAt, action: 'redeploy',
    approvalId: 'fixture-approval', mappingRevision: 'fixture-settings' }), state: 'failed', reason: 'secret_required', updatedAt };
  const store = scopedStore();
  const readStore = Object.assign(store, {
    async readAppDeploymentEvidence(candidate: typeof address) {
      if (candidate.id !== target.id || candidate.appId !== target.appId || candidate.environment !== target.environment ||
          !(await store.getTeamMember(candidate.teamId, candidate.personId)).ok) return;
      return { record, review: { kind: 'deployment', providerTarget: 'fixture-private-placement', plan: { scope } } };
    },
  });
  const deployments = deploymentExecution(readStore, 'https://workspace.example', scope.teamId, noProviderCall, {
    checkVolumes: noProviderCall, apply: noProviderCall, rollback: noProviderCall, restore: noProviderCall, observe: noProviderCall,
    redeploy: noProviderCall, stage: noProviderCall, stageBuild: noProviderCall, promote: noProviderCall,
  });
  t.after(deployments.close);

  const visible = await deployments.deployment(address);
  assert.deepEqual(visible, { deployment: { id: target.id, scope, state: 'failed', evidence: [] },
    summary: { change: 'redeploy', requestedBy: actorId, updatedAt, blocker: 'Required secrets are missing' } });
  assert.equal((await deployments.deployment({ ...address, personId: actorId }))?.deployment.operationId, target.id);
  assert.equal(await deployments.deployment({ ...address, teamId: 'another-team' }), undefined);
});

const database = process.env.PLATFOLIO_DB_URL;
for (const driver of ['memory', 'postgres'] as const) {
  test(`the deployment journal dispatches the reviewed first-admin invitation only after verification (${driver})`,
    { skip: driver === 'postgres' && !database }, async (t) => {
    const schema = 'first_administrator_' + randomUUID().replaceAll('-', '');
    const postgres = driver === 'postgres' ? { connectionString: database!, schema } : undefined;
    if (postgres) await applyMigrations(postgres);
    const store = postgres ? new PostgresStore(postgres) : new MemoryStore();
    let closeQueue: (() => Promise<void>) | undefined;
    t.after(async () => {
      await closeQueue?.();
      await store.close();
      if (postgres) await dropSchema(postgres.connectionString, schema);
    });
    const owner = await store.resolvePerson({ issuer: 'https://identity.example.test', subject: 'owner' });
    assert.ok(owner.ok);
    const personId = owner.value.person.id;
    const { teamId, appId, environment } = scope;
    assert.ok((await store.seedInstallationTeam({ id: teamId, personId, name: 'fixture-team' })).ok);
    const time = new Date().toISOString();
    const digest = 'sha256:' + 'a'.repeat(64);
    assert.ok(await store.reserveAppDraft({ id: appId, operationId: randomUUID(), teamId, authorId: personId,
      slug: 'fixture-app', displayName: 'Fixture app', kind: 'hosted_application', requestDigest: digest, inputDigest: digest,
      createdAt: time, compose: { filename: 'compose.yaml', digest, text: 'services: {}' } }));
    const version = 'draft-revision';
    assert.ok((await store.createAppEnvironment({ actorId: personId, key: randomUUID(), requestHash: digest,
      draft: { teamId, appId, name: environment, revision: version, mappings: { definitionDigest: digest, services: [] } } })).status === 'saved');
    const firstAdministrator = 'admin@example.test';
    const id = randomUUID();
    const approvalId = randomUUID();
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    assert.ok(await store.reserveWorkspaceReview({ id, teamId, actorId: personId, requestKey: randomUUID(), intentDigest: digest,
      digest, expiresAt, document: { kind: 'deployment', mappingRevision: version, firstAdministrator, plan: { scope, action: 'deploy' } } }));
    assert.ok(await store.approveWorkspaceReview(id, personId, digest, approvalId, time));
    const queued = await store.reserveAppDeployment({ id, teamId, appId, actorId: personId, environment, approvalId,
      mappingRevision: version, action: 'deploy', createdAt: time, inviteFirstAdministrator: true });
    assert.equal(queued?.firstAdministrator, 'pending');
    assert.equal(queued?.state, 'queued');
    const applying = await store.writeAppDeployment({ ...queued!, state: 'applying', revision: 1, attempts: 1 });
    assert.ok(applying);
    const blocked = await store.writeAppDeployment({ ...applying, state: 'failed', revision: 2, reason: 'runtime' });
    assert.ok(blocked);
    assert.deepEqual(await store.pendingAppDeployments(teamId), []);

    const verified = await store.writeAppDeployment({ ...applying, state: 'succeeded', revision: 3,
      observed: [{ service: 'web', digest, deploymentId: 'verified-service' }] });
    assert.ok(verified);
    assert.deepEqual(await store.pendingAppDeployments(teamId), [verified]);

    const deliveries: string[] = [];
    const deployments = deploymentExecution(store, 'https://workspace.example', teamId, noProviderCall, {
      checkVolumes: noProviderCall, apply: noProviderCall, rollback: noProviderCall, restore: noProviderCall, observe: noProviderCall,
      redeploy: noProviderCall, stage: noProviderCall, stageBuild: noProviderCall, promote: noProviderCall,
      async inviteFirstAdministrator(record, address) {
        assert.equal(record.id, id);
        assert.equal(record.state, 'succeeded');
        assert.equal(record.observed?.[0]?.deploymentId, 'verified-service');
        deliveries.push(address);
        return deliveries.length === 1 ? undefined : 'sent';
      },
    });
    closeQueue = deployments.close;
    for (let i = 0; i < 30 && (await store.readAppDeployment(id))?.firstAdministrator !== 'sent'; i++) await delay(100);
    assert.deepEqual(deliveries, [firstAdministrator, firstAdministrator]);
    assert.equal((await store.readAppDeployment(id))?.firstAdministrator, 'sent');
    assert.deepEqual(await store.pendingAppDeployments(teamId), []);
  });
}
