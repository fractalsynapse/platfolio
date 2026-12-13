import assert from 'node:assert/strict';
import { recordAppPoint, verifyAppRestore } from './app-restore-acceptance.ts';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import { type coldDeploymentFixture, verifyColdRedeploy } from './cold-deployment-acceptance.ts';
import type { stagedReleaseWorker } from './staged-release-worker.ts';
import { verifyStagingSchemaUpgrade } from './staging-schema-acceptance.ts';
import { verifyStageRelease } from './stage-release-acceptance.ts';
import { verifyRollback } from './rollback-acceptance.ts';
import { verifyRegistryHandover } from './registry-handover-acceptance.ts';
import { verifyPromotion } from './promote-release-acceptance.ts';

export async function verifyFirstDeployment({ plan, pin, receiptId, client, auth, mcp, setWorkspace, deploymentAttempts, cold, delivery, withWorkerHeld }: {
  plan: components['schemas']['Plan'];
  pin: components['schemas']['Pin'];
  receiptId: string;
  client: () => ReturnType<typeof createProductClient>;
  auth: (subject: string, clientId?: string) => { Authorization: string };
  mcp: Client;
  setWorkspace: (workspace: string) => void;
  deploymentAttempts: () => number;
  cold: ReturnType<typeof coldDeploymentFixture>;
  delivery: ReturnType<typeof stagedReleaseWorker>;
  withWorkerHeld(appId: string, run: () => Promise<void>): Promise<boolean | undefined>;
}) {
  const { teamId, appId, environment } = plan.scope;
  assert.ok(teamId && appId && environment);
  const target = { teamId, appId, environment };
  type HistoryState = components['schemas']['DeploymentHistoryState'];
  const history = (actor: string, current = environment, state?: HistoryState, limit = 30) =>
    client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments', {
      headers: auth(actor), params: { path: { ...target, environment: current },
        query: { limit, ...(state ? { state } : {}) } },
    });
  const pending = await history('draft-owner', environment, 'needs_attention');
  assert.equal(pending.response.status, 200, JSON.stringify(pending.error));
  const review = pending.data?.items.find(({ id }) => id === plan.id);
  assert.equal(review?.state, 'waiting');
  assert.equal(review.review?.status, 'awaiting_approval');
  assert.equal(review.summary?.change, 'deploy');
  assert.equal(review.operationId, undefined);
  assert.deepEqual(review.desired, pin);
  assert.ok(!(await history('deployment-reviewer', environment, 'needs_attention')).data?.items.some(({ id }) => id === plan.id));
  assert.equal((await history('outside-team', environment, 'needs_attention')).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_deployments', arguments: { ...target, state: 'needs_attention', limit: 30 } })).structuredContent,
    { ok: true, result: pending.data });
  const approval = await client().POST('/plans/{planId}/approvals', {
    headers: auth('draft-owner'), params: { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } }, body: { digest: plan.digest },
  });
  assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
  const replayedApproval = await client().POST('/plans/{planId}/approvals', {
    headers: auth('draft-owner'), params: { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } }, body: { digest: plan.digest },
  });
  assert.equal(replayedApproval.data?.id, approval.data?.id);
  const apply = (actor = 'draft-owner', app = 'platfolio-web') => client().POST('/plans/{planId}/applications', {
    headers: auth(actor, app), params: { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } },
    body: { digest: plan.digest, approvalId: approval.data!.id },
  });
  assert.equal((await apply('outside-team')).response.status, 404);
  assert.equal((await apply('draft-owner', 'automation-client')).response.status, 403);
  setWorkspace('different-workspace');
  assert.equal((await apply()).response.status, 412);
  assert.equal(deploymentAttempts(), 0);
  setWorkspace('fixture-hosting-target');
  const applies = await Promise.all([apply(), apply()]);
  assert.ok(applies.every(({ response, data }) => response.status === 202 && data?.id === plan.id));
  const opParams = { path: { operationId: plan.id } };
  const read = (actor = 'draft-owner') => client().GET('/operations/{operationId}', { headers: auth(actor), params: opParams });
  async function waitForDeployment(state: components['schemas']['OperationState']) {
    const deadline = Date.now() + 5000;
    do {
      const result = await read();
      if (result.data?.state === state) return result.data;
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    assert.fail(JSON.stringify((await read()).data));
  }
  const failed = await waitForDeployment('failed');
  assert.equal(failed.retryable, true);
  assert.equal(failed.observed, undefined);
  assert.ok(failed.blockers[0]?.message);
  assert.equal(deploymentAttempts(), 1);
  assert.equal((await read('outside-team')).response.status, 404);
  assert.equal((await read('deployment-reviewer')).response.status, 404);
  const deploymentPath = { teamId: plan.scope.teamId!, appId: plan.scope.appId!, environment: plan.scope.environment!,
    deploymentId: failed.id };
  const readDeployment = (actor: string, environment = deploymentPath.environment) =>
    client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
      headers: auth(actor), params: { path: { ...deploymentPath, environment } },
    });
  assert.equal((await readDeployment('draft-owner')).data?.operationId, failed.id);
  const sharedEvidence = await readDeployment('deployment-reviewer');
  assert.equal(sharedEvidence.data?.state, 'failed');
  assert.equal(sharedEvidence.data?.operationId, undefined);
  assert.ok(!sharedEvidence.data?.evidence.some(({ link }) => link?.rel === 'receipt'));
  assert.deepEqual(Object.keys(sharedEvidence.data ?? {}).sort(), ['desired', 'evidence', 'id', 'scope', 'state', 'summary']);
  const visibleRows = await client().GET('/teams/{teamId}/deployments', { headers: auth('deployment-reviewer'),
    params: { path: { teamId: deploymentPath.teamId }, query: { appId: deploymentPath.appId, environment: deploymentPath.environment } } });
  assert.equal(visibleRows.response.status, 200);
  assert.deepEqual(visibleRows.data?.items, [sharedEvidence.data]);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: opParams.path })).structuredContent,
    { ok: true, result: failed });
  assert.equal((await client().POST('/operations/{operationId}/retries', {
    headers: auth('draft-owner'), params: { ...opParams, header: { 'Idempotency-Key': randomUUID() } },
  })).response.status, 202);
  const completed = await waitForDeployment('succeeded');
  assert.deepEqual(completed.observed, pin);
  assert.equal(deploymentAttempts(), 2);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: opParams.path })).structuredContent,
    { ok: true, result: completed });
  const verified = await readDeployment('draft-owner');
  assert.deepEqual(verified.data?.desired, pin);
  assert.deepEqual(verified.data?.applied, pin);
  const placement = (evidence: components['schemas']['Observation'][] | undefined) =>
    evidence?.find(({ link }) => link?.rel === 'railway-project');
  assert.equal(placement(verified.data?.evidence)?.reference, 'Fixture Workspace / Observed Starter Project');
  assert.equal(placement(verified.data?.evidence)?.link?.href, 'https://railway.com/project/fixture-project');
  assert.equal(placement((await readDeployment('deployment-reviewer')).data?.evidence)?.reference, placement(verified.data?.evidence)?.reference);
  async function expectReceipt(deployment: components['schemas']['Plan'], expectedReceipt: string, actor = 'draft-owner') {
    const path = { ...deploymentPath, environment: deployment.scope.environment!, deploymentId: deployment.id };
    const result = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
      headers: auth(actor), params: { path },
    });
    assert.equal(result.response.status, 200);
    const links = result.data?.evidence.filter(({ link }) => link?.rel === 'receipt') ?? [];
    assert.equal(links.length, 1, 'one exact deployed acquisition is linked');
    assert.equal(new URL(links[0]!.link!.href).pathname, '/dashboard/teams/draft-workspace/marketplace/acquisitions/' + expectedReceipt);
    assert.equal(result.data?.applied?.digest, deployment.proposed?.digest);
    assert.equal((await client().GET('/teams/{teamId}/receipts/{receiptId}', {
      headers: auth(actor), params: { path: { teamId: path.teamId, receiptId: expectedReceipt } },
    })).data?.pin.digest, deployment.proposed?.digest);
  }
  await expectReceipt(plan, receiptId, 'deployment-reviewer');
  assert.equal((await readDeployment('outside-team')).response.status, 404);
  assert.equal((await readDeployment('draft-owner', 'staging')).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_deployment', arguments: deploymentPath })).structuredContent,
    { ok: true, result: verified.data });
  const query = { q: 'oci starter web', scope: 'team', teamId } as const;
  const search = (actor: string) => client().GET('/search', { params: { query }, headers: auth(actor) });
  const found = await search('draft-owner');
  assert.equal(found.response.status, 200);
  assert.deepEqual(found.data?.items.map(({ kind, id }) => [kind, id]), [['app', appId], ['deployment', completed.id]]);
  assert.equal(new URL(found.data!.items[1]!.link.href).pathname,
    '/dashboard/teams/draft-workspace/apps/oci-starter-web/environments/production/deployments/' + completed.id);
  assert.equal((await search('outside-team')).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_search', arguments: query })).structuredContent,
    { ok: true, result: found.data });
  const environmentView = (actor: string) => client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}', {
    headers: auth(actor), params: { path: target },
  });
  const overview = await environmentView('draft-owner');
  assert.equal(overview.response.status, 200);
  assert.deepEqual(overview.data?.applied, pin);
  assert.equal(overview.data?.state, 'unknown');
  assert.equal(overview.data?.webUrl, 'https://starter-web-production.up.railway.app');
  assert.equal((await environmentView('deployment-reviewer')).data?.webUrl, overview.data?.webUrl);
  assert.deepEqual(overview.data?.evidence.map(({ source, freshness, reference }) => ({ source, freshness, reference })),
    [{ source: 'provider', freshness: 'stale', reference: completed.id },
      { source: 'provider', freshness: 'current', reference: 'Managed database · PostgreSQL · app-db' }]);
  assert.equal((await environmentView('outside-team')).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_environment', arguments: target })).structuredContent,
    { ok: true, result: overview.data });
  const listed = await history('draft-owner', environment, 'succeeded');
  assert.equal(listed.response.status, 200);
  assert.deepEqual(listed.data?.items, [verified.data]);
  assert.equal((await history('outside-team')).response.status, 404);
  assert.equal((await history('draft-owner', 'missing-environment')).response.status, 404);
  assert.ok(!(await history('draft-owner', environment, 'needs_attention')).data?.items.some(({ id }) => id === plan.id));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_deployments', arguments: { ...target, state: 'succeeded', limit: 30 } })).structuredContent,
    { ok: true, result: listed.data });
  const activity = (actor: string, query: { limit?: number; cursor?: string; type?: string } = {}) =>
    client().GET('/teams/{teamId}/activity', { headers: auth(actor), params: { path: { teamId }, query } });
  const events = await activity('draft-owner');
  assert.equal(events.response.status, 200, JSON.stringify(events.error));
  assert.deepEqual(events.data?.items.map(({ type }) => type),
    ['deployment_verified', 'deployment_blocked', 'deployment_requested', 'plan_approved']);
  assert.deepEqual(events.data?.items.map(({ target }) => [target.appId, target.environment]), Array(4).fill([appId, environment]));
  assert.equal((await activity('outside-team')).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_activity', arguments: { teamId } })).structuredContent,
    { ok: true, result: events.data });
  const firstEvent = await activity('draft-owner', { type: 'deployment', limit: 1 });
  assert.ok(firstEvent.data?.nextCursor);
  const secondEvent = await activity('draft-owner', { type: 'deployment', limit: 1, cursor: firstEvent.data.nextCursor });
  assert.equal(secondEvent.data?.items[0]?.type, 'deployment_blocked');
  assert.equal((await activity('draft-owner', { type: 'approval', cursor: firstEvent.data.nextCursor })).response.status, 400);
  await verifyColdRedeploy({ applied: completed, client, headers: auth('draft-owner'), mcp, provider: cold });
  const productionPoint = await recordAppPoint(client, auth('draft-owner'), plan);
  await verifyRegistryHandover(client, auth, mcp, target, pin, productionPoint);
  const current = await verifyInitialStaging({ plan, pin, client, auth, mcp });
  const point = await recordAppPoint(client, auth('draft-owner'), current);
  const staged = await verifyStageRelease({ current, production: plan, client, auth, mcp, delivery });
  const promotion = (production: typeof plan) => verifyPromotion({ current: staged, production, client, auth, mcp, delivery,
    withWorkerHeld: (run) => withWorkerHeld(plan.scope.appId!, run) });
  const promoted = await promotion(plan);
  const newPlacement = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
    headers: auth('draft-owner'), params: { path: { ...deploymentPath, deploymentId: promoted.id } },
  });
  assert.equal(placement(newPlacement.data?.evidence)?.reference, 'Renamed Fixture Workspace / Observed Starter Project');
  assert.deepEqual(placement((await readDeployment('draft-owner')).data?.evidence), placement(verified.data?.evidence));
  await expectReceipt(promoted, delivery.candidate.receipt.id);
  await expectReceipt(staged, delivery.candidate.receipt.id);
  await expectReceipt(plan, receiptId);
  const productionRestore = await verifyAppRestore({ client, auth, mcp, delivery, original: plan, current: promoted, point: productionPoint });
  await expectReceipt(productionRestore, receiptId);
  assert.deepEqual((await environmentView('draft-owner')).data?.applied, plan.proposed);
  const stage = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}', {
    headers: auth('draft-owner'), params: { path: { ...target, environment: 'staging' } },
  });
  assert.deepEqual(stage.data?.applied, staged.proposed);
  await promotion(productionRestore);
  await verifyRollback({ current: staged, production: plan, client, auth, mcp, delivery });
  const restored = await verifyAppRestore({ client, auth, mcp, delivery, original: current, current: staged, point });
  await verifyStagingSchemaUpgrade({ current: restored, point, foreignPoint: productionPoint, client, auth, mcp, delivery });
  const first = await history('draft-owner', environment, undefined, 1);
  const cursor = first.data?.nextCursor;
  assert.ok(cursor);
  const after = (value: string, current = environment, state?: HistoryState) => client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments', {
    headers: auth('draft-owner'), params: { path: { ...target, environment: current }, query: { limit: 1, cursor: value, ...(state ? { state } : {}) } },
  });
  const second = await after(cursor);
  assert.equal(second.response.status, 200);
  assert.equal(second.data?.items.length, 1);
  assert.notEqual(first.data?.items[0]?.id, second.data?.items[0]?.id);
  assert.equal((await after(cursor, 'staging')).response.status, 400);
  assert.equal((await after(cursor, environment, 'needs_attention')).response.status, 400);
  const teamHistory = await client().GET('/teams/{teamId}/deployments', {
    headers: auth('draft-owner'), params: { path: { teamId }, query: { appId, environment: 'staging' } },
  });
  assert.equal(teamHistory.response.status, 200);
  assert.ok(teamHistory.data?.items.some(({ id }) => id === current.id));
  assert.ok(teamHistory.data?.items.every(({ scope }) => scope.appId === appId && scope.environment === 'staging'));
  const noMatches = await client().GET('/teams/{teamId}/deployments', {
    headers: auth('draft-owner'), params: { path: { teamId }, query: { appId, environment: 'missing-environment' } },
  });
  assert.equal(noMatches.response.status, 200);
  assert.deepEqual(noMatches.data?.items, []);
  return completed;
}

