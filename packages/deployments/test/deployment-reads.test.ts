import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { samplePlan } from '@platfolio/contracts';
import type { RailwayEnvironmentRemoval } from '../../contracts/src/railway-environment-removal.ts';
import { MemoryStore } from '../../contracts/src/memory-store.ts';
import { PostgresStore } from '../../contracts/src/postgres-store.ts';
import { applyMigrations, dropSchema } from '../../contracts/src/migrations.ts';
import { queuedBuild, type AppBuild } from '../../contracts/src/app-build.ts';
import { queuedAppDeployment, type AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { sourceBuilds } from '../src/source-builds.ts';
import type { SpokeServiceRequest } from '../../contracts/src/spoke-service-requests.ts';
import type { ServiceDraft } from '../../contracts/src/service-drafts.ts';
import { serviceRetirements } from '../src/service-retirements.ts';
import { appDrafts } from '../src/app-drafts.ts';
import { deploymentReviews, type DeploymentReview } from '../src/deployment-reviews.ts';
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

for (const driver of ['memory', 'postgres'] as const) {
  test(`reviewed removal clears an unused Portfolio entry without calling a provider (${driver})`,
    { skip: driver === 'postgres' && !database }, async (t) => {
    const schema = 'unused_environment_' + randomUUID().replaceAll('-', '');
    const postgres = driver === 'postgres' ? { connectionString: database!, schema } : undefined;
    if (postgres) await applyMigrations(postgres);
    const store = postgres ? new PostgresStore(postgres) : new MemoryStore();
    const execution = deploymentExecution(store, 'https://workspace.example', scope.teamId, noProviderCall, {
      checkVolumes: noProviderCall, apply: noProviderCall, rollback: noProviderCall, restore: noProviderCall, observe: noProviderCall,
      redeploy: noProviderCall, stage: noProviderCall, stageBuild: noProviderCall, promote: noProviderCall,
    });
    t.after(async () => {
      await execution.close();
      await store.close();
      if (postgres) await dropSchema(postgres.connectionString, schema);
    });
    const owner = await store.resolvePerson({ issuer: 'https://identity.example.test', subject: 'owner' });
    assert.ok(owner.ok);
    const personId = owner.value.person.id;
    const { appId, environment, teamId, installationId } = scope;
    const address = { teamId, appId, environment, personId };
    const now = new Date().toISOString();
    const digest = 'sha256:' + 'b'.repeat(64);
    assert.ok((await store.seedInstallationTeam({ id: teamId, personId, name: 'fixture-team' })).ok);
    assert.ok(await store.reserveAppDraft({ id: appId, operationId: randomUUID(), teamId, authorId: personId,
      slug: 'unused-app', displayName: 'Unused app', kind: 'hosted_application', requestDigest: digest, inputDigest: digest,
      createdAt: now, compose: { filename: 'compose.yaml', digest, text: 'services: {}' } }));
    const revision = 'draft-revision';
    assert.equal((await store.createAppEnvironment({ actorId: personId, key: randomUUID(), requestHash: digest,
      draft: { teamId, appId, name: environment, revision, mappings: { definitionDigest: digest, services: [] } } })).status, 'saved');
    const portfolio = appDrafts(store, 'https://workspace.example', installationId);
    assert.equal((await portfolio.list(address, {}))?.items.length, 1);
    const reviews = deploymentReviews(store, 'https://workspace.example', installationId, noProviderCall);
    const result = await reviews(address, { action: 'remove' }, randomUUID());
    assert.equal(result.status, 201);
    if (result.status !== 201) assert.fail();
    const { id, digest: reviewDigest } = result.body;
    const approvalId = randomUUID();
    assert.ok(await store.approveWorkspaceReview(id, personId, reviewDigest, approvalId, now));
    const saved = await store.readWorkspaceReview(id, personId);
    assert.ok(saved);
    const accepted = await execution.apply(saved.document as DeploymentReview, saved, approvalId);
    assert.equal(accepted.status, 202);
    for (let attempt = 0; attempt < 40; attempt++) {
      if ((await store.readAppDeployment(id))?.state === 'succeeded') break;
      await delay(25);
    }
    assert.equal((await store.readAppDeployment(id))?.state, 'succeeded');
    assert.equal((await portfolio.list(address, {}))?.items.length, 0);
    assert.equal((await portfolio.read(address, { id: appId }))?.state, 'archived');
    assert.equal((await execution.read(saved.document as DeploymentReview, id))?.body.evidence[0]?.source, 'platfolio');
  });
}

for (const driver of ['memory', 'postgres'] as const) {
  test(`dedicated Railway project removal records explicit confirmation and reuses it on retry (${driver})`,
    { skip: driver === 'postgres' && !database }, async (t) => {
    const schema = 'dedicated_removal_' + randomUUID().replaceAll('-', '');
    const postgres = driver === 'postgres' ? { connectionString: database!, schema } : undefined;
    if (postgres) await applyMigrations(postgres);
    const store = postgres ? new PostgresStore(postgres) : new MemoryStore();
    const projectId = 'fixture-railway-project';
    const name = 'fixture-app';
    const volumeId = 'fixture-disk';
    const baseEvidence = { projectId, environmentId: 'fixture-environment', volumesRemaining: [] };
    const projectRequests: (string | undefined)[] = [];
    const workspaceId = 'fixture-workspace';
    const connectionId = 'fixture-connection';
    const execution = deploymentExecution(store, 'https://workspace.example', scope.teamId,
      async () => ({ id: connectionId, status: 'verified', integrationId: 'railway', teamId: scope.teamId, allowedResources: [workspaceId] }), {
      checkVolumes: noProviderCall, apply: noProviderCall, rollback: noProviderCall, restore: noProviderCall, observe: noProviderCall,
      redeploy: noProviderCall, stage: noProviderCall, stageBuild: noProviderCall, promote: noProviderCall,
      async removeEnvironment(command) {
        assert.equal(command.mode, 'remove');
        assert.equal(command.pin.projectId, projectId);
        projectRequests.push(command.projectName);
        if (!command.projectName) return { ...baseEvidence, workloadsRemaining: ['fixture-service'], volumesPendingDeletion: [volumeId],
          projectRemoval: { name } };
        if (projectRequests.filter((request) => request === name).length === 1) return undefined;
        return { ...baseEvidence, workloadsRemaining: [], volumesPendingDeletion: [] };
      },
    });
    t.after(async () => {
      await execution.close();
      await store.close();
      if (postgres) await dropSchema(postgres.connectionString, schema);
    });
    const owner = await store.resolvePerson({ issuer: 'https://identity.example.test', subject: 'owner' });
    assert.ok(owner.ok);
    const { teamId, appId, environment } = scope;
    const personId = owner.value.person.id;
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const revision = 'draft-revision';
    const digest = 'sha256:' + 'b'.repeat(64);
    assert.ok((await store.seedInstallationTeam({ id: teamId, name: 'fixture-team', personId })).ok);
    assert.ok(await store.reserveAppDraft({ id: appId, operationId: randomUUID(), teamId, authorId: personId, slug: name,
      displayName: 'Fixture app', kind: 'hosted_application', requestDigest: digest, inputDigest: digest, createdAt: now,
      compose: { filename: 'compose.yaml', digest, text: 'services: {}' } }));
    assert.equal((await store.createAppEnvironment({ actorId: personId, key: randomUUID(), requestHash: digest,
      draft: { teamId, appId, name: environment, revision, mappings: { definitionDigest: digest, services: [] } } })).status, 'saved');

    const providerPlan = samplePlan({ teamId, instanceId: appId, provider: 'railway', planHash: 'a'.repeat(64) });
    providerPlan.environments = providerPlan.environments.filter(({ name }) => name === environment);
    const save = async (action: 'deploy' | 'remove', previous?: string, removal?: RailwayEnvironmentRemoval) => {
      const id = randomUUID();
      const approvalId = randomUUID();
      const document: DeploymentReview = { kind: 'deployment', mappingRevision: revision, providerTarget: workspaceId, providerPlan,
        plan: { id, digest, action, scope, targetConnection: connectionId, expiresAt, approval: 'human', changes: [], blockers: [] },
        ...(previous ? { previousDeploymentId: previous } : {}), ...(removal ? { removal } : {}) };
      assert.ok(await store.reserveWorkspaceReview({ id, teamId, actorId: personId, requestKey: randomUUID(),
        intentDigest: digest, digest, expiresAt, document }));
      const saved = await store.approveWorkspaceReview(id, personId, digest, approvalId, now);
      assert.ok(saved);
      return { id, approvalId, document, saved };
    };
    const prior = await save('deploy');
    const initial = await store.reserveAppDeployment({ ...prior, teamId, appId, environment, actorId: personId, action: 'deploy',
      mappingRevision: revision, createdAt: now });
    assert.ok(initial);
    const observed = providerPlan.environments[0]!.services.map(({ name: service, digest }) => ({
      service, digest, deploymentId: 'deployed-' + service,
    }));
    assert.ok(await store.writeAppDeployment({ ...initial, projectId, state: 'succeeded', observed, revision: 1, attempts: 1 }));
    const reviewed = await save('remove', prior.id, {
      placement: { projectId, environmentId: baseEvidence.environmentId,
        workloads: [{ name: observed[0]!.service, serviceId: 'fixture-service', instanceId: 'fixture-instance',
          deploymentId: observed[0]!.deploymentId, sourceImage: 'source-image', image: 'running-image' }],
        volumes: [{ id: 'fixture-attachment', volumeId, serviceId: 'fixture-service', mountPath: '/data' }],
      }, hostnames: [],
    });
    assert.equal((await execution.apply(reviewed.document, reviewed.saved, reviewed.approvalId)).status, 202);
    async function receipt(state: AppDeploymentRecord['state']) {
      for (let i = 0; i < 80; i++) {
        const operation = await execution.read(reviewed.document, reviewed.id);
        if (operation?.body.state === state) return operation.body;
        await delay(25);
      }
      assert.fail('Expected the removal journal to reach ' + state + ': ' + JSON.stringify(await execution.read(reviewed.document, reviewed.id)));
    }
    const held = await receipt('uncertain');
    assert.deepEqual(held.railwayAppRemoval, { disksHeldForDeletion: 1, project: { name } });
    assert.equal((await execution.confirmRailwayAppProjectRemoval(reviewed.document, reviewed.saved, 'another-project')).status, 409);
    assert.deepEqual(projectRequests, [undefined]);

    const accepted = await execution.confirmRailwayAppProjectRemoval(reviewed.document, reviewed.saved, name);
    assert.equal(accepted.status, 202);
    if (accepted.status !== 202) assert.fail();
    const confirmedAt = accepted.body.railwayAppRemoval?.project?.confirmedAt;
    assert.ok(confirmedAt);
    assert.equal((await receipt('uncertain')).railwayAppRemoval?.project?.confirmedAt, confirmedAt);
    assert.equal((await execution.retry(reviewed.document, reviewed.saved)).status, 202);
    const verified = await receipt('succeeded');
    assert.equal(verified.id, reviewed.id);
    assert.deepEqual(verified.railwayAppRemoval, { disksHeldForDeletion: 0, project: { name, confirmedAt } });
    assert.deepEqual(await execution.confirmRailwayAppProjectRemoval(reviewed.document, reviewed.saved, name),
      await execution.read(reviewed.document, reviewed.id));
    assert.deepEqual(projectRequests, [undefined, name, name]);
    assert.equal((await appDrafts(store, 'https://workspace.example', scope.installationId).list({ ...scope, personId }, {}))?.items.length, 0);
  });
}

test('offer retirement accepts an unused grant for a verified removed local consumer only', async () => {
  const { installationId, teamId, appId, environment } = scope;
  const serviceId = randomUUID();
  const consumer = { ...scope, appId: randomUUID() };
  let record = { id: randomUUID(), appName: 'Old app', consumer,
    decision: { choice: 'approve' } } as SpokeServiceRequest;
  let deployment: AppDeploymentRecord | undefined;
  const baseStore = scopedStore();
  const store = Object.assign(baseStore, {
    serviceDrafts: { ...baseStore.serviceDrafts, async publishedService() {
      return { id: serviceId, ...scope, input: { audience: 'workspace', name: 'Identity', capability: 'oidc', version: '1.0' },
        publication: { planId: randomUUID() } } as ServiceDraft;
    } },
    serviceRequests: { ...baseStore.serviceRequests, async list() { return [record]; } },
    async findAppDraft() { return { slug: 'fixture-app' } as NonNullable<Awaited<ReturnType<MemoryStore['findAppDraft']>>>; },
    async readTeamDirectory() { return [{ team: { id: teamId, name: 'workspace' } }] as Awaited<ReturnType<MemoryStore['readTeamDirectory']>>; },
    async latestAppDeployment() { return deployment; },
    async reserveWorkspaceReview(input: Parameters<MemoryStore['reserveWorkspaceReview']>[0]) { return input; },
  });
  const retire = serviceRetirements(store, installationId, 'https://workspace.example');
  const plan = async () => {
    const result = await retire.plan({ installationId, teamId, appId, environment, personId: actorId }, serviceId, randomUUID());
    assert.equal(result.status, 201);
    if (result.status !== 201) assert.fail();
    return result.body;
  };
  assert.equal((await plan()).blockers[0]?.code, 'precondition_failed');
  deployment = { ...queuedAppDeployment({ ...consumer, actorId, id: randomUUID(), createdAt,
    action: 'remove', approvalId: randomUUID(), mappingRevision: 'fixture' }), state: 'succeeded' };
  const removed = await plan();
  assert.deepEqual(removed.blockers, []);
  assert.ok(removed.changes.includes('Removed consumer · Old app · staging'));
  const unused = record;
  record = { ...record, placement: 'placed' };
  assert.equal((await plan()).blockers[0]?.code, 'precondition_failed');
  record = { ...unused, consumer: { ...consumer, installationId: 'external-spoke' } };
  assert.equal((await plan()).blockers[0]?.code, 'precondition_failed');
});
