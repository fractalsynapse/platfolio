import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import { physicalServiceName, signToken, type createIdentityFixture, type CustomerHostingCommand, type InfraPlan, type StateSnapshot } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';
import { registryBuildNamespace } from '../../../../packages/contracts/src/spoke-registry-key.ts';
import { proveBuildReview } from './source-build-acceptance.ts';
import type { GithubComposeRead } from '../../../../packages/contracts/src/github-connection.ts';
import { draftCompose } from './compose-draft.ts';

export function sourcePromotionProvider(source: 'starter' | 'compose') {
  let snapshot: StateSnapshot | undefined;
  let applications = 0;
  let stageApplications = 0;
  const runs = new Map<string, number>();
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
    stageApplications: () => stageApplications,
    run(buildId: string, observation = false) {
      const runId = runs.get(buildId) ?? runs.size + 3;
      runs.set(buildId, runId);
      return Response.json({ state: observation ? 'built' : 'running', runId, repositoryId: 123 });
    },
    reply(command: CustomerHostingCommand) {
      if (command.action === 'hosting-apply' && command.body.target.build) {
        const { plan, target } = command.body;
        const destination = plan.environments[0]!;
        if (source === 'starter' && destination.name === 'production') {
          assert.equal(target.build!.environment, 'staging');
          const staged = snapshot?.services.find(({ environment, name }) => environment === 'staging' && name === physicalServiceName('web', environment));
          assert.ok(staged);
          assert.equal(destination.services.find(({ name }) => name === 'web')?.digest, staged.deployedDigest);
        } else assert.equal(destination.name, target.build!.environment);
        const started = update(plan);
        return Response.json({ instanceId: started.instanceId, services: started.services, domains: started.domains,
          planHash: plan.planHash, verified: true, failures: [], noop: false });
      }
      if (command.action === 'hosting-observe' && command.body.build && snapshot?.instanceId === command.body.id) return Response.json(snapshot);
      if (command.action === 'hosting-stage-build') {
        const { target, plan, previous, readOnly } = command.body;
        assert.equal(target.build?.environment, 'staging');
        assert.equal(target.id, snapshot?.instanceId);
        assert.equal(previous.projectId, snapshot?.projectExternalId);
        const staging = snapshot?.services.find(({ environment }) => environment === 'staging');
        assert.equal(plan.environments.length, 1);
        assert.equal(plan.environments[0]?.name, 'staging');
        if (readOnly === 'verify') {
          assert.equal(staging?.deployedDigest, plan.environments[0]?.services[0]?.digest);
          return Response.json(snapshot);
        }
        assert.equal(previous.services[0]?.deploymentId, staging?.deploymentId);
        if (readOnly === 'check') return Response.json(snapshot);
        stageApplications++;
        update(plan);
        return new Response(null, { status: 503 });
      }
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
const newerSourceTag = '0.1.1';
const changedComposeTag = '0.1.2';
export const starterSourceTag = '0.1.0';

export function sourceComposeForBuild(source: GithubComposeRead, repository: string) {
  assert.equal(source.repository, repository);
  assert.equal(source.composePath, 'compose.yaml');
  const commit = source.tag === starterSourceTag ? 'a1'.repeat(20) : source.tag === newerSourceTag ? newerSourceCommit
    : source.tag === changedComposeTag ? changedComposeCommit : undefined;
  if (!commit) return new Response(null, { status: 404 });
  if ('commit' in source) assert.equal(commit, source.commit);
  const path = 'hostingDefaultsPath' in source ? source.hostingDefaultsPath : undefined;
  return Response.json({ repository, commit, tag: source.tag, composePath: source.composePath,
    ...(path ? { hostingDefaults: { state: 'missing', filename: path } } : {}),
    text: commit === changedComposeCommit ? draftCompose + '\n# changed' : draftCompose });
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
  async function apply(plan: Plan, requested: State = 'succeeded') {
    const path = { planId: plan.id };
    const approved = await client().POST('/plans/{planId}/approvals', { headers, params: { path, header: header() }, body: { digest: plan.digest } });
    assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
    const result = await client().POST('/plans/{planId}/applications', {
      headers, params: { path, header: header() }, body: { digest: plan.digest, approvalId: approved.data!.id },
    });
    assert.equal(result.response.status, 202, JSON.stringify(result.error));
    return wait(result.data!.id, requested);
  }
  await apply(stage);
  const created = await client().POST('/teams/{teamId}/apps/{appId}/environments', {
    headers, params: { path: app, header: header() }, body: { name: 'production' },
  });
  assert.equal(created.response.status, 201, JSON.stringify(created.error));
  const buildPath = '/teams/{teamId}/apps/{appId}/environments/{environment}/builds' as const;
  const requestBuild = (sourceTag: string, requestHeader = header(), buildPathScope = production) => client().POST(buildPath, {
    headers, params: { path: buildPathScope, header: requestHeader }, body: { sourceTag, workflowRef: 'build.yaml' },
  });
  const changed = await requestBuild(changedComposeTag);
  assert.equal(changed.response.status, 422, JSON.stringify(changed.error));
  const selectedRequest = header();
  const build = await requestBuild(newerSourceTag, selectedRequest);
  assert.equal(build.response.status, 202, JSON.stringify(build.error));
  assert.equal(build.data?.before?.sourceCommit, newerSourceCommit);
  assert.equal(build.data?.before?.sourceTag, newerSourceTag);
  assert.equal((await requestBuild(newerSourceTag, selectedRequest)).data?.id, build.data?.id);
  async function verifiedRun(id: string, run: number, digest: string, wrongRevision?: string) {
    await wait(id, 'verifying');
    const ingress = '/worker/release-artifacts' as const;
    const ref = 'refs/tags/' + newerSourceTag;
    const token = (sha: string) => signToken(identity, { issuer: 'https://token.actions.githubusercontent.com', audience: api + '/api/v2' + ingress + '#' + id + '-1',
      extra: { iat: Math.floor(Date.now() / 1000), repository: repo, repository_id: '123', sha, workflow_sha: sha, ref,
        workflow_ref: repo + '/.github/workflows/build.yaml@' + ref, event_name: 'workflow_dispatch', run_id: String(run), run_attempt: '1' } });
    const report = (sha: string) => client().POST(ingress, {
      headers: { Authorization: 'Bearer ' + token(sha) }, params: { header: header() },
      body: { connectionId: 'included', observedAt: new Date().toISOString(), artifacts: [{
        service: 'web', digest, repository: registryBuildNamespace(app.teamId, slug) + '/web',
      }] },
    });
    if (wrongRevision) assert.equal((await report(wrongRevision)).response.status, 404);
    assert.deepEqual((await report(newerSourceCommit)).data, { accepted: true });
    const verified = await wait(id, 'succeeded');
    assert.equal(verified.observed?.sourceCommit, newerSourceCommit);
    return verified.observed!;
  }

  assert.ok(stage.proposed);
  assert.equal(stage.proposed.sourceCommit, commit);
  const unstaged = await verifiedRun(build.data!.id, 3, 'sha256:' + 'e4'.repeat(32), commit);
  // A newer successful build in Production cannot displace the starter image
  // that actually passed deployment in Staging.
  assert.notEqual(unstaged.digest, stage.proposed.digest);
  const previous = await proveBuildReview(client, mcp, headers, production, stage.proposed);
  assert.deepEqual((await apply(previous)).observed, stage.proposed);
  const stageScope = { ...app, environment: 'staging' };
  const next = await requestBuild(newerSourceTag, header(), stageScope);
  assert.equal(next.response.status, 202, JSON.stringify(next.error));
  const newer = await verifiedRun(next.data!.id, 4, 'sha256:' + 'f5'.repeat(32));
  const stageInput = { action: 'deploy' as const, expectedAppliedDigest: stage.proposed!.digest };
  const path = '/teams/{teamId}/apps/{appId}/environments/{environment}/plans' as const;
  assert.equal((await client().POST(path, {
    headers, params: { path: stageScope, header: header() }, body: { ...stageInput, expectedAppliedDigest: 'sha256:' + 'e'.repeat(64) },
  })).response.status, 412);
  const mappingsPath = '/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings' as const;
  const originalSettings = await client().GET(mappingsPath, { headers, params: { path: stageScope } });
  assert.ok(originalSettings.data);
  const settings = originalSettings.data.mappings;
  const saveSettings = (revision: string, mappings: components['schemas']['HostingMappings']) => client().PUT(mappingsPath, {
    headers, params: { path: stageScope, header: { ...header(), 'If-Match': revision } }, body: mappings,
  });
  const incompatible = await saveSettings(originalSettings.data.revision, {
    ...settings, services: settings.services.map((item) => item.service === 'web' ? { ...item, exposure: 'private' } : item),
  });
  assert.equal(incompatible.response.status, 200, JSON.stringify(incompatible.error));
  const blocked = await client().POST(path, { headers, params: { path: stageScope, header: header() }, body: stageInput });
  assert.ok(blocked.data?.blockers.some(({ code }) => code === 'unsupported_capability'), JSON.stringify(blocked.data));
  assert.equal(provider.stageApplications(), 0);
  assert.equal((await saveSettings(incompatible.data!.revision, settings)).response.status, 200);

  const stageKey = header();
  const updated = await client().POST(path, { headers, params: { path: stageScope, header: stageKey }, body: stageInput });
  assert.equal(updated.response.status, 201, JSON.stringify(updated.error));
  assert.deepEqual(updated.data?.blockers, []);
  assert.deepEqual(updated.data?.expected, stage.proposed);
  assert.deepEqual(updated.data?.proposed, newer);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...stageScope,
    requestKey: stageKey['Idempotency-Key'], input: stageInput } })).structuredContent, { ok: true, result: updated.data });
  const accepted = await apply(updated.data!, 'uncertain');
  assert.equal(provider.stageApplications(), 1);
  const retry = await client().POST('/operations/{operationId}/retries', {
    headers, params: { path: { operationId: accepted.id }, header: header() },
  });
  assert.equal(retry.response.status, 202, JSON.stringify(retry.error));
  assert.deepEqual((await wait(accepted.id, 'succeeded')).observed, newer);
  assert.equal(provider.stageApplications(), 1);

  const input = { action: 'promote_release' as const, stagingDeploymentId: updated.data!.id, expectedAppliedDigest: previous.proposed!.digest };
  const requestKey = randomUUID();
  const planned = await client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
    headers, params: { path: production, header: { 'Idempotency-Key': requestKey } }, body: input,
  });
  assert.equal(planned.response.status, 201, JSON.stringify(planned.error));
  assert.deepEqual(planned.data?.blockers, []);
  assert.deepEqual(planned.data?.proposed, newer);
  assert.deepEqual(planned.data?.expected, previous.proposed);
  const preview = await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...production, requestKey, input } });
  assert.deepEqual(preview.structuredContent, { ok: true, result: planned.data });
  const applied = await apply(planned.data!);
  assert.deepEqual(applied.observed, newer);
  assert.equal(provider.applications(), 1);
}
