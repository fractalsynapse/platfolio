import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import { physicalServiceName, signToken, type createIdentityFixture, type CustomerHostingCommand, type InfraPlan, type StateSnapshot } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';
import { registryBuildNamespace } from '../../../../packages/contracts/src/spoke-registry-key.ts';
import { proveBuildReview } from './source-build-acceptance.ts';
import type { GithubComposeSource } from '../../../../packages/contracts/src/github-connection.ts';
import { draftCompose } from './compose-draft.ts';

export function sourcePromotionProvider() {
  let snapshot: StateSnapshot | undefined;
  let applications = 0;
  const update = (plan: InfraPlan) => {
    const target = plan.environments[0]!;
    const previous = snapshot?.services.filter(({ environment }) => environment !== target.name) ?? [];
    const services = target.services.map(({ name, image, digest }) => ({
      environment: target.name, name: physicalServiceName(name, target.name), externalId: name + '-' + target.name,
      status: 'live' as const, numReplicas: 1, image: image + '@' + digest, deployedDigest: digest,
      deploymentId: target.name + '-' + digest.slice(7, 15),
    }));
    snapshot = { projectExternalId: 'source-fixture-project', instanceId: plan.instanceId, capturedAt: new Date().toISOString(),
      services: [...previous, ...services], domains: [], ceilings: [] };
    return snapshot;
  };
  return {
    applications: () => applications,
    reply(command: CustomerHostingCommand) {
      if (command.action === 'hosting-apply' && command.body.target.build) {
        const { plan, target } = command.body;
        assert.equal(plan.environments[0]?.name, target.build!.environment);
        const started = update(plan);
        return Response.json({ instanceId: started.instanceId, services: started.services, domains: started.domains,
          planHash: plan.planHash, verified: true, failures: [], noop: false });
      }
      if (command.action === 'hosting-observe' && command.body.build && snapshot?.instanceId === command.body.id) return Response.json(snapshot);
      if (command.action !== 'hosting-promote-build') return;
      const { target, plan, previous, staged, reviewedStagingPlan, readOnly } = command.body;
      assert.equal(target.build?.environment, 'staging');
      assert.equal(target.id, snapshot?.instanceId);
      assert.equal(previous.projectId, snapshot?.projectExternalId);
      assert.equal(staged.projectId, snapshot?.projectExternalId);
      assert.equal(reviewedStagingPlan.planHash, staged.planHash);
      assert.equal(previous.services[0]?.deploymentId, snapshot?.services.find(({ environment }) => environment === 'production')?.deploymentId);
      assert.equal(staged.services[0]?.deploymentId, snapshot?.services.find(({ environment }) => environment === 'staging')?.deploymentId);
      assert.equal(plan.environments[0]?.name, 'production');
      assert.equal(plan.environments[0]?.services[0]?.digest, staged.services[0]?.digest);
      assert.notEqual(previous.services[0]?.digest, staged.services[0]?.digest);
      if (readOnly) return Response.json(snapshot);
      applications++;
      return Response.json(update(plan));
    },
  };
}

export const newerSourceCommit = 'dc'.repeat(20);
const changedComposeCommit = 'de'.repeat(20);

export function sourceComposeForBuild(source: GithubComposeSource, repository: string) {
  assert.equal(source.repository, repository);
  assert.equal(source.composePath, 'compose.yaml');
  if (source.commit === changedComposeCommit) return Response.json({ ...source, text: draftCompose + '\n# changed' });
  assert.equal(source.commit, newerSourceCommit);
  return Response.json({ ...source, text: draftCompose });
}

