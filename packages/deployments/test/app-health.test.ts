import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { type InfraPlan } from '@platfolio/contracts';
import { databaseObservationLabel } from '@platfolio/api-contract/database-observation';
import type { AppBuild } from '../../contracts/src/app-build.ts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { MemoryStore } from '../../contracts/src/memory-store.ts';
import { buildImageName } from '../../contracts/src/spoke-registry-key.ts';
import { appEnvironments } from '../src/app-environments.ts';
import { appHealth } from '../src/app-health.ts';
import type { DeploymentReview, ReadConnection } from '../src/deployment-reviews.ts';
import { verifiedBuildPin } from '../src/verified-build.ts';

async function deployedEnvironment(privateApi = false) {
  const memory = new MemoryStore();
  const owner = await memory.resolvePerson({ issuer: 'https://identity.example.test', subject: 'owner' });
  const team = await memory.createTeam({ name: 'fixture-team' });
  assert.ok(owner.ok && team.ok);
  const personId = owner.value.person.id;
  const scope = { installationId: 'fixture-spoke', teamId: team.value.id, appId: randomUUID(), environment: 'production' };
  assert.ok((await memory.putTeamMember({ teamId: scope.teamId, personId, role: 'owner' })).ok);
  const address = { ...scope, personId };
  const now = Date.now();
  const time = new Date(now).toISOString();
  const deployedAt = new Date(now - 600_000).toISOString();
  const digest = 'sha256:' + 'a'.repeat(64);
  const artifacts = ['web', 'api'].map((service) => ({ service, digest, repository: 'registry.example.test/fixture/' + service,
    mediaType: 'application/vnd.oci.image.manifest.v1+json' }));
  const build: AppBuild = { id: randomUUID(), ...scope, actorId: personId, requestKey: 'b'.repeat(64),
    source: { repository: 'platfolio-fixtures/approved-source', commit: 'c'.repeat(40), workflow: 'build.yaml' },
    definitionCommit: 'c'.repeat(40), pinDigest: digest, composeDigest: digest, attempt: 1, revision: 1,
    createdAt: time, updatedAt: time, nextCheck: time, state: 'succeeded', verifiedArtifacts: { verifiedAt: time, artifacts } };
  const pin = verifiedBuildPin(build)!;
  const record: AppDeploymentRecord = { id: randomUUID(), ...scope, actorId: personId, action: 'deploy', state: 'succeeded',
    projectId: 'fixture-project', attempts: 1, revision: 1, createdAt: deployedAt, updatedAt: deployedAt,
    managedDatabases: [{ name: 'app-db', kind: 'postgres', instanceId: 'fixture-pg', observedAt: deployedAt }],
    observed: artifacts.map(({ service }) => ({ service, digest, deploymentId: 'deployed-' + service })) };
  const providerPlan: InfraPlan = { instanceId: scope.appId, teamId: scope.teamId, provider: 'railway', contract: 'test',
    planHash: '1'.repeat(64), manifestRef: { template: 'fixture', version: '0.1.0' }, environments: [{
      name: scope.environment, databases: [], buckets: [], services: artifacts.map((entry) => ({ name: entry.service,
        image: buildImageName(entry), digest, healthPath: '/ready', replicas: 1, limits: { cpu: 1, memoryMB: 512 }, env: [], secrets: [] })),
      domains: artifacts.filter(({ service }) => !privateApi || service !== 'api')
        .map(({ service }) => ({ service, port: 8080, host: service + '.example.test', verificationName: service })),
    }] };
  const review: DeploymentReview = { kind: 'deployment', mappingRevision: 'fixture', buildId: build.id, providerTarget: 'fixture-workspace', providerPlan,
    plan: { id: record.id, scope, action: 'deploy', digest, expiresAt: time, approval: 'human', blockers: [], changes: [],
      proposed: pin, targetConnection: 'railway' } };
  const hosting: ReadConnection = async () => ({ id: 'railway', status: 'verified', integrationId: 'railway',
    teamId: scope.teamId, allowedResources: ['fixture-workspace'] });
  const store = Object.assign(memory, {
    findAppDraft: async () => ({ id: scope.appId, teamId: scope.teamId, authorId: personId,
      operationId: record.id, displayName: 'Starter Web', slug: 'starter-web', kind: 'starter_template' as const,
      createdAt: time, requestDigest: digest, inputDigest: digest }),
    listAppEnvironments: async () => [{ teamId: scope.teamId, appId: scope.appId, name: scope.environment,
      revision: 'fixture', mappings: { definitionDigest: digest, services: [] } }],
    latestAppDeployment: async () => record,
    readAppDeploymentEvidence: async () => ({ record, review }),
    readAppBuild: async () => build,
    notificationInbox: { ...memory.notificationInbox, availability: async () => ({ deploymentId: record.id, at: time, failedSamples: 0 }) },
  });
  return { store, address, hosting, time, now, pin, record };
}

