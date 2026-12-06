import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import { type coldDeploymentFixture, verifyColdRedeploy } from './cold-deployment-acceptance.ts';

export async function verifyFirstDeployment({ plan, pin, client, auth, mcp, setWorkspace, deploymentAttempts, cold }: {
  plan: components['schemas']['Plan'];
  pin: components['schemas']['Pin'];
  client: () => ReturnType<typeof createProductClient>;
  auth: (subject: string, clientId?: string) => { Authorization: string };
  mcp: Client;
  setWorkspace: (workspace: string) => void;
  deploymentAttempts: () => number;
  cold: ReturnType<typeof coldDeploymentFixture>;
}) {
  const approval = await client().POST('/plans/{planId}/approvals', {
    headers: auth('draft-owner'), params: { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } }, body: { digest: plan.digest },
  });
  assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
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
  assert.equal(deploymentAttempts(), 1);
  assert.equal((await read('outside-team')).response.status, 404);
  assert.equal((await client().POST('/operations/{operationId}/retries', {
    headers: auth('draft-owner'), params: { ...opParams, header: { 'Idempotency-Key': randomUUID() } },
  })).response.status, 202);
  const completed = await waitForDeployment('succeeded');
  assert.deepEqual(completed.observed, pin);
  assert.equal(deploymentAttempts(), 2);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: opParams.path })).structuredContent,
    { ok: true, result: completed });
  const deploymentPath = { teamId: plan.scope.teamId!, appId: plan.scope.appId!, environment: plan.scope.environment!,
    deploymentId: completed.id };
  const readDeployment = (actor: string, environment = deploymentPath.environment) =>
    client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
      headers: auth(actor), params: { path: { ...deploymentPath, environment } },
    });
  const verified = await readDeployment('draft-owner');
  assert.deepEqual(verified.data?.desired, pin);
  assert.deepEqual(verified.data?.applied, pin);
  assert.equal((await readDeployment('outside-team')).response.status, 404);
  assert.equal((await readDeployment('draft-owner', 'staging')).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_deployment', arguments: deploymentPath })).structuredContent,
    { ok: true, result: verified.data });
  await verifyColdRedeploy({ applied: completed, client, headers: auth('draft-owner'), mcp, provider: cold });
  return completed;
}