type Plan = components['schemas']['Plan'];
type State = components['schemas']['OperationState'];
export async function verifySourcePromotion({ client, mcp, stage, headers, commit, repo, api, slug, identity, provider }: {
  client: () => ReturnType<typeof createProductClient>; mcp: Client; stage: Plan; headers: { Authorization: string };
  commit: string; repo: string; api: string; slug: string; identity: ReturnType<typeof createIdentityFixture>;
  provider: ReturnType<typeof sourcePromotionProvider>;
}) {
  const app = { teamId: stage.scope.teamId!, appId: stage.scope.appId! };
  const production = { ...app, environment: 'production' };
  const header = () => ({ 'Idempotency-Key': randomUUID() });
  async function wait(operationId: string, requested: State) {
    const deadline = Date.now() + 12_000;
    let state: State | undefined;
    do {
      const result = await client().GET('/operations/{operationId}', { headers, params: { path: { operationId } } });
      state = result.data?.state;
      if (state === requested) return result.data!;
      if (state === 'failed' || state === 'uncertain') assert.fail(JSON.stringify(result.data?.blockers));
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    assert.fail('Expected operation to reach ' + requested + ', last observed state: ' + state);
  }
  async function apply(plan: Plan) {
    const path = { planId: plan.id };
    const approved = await client().POST('/plans/{planId}/approvals', { headers, params: { path, header: header() }, body: { digest: plan.digest } });
    assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
    const result = await client().POST('/plans/{planId}/applications', {
      headers, params: { path, header: header() }, body: { digest: plan.digest, approvalId: approved.data!.id },
    });
    assert.equal(result.response.status, 202, JSON.stringify(result.error));
    return wait(result.data!.id, 'succeeded');
  }
  await apply(stage);
  const created = await client().POST('/teams/{teamId}/apps/{appId}/environments', {
    headers, params: { path: app, header: header() }, body: { name: 'production' },
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.error));
  const buildPath = '/teams/{teamId}/apps/{appId}/environments/{environment}/builds' as const;
  const requestBuild = (sourceCommit: string, requestHeader = header()) => client().POST(buildPath, {
    headers, params: { path: production, header: requestHeader }, body: { sourceCommit, workflowRef: 'build.yaml' },
  });
  const changed = await requestBuild(changedComposeCommit);
  assert.equal(changed.response.status, 202, JSON.stringify(changed.error));
  const refused = await wait(changed.data!.id, 'failed');
  assert.match(refused.blockers[0]!.message, /match the saved deployment definition/);
  assert.equal(refused.retryable, false);
  const selectedRequest = header();
  const build = await requestBuild(newerSourceCommit, selectedRequest);
  assert.equal(build.response.status, 202, JSON.stringify(build.error));
  assert.equal(build.data?.before?.sourceCommit, newerSourceCommit);
  assert.equal((await requestBuild(newerSourceCommit, selectedRequest)).data?.id, build.data?.id);
  assert.equal((await requestBuild(changedComposeCommit, selectedRequest)).response.status, 409);
  const buildId = build.data!.id;
  await wait(buildId, 'verifying');
  const ingress = '/worker/release-artifacts';
  const ref = 'refs/heads/main';
  const token = (sha: string) => signToken(identity, { issuer: 'https://token.actions.githubusercontent.com', audience: api + '/api/v2' + ingress + '#' + buildId + '-1',
    extra: { iat: Math.floor(Date.now() / 1000), repository: repo, repository_id: '123', sha, workflow_sha: sha, ref,
      workflow_ref: repo + '/.github/workflows/build.yaml@' + ref, event_name: 'workflow_dispatch', run_id: '3', run_attempt: '1' } });
  const report = (sha: string) => client().POST(ingress, {
    headers: { Authorization: 'Bearer ' + token(sha) }, params: { header: header() },
    body: { connectionId: 'included', observedAt: new Date().toISOString(), artifacts: [{
      service: 'web', digest: 'sha256:' + 'e4'.repeat(32), repository: registryBuildNamespace(app.teamId, slug) + '/web',
    }] },
  });
  assert.equal((await report(commit)).response.status, 404);
  assert.deepEqual((await report(newerSourceCommit)).data, { accepted: true });
  const old = await wait(buildId, 'succeeded');
  assert.equal(old.observed?.sourceCommit, newerSourceCommit);
  assert.equal(stage.proposed?.sourceCommit, commit);
  const previous = await proveBuildReview(client, mcp, headers, production, old.observed!);
  await apply(previous);
  const input = { action: 'promote_release' as const, stagingDeploymentId: stage.id, expectedAppliedDigest: previous.proposed!.digest };
  const requestKey = randomUUID();
  const planned = await client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
    headers, params: { path: production, header: { 'Idempotency-Key': requestKey } }, body: input,
  });
  assert.equal(planned.response.status, 201, JSON.stringify(planned.error));
  assert.deepEqual(planned.data?.blockers, []);
  assert.deepEqual(planned.data?.proposed, stage.proposed);
  assert.deepEqual(planned.data?.expected, previous.proposed);
  const preview = await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...production, requestKey, input } });
  assert.deepEqual(preview.structuredContent, { ok: true, result: planned.data });
  const applied = await apply(planned.data!);
  assert.deepEqual(applied.observed, stage.proposed);
  assert.equal(provider.applications(), 1);
}