test('owners check only fresh reports scoped to the applied private worker and retain the endpoint evidence', async () => {
  const { store, address, record, time, now, pin } = await deployedEnvironment(true);
  const health = appHealth(store, address.installationId, 'https://spoke.example.test', address.teamId,
    async () => assert.fail('Worker reports do not require a Railway connection'),
    async () => assert.fail('Worker reports must not probe a URL'), () => now);
  const request = (key = randomUUID()) => health.request(address, 'worker_processing', key);
  const requestKey = randomUUID();
  const missing = await request(requestKey);
  assert.equal(missing.status, 202, JSON.stringify(missing));
  assert.equal(missing.body.state, 'uncertain');
  assert.equal(missing.body.action, 'check_worker_processing');
  assert.deepEqual(missing.body.before, pin);
  const outdated = new Date(now - 240_000).toISOString();
  await store.workerProcessingReports.record(record.id, 'api', { ready: false, completedJobs: 4, observedAt: outdated });
  const stale = await request();
  assert.equal(stale.status, 202);
  assert.equal(stale.body.state, 'uncertain');
  assert.equal(stale.body.evidence[0]?.observedAt, outdated);
  const failedAt = new Date(now - 5000).toISOString();
  await store.workerProcessingReports.record(record.id, 'api', { ready: false, completedJobs: 4, observedAt: failedAt });
  const failed = await request();
  assert.equal(failed.status, 202);
  assert.equal(failed.body.state, 'failed');
  await store.workerProcessingReports.record(record.id, 'api', { ready: true, completedJobs: 0, observedAt: time });
  const ready = await request();
  assert.equal(ready.status, 202);
  assert.equal(ready.body.state, 'succeeded');
  assert.equal(ready.body.evidence[0]?.observedAt, time);
  assert.deepEqual(await request(requestKey), missing);
  assert.deepEqual(await health.read(address.personId, ready.body.id), ready);
  assert.equal(await store.latestAppHealthExecution(address, record.id), undefined);
});

test('a confirmed endpoint failure survives an incomplete check while deployment drift invalidates the result', async () => {
  const { store, address, hosting, time, pin } = await deployedEnvironment();
  let responses: Array<'failed' | 'verified' | 'changed' | undefined> = [];
  const called: string[] = [];
  const health = appHealth(store, address.installationId, 'https://spoke.example.test', address.teamId, hosting, async (target) => {
    assert.equal(target.projectId, 'fixture-project');
    assert.equal(target.environment, address.environment);
    assert.equal(target.service.deploymentId, 'deployed-' + target.service.service);
    called.push(target.service.service);
    const result = responses.shift();
    if (result === 'changed') return { outcome: 'changed', domains: [], observedAt: time };
    if (result) return { outcome: 'observed', domains: [], observedAt: time, endpoint: result };
  });
  for (const [checks, state] of [
    [['failed', undefined], 'failed'],
    [[undefined, 'failed'], 'failed'],
    [[undefined, 'changed'], 'uncertain'],
    [['verified', undefined], 'uncertain'],
    [['verified', 'verified'], 'succeeded'],
  ] as const) {
    responses = [...checks];
    called.length = 0;
    const key = randomUUID();
    const result = await health.request(address, 'health', key);
    assert.equal(result.status, 202, JSON.stringify(result));
    assert.equal(result.body.state, state);
    assert.deepEqual(result.body.before, pin);
    assert.deepEqual(await health.request(address, 'health', key), result);
    assert.deepEqual(called, ['web', 'api']);
  }
});

test('an overdue endpoint result cannot produce a healthy headline from a current provider sample', async () => {
  const { store, address, hosting, time, now, pin } = await deployedEnvironment();
  const health = appHealth(store, address.installationId, 'https://spoke.example.test', address.teamId, hosting,
    async () => ({ outcome: 'observed', endpoint: 'verified', domains: [], observedAt: time }), () => now - 300_000);
  const checked = await health.request(address, 'health', randomUUID());
  assert.equal(checked.status, 202, JSON.stringify(checked));
  const environments = appEnvironments(store, async () => undefined, async () => true);
  const result = await environments.read(address);
  assert.equal(result?.state, 'unknown');
  assert.deepEqual(result?.applied, pin);
  assert.ok(result?.evidence.some(({ source, result, freshness }) => source === 'provider' && result === 'verified' && freshness === 'current'));
  assert.ok(result?.evidence.some(({ source, result, freshness }) => source === 'application' && result === 'verified' && freshness === 'stale'));
});

test('managed database evidence ages independently from a healthy workload sample', async () => {
  const { store, address, pin } = await deployedEnvironment();
  const environment = await appEnvironments(store, async () => undefined, async () => true).read(address);
  const database = environment?.evidence.find(databaseObservationLabel);
  assert.equal(environment?.state, 'healthy');
  assert.deepEqual(environment?.applied, pin);
  assert.equal(database?.freshness, 'stale');
  assert.equal(database?.result, 'verified');
  assert.equal(database && databaseObservationLabel(database), 'PostgreSQL · app-db');
  assert.equal(JSON.stringify(environment).includes('fixture-pg'), false);
});

test('a verified Compose upload exposes the existing deployment for a new review without inventing a release pin', async () => {
  const { store, address, record } = await deployedEnvironment();
  const read = store.readAppDeploymentEvidence;
  store.readAppDeploymentEvidence = async () => {
    const { review, ...stored } = await read();
    const { proposed: _pin, ...plan } = review.plan;
    return { ...stored, review: { ...review, plan } };
  };
  const environment = await appEnvironments(store, async () => undefined, async () => true).read(address);
  assert.equal(environment?.applied, undefined);
  assert.equal(environment?.state, 'unknown');
  assert.deepEqual(environment?.evidence, [{ source: 'provider', freshness: 'stale',
    observedAt: record.updatedAt, result: 'verified', reference: record.id }]);
});
