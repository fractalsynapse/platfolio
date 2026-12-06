import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';

export async function verifySourceBuild({ client, auth, mcp, teamId, appId, commit, dispatches }: {
  client: () => ReturnType<typeof createProductClient>;
  auth: (subject: string, clientId?: string) => { Authorization: string };
  mcp: Client;
  teamId: string;
  appId: string;
  commit: string;
  dispatches: () => number;
}) {
  const header = { 'Idempotency-Key': randomUUID() };
  const app = { teamId, appId };
  assert.equal((await client().POST('/teams/{teamId}/apps/{appId}/environments', {
    headers: auth('draft-owner'), params: { path: app, header }, body: { name: 'staging' },
  })).response.status, 201);
  const path = { ...app, environment: 'staging' };
  const request = (sourceCommit = commit, actor = 'draft-owner', workflowRef = 'build.yaml') =>
    client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/builds', {
      headers: auth(actor), params: { path, header }, body: { sourceCommit, workflowRef },
    });
  assert.equal((await request('b'.repeat(40))).response.status, 422);
  assert.equal((await request(commit, 'outside-team')).response.status, 404);
  const queued = await Promise.all([request(), request()]);
  assert.equal(queued[0]?.response.status, 202, JSON.stringify(queued[0]?.error));
  assert.equal(queued[1]?.response.status, 202);
  const id = queued[0]!.data!.id;
  assert.equal(queued[1]?.data?.id, id);
  assert.equal((await request(commit, 'draft-owner', 'other.yaml')).response.status, 409);
  const operation = { operationId: id };
  const read = (subject = 'draft-owner') => client().GET('/operations/{operationId}', { headers: auth(subject), params: { path: operation } });
  async function reaches(state: components['schemas']['OperationState']) {
    const deadline = Date.now() + 9000;
    do {
      const result = await read();
      if (result.data?.state === state) return result.data;
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    assert.fail(JSON.stringify((await read()).data));
  }
  const retry = (key = randomUUID()) => client().POST('/operations/{operationId}/retries', {
    headers: auth('draft-owner'), params: { path: operation, header: { 'Idempotency-Key': key } },
  });
  assert.equal((await reaches('uncertain')).retryable, true);
  const reconciliationKey = randomUUID();
  assert.equal((await retry(reconciliationKey)).response.status, 202);
  await reaches('failed');
  assert.equal(dispatches(), 1);
  assert.equal((await retry(reconciliationKey)).data?.state, 'failed');
  assert.equal(dispatches(), 1);
  assert.equal((await retry()).response.status, 202);
  const verifiedRun = await reaches('verifying');
  assert.equal(dispatches(), 2);
  assert.equal(verifiedRun.before?.sourceCommit, commit);
  assert.equal(verifiedRun.observed, undefined);
  assert.equal((await read('outside-team')).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: operation })).structuredContent,
    { ok: true, result: verifiedRun });
  const dependency = { ...path, deploymentId: id };
  const evidence = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
    headers: auth('draft-owner'), params: { path: dependency },
  });
  assert.equal(evidence.data?.state, 'verifying');
  assert.equal(evidence.data?.applied, undefined);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_deployment', arguments: dependency })).structuredContent,
    { ok: true, result: evidence.data });
  return verifiedRun;
}