/** Staging uses an independent environment for the original acquired pin. */
async function verifyInitialStaging({ plan, pin, client, auth, mcp }: Pick<Parameters<typeof verifyFirstDeployment>[0], 'plan' | 'pin' | 'client' | 'auth' | 'mcp'>) {
  const headers = auth('draft-owner');
  const app = { teamId: plan.scope.teamId!, appId: plan.scope.appId! };
  const scope = { ...app, environment: 'staging' };
  const newKey = () => ({ 'Idempotency-Key': randomUUID() });
  const settings = await client().POST('/teams/{teamId}/apps/{appId}/environments', {
    headers, params: { path: app, header: newKey() }, body: { name: scope.environment },
  });
  assert.equal(settings.response.status, 201, JSON.stringify(settings.error));
  const input = { action: 'deploy' as const, hostingConnectionId: 'railway' };
  const header = newKey();
  const staging = await client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
    headers, params: { path: scope, header }, body: input,
  });
  assert.equal(staging.response.status, 201, JSON.stringify(staging.error));
  assert.deepEqual(staging.data?.blockers, []);
  assert.deepEqual(staging.data?.proposed, pin);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: {
    ...scope, requestKey: header['Idempotency-Key'], input,
  } })).structuredContent, { ok: true, result: staging.data });
  const path = { planId: staging.data!.id };
  const digest = staging.data!.digest;
  const accepted = await client().POST('/plans/{planId}/approvals', {
    headers, params: { path, header: newKey() }, body: { digest },
  });
  assert.equal(accepted.response.status, 200, JSON.stringify(accepted.error));
  const apply = await client().POST('/plans/{planId}/applications', {
    headers, params: { path, header: newKey() }, body: { digest, approvalId: accepted.data!.id },
  });
  assert.equal(apply.response.status, 202, JSON.stringify(apply.error));
  const deadline = Date.now() + 5_000;
  do {
    const result = (await mcp.callTool({ name: 'platfolio_get_deployment', arguments: { ...scope, deploymentId: path.planId } }))
      .structuredContent as { result?: components['schemas']['Deployment'] } | undefined;
    if (result?.result?.state === 'succeeded') {
      assert.deepEqual(result.result.applied, pin);
      const production = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
        headers, params: { path: { ...app, environment: 'production', deploymentId: plan.id } },
      });
      assert.deepEqual(production.data?.applied, pin);
      return staging.data!;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  assert.fail('The approved staging deployment never reached the verified pin.');
}
