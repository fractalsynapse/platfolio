import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HostingTarget } from '@platfolio/contracts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import type { DeploymentReview } from '../src/deployment-reviews.ts';
import { applyReviewedRedeploy, type RedeployWorker } from '../src/reviewed-redeploy.ts';

test('a missing configuration acknowledgement cannot certify an unrelated same-image deploy', async () => {
  const target: HostingTarget = { id: 'app', teamId: 'team', name: 'starter-web', provider: 'railway', workspaceId: 'workspace' };
  const common = { teamId: target.teamId, appId: target.id, actorId: 'owner', environment: 'production',
    revision: 0, attempts: 0, createdAt: '2026-12-07T00:00:00Z', updatedAt: '2026-12-07T00:00:00Z' };
  const hex = 'sha256:' + 'a'.repeat(64);
  const prior: AppDeploymentRecord = { ...common, id: 'prior', action: 'deploy', state: 'succeeded', projectId: 'project',
    observed: [{ service: 'web', digest: hex, deploymentId: 'provider-before' }] };
  let current: AppDeploymentRecord = { ...common, id: 'configuration', action: 'apply_configuration', state: 'queued' };
  const configuration = { projectId: 'project', name: 'UI_BRAND', value: 'Reviewed header' };
  const review: DeploymentReview = { kind: 'deployment', mappingRevision: 'revision', previousDeploymentId: prior.id,
    redeployService: 'web', configurationWrite: configuration,
    plan: { id: current.id, digest: hex, expiresAt: '2026-12-07T01:00:00Z', blockers: [], changes: [], approval: 'human',
      scope: { installationId: 'spoke', teamId: target.teamId, appId: target.id, environment: current.environment }, action: current.action } };
  let calls = 0;
  const worker: RedeployWorker = {
    async redeploy(input) {
      assert.deepEqual(input, { target, environment: 'production', service: 'web', previous: prior.observed, configuration });
      calls++;
      // The first reply was lost. By the second call the prior deployment is no longer the current one.
      return calls === 1 ? undefined : 'stale';
    },
    async observe() { assert.fail('Do not accept a deployment ID without the acknowledgement for this setting'); },
  };
  const write: Parameters<typeof applyReviewedRedeploy>[5] = async (record, update) => {
    current = { ...record, ...update, revision: record.revision + 1 };
    return current;
  };
  await applyReviewedRedeploy(current, review, target, prior, worker, write);
  assert.equal(current.state, 'uncertain');
  assert.equal(current.configurationDeploymentId, undefined);
  await applyReviewedRedeploy(current, review, target, prior, worker, write);
  assert.equal(current.state, 'failed');
  assert.equal(current.reason, 'pin_changed');
  assert.equal(calls, 2);
});
