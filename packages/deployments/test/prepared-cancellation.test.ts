import assert from 'node:assert/strict';
import { test } from 'node:test';
import { physicalServiceName, samplePlan, type HostingTarget, type StateSnapshot } from '@platfolio/contracts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { canCancelPrepared, deploymentOperation } from '../src/deployment-operation.ts';
import type { DeploymentReview } from '../src/deployment-reviews.ts';

test('a new review can replace an uncertain acquired deployment only before any app source is attached', async () => {
  const plan = samplePlan({ provider: 'railway' });
  const [environment] = plan.environments;
  assert.ok(environment);
  const target: HostingTarget = {
    id: plan.instanceId, teamId: plan.teamId, provider: 'railway', name: 'fixture-app', workspaceId: 'fixture-workspace',
    artifact: { receiptId: 'fixture-receipt', images: ['fixture.example.test/web:release@' + environment.services[0]!.digest],
      selection: { platformId: 'fixture-app', version: '0.1.0', descriptorDigest: 'sha256:' + 'a'.repeat(64) } },
  };
  const at = '2026-12-08T00:00:00.000Z';
  const record: AppDeploymentRecord = { id: '760a6f73-36fd-43c1-8f29-afe2563a3ec2', appId: target.id,
    teamId: target.teamId, actorId: 'fixture-owner', action: 'deploy', environment: environment.name,
    state: 'uncertain', reason: 'unconfirmed', revision: 2, attempts: 1, updatedAt: at, createdAt: at };
  const review = { kind: 'deployment', providerPlan: { ...plan, environments: [environment] }, mappingRevision: 'fixture-revision',
    plan: { proposed: { kind: 'release' }, scope: { teamId: record.teamId, appId: record.appId, environment: record.environment } },
  } as DeploymentReview;
  const snapshot: StateSnapshot = { instanceId: target.id, projectExternalId: 'fixture-project', capturedAt: at,
    placement: { workspaceId: 'fixture-workspace', workspaceName: 'Fixture', projectName: target.name },
    services: environment.services.map(({ name }, index) => ({ name: physicalServiceName(name, environment.name),
      environment: environment.name, externalId: 'fixture-service-' + index, image: 'unknown', status: 'stopped', numReplicas: 0 })),
    domains: [], ceilings: [] };
  const check = (state: StateSnapshot | false, existing?: AppDeploymentRecord) =>
    canCancelPrepared(record, review, async () => existing, async () => target, async () => state);
  assert.equal(deploymentOperation('https://fixture.example.test', record, review).body.cancellable, true);
  assert.equal(await check(snapshot), true);
  assert.equal(await check(false), false);
  assert.equal(await check({ ...snapshot, services: [] }), false);
  assert.equal(await check({ ...snapshot, placement: { ...snapshot.placement!, workspaceId: 'different-workspace' } }), false);
  for (const service of [
    { ...snapshot.services[0]!, image: target.artifact!.images[0]! },
    { ...snapshot.services[0]!, status: 'pending' as const },
    { ...snapshot.services[0]!, rawStatus: 'REMOVED' },
  ]) {
    assert.equal(await check({ ...snapshot, services: [service, ...snapshot.services.slice(1)] }), false);
  }
  assert.equal(await check(snapshot, { ...record, state: 'succeeded' }), false);

  const buildId = '302a967d-0159-4509-bff2-be875904305c';
  const buildReview = { ...review, buildId, plan: { ...review.plan, proposed: { kind: 'source' } } } as DeploymentReview;
  const { artifact: _artifact, ...placement } = target;
  const buildTarget = { ...placement, build: { id: buildId, environment: 'production' as const, images: [] } };
  const checkBuild = (state: StateSnapshot, selected = buildTarget) =>
    canCancelPrepared(record, buildReview, async () => undefined, async () => selected, async () => state);
  assert.equal(deploymentOperation('https://fixture.example.test', record, buildReview).body.cancellable, true);
  assert.equal(await checkBuild(snapshot), true);
  assert.equal(await checkBuild(snapshot, { ...buildTarget, build: { ...buildTarget.build, id: record.id } }), false);
  assert.equal(await checkBuild({ ...snapshot,
    services: [{ ...snapshot.services[0]!, deploymentId: 'provider-deployment' }, ...snapshot.services.slice(1)] }), false);
  const rejected = deploymentOperation('https://fixture.example.test',
    { ...record, state: 'failed', reason: 'production_configuration' }, buildReview).body;
  assert.equal(rejected.retryable, false);
  assert.deepEqual(rejected.blockers, [{ code: 'precondition_failed',
    message: 'Edit the rejected HTTP readiness path in Configuration, then review and apply the deployment again.' }]);
});
