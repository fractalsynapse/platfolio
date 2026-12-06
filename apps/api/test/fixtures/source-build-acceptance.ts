import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import { type createIdentityFixture, signToken } from '@platfolio/contracts';
import { registryTeamNamespace } from '../../../../packages/contracts/src/spoke-registry-key.ts';

export async function proveRegistryReport({ client, teamId, buildId, repo, commit, expectedApi, slug, identity }: {
  client: () => ReturnType<typeof createProductClient>; teamId: string; buildId: string; repo: string;
  commit: string; expectedApi: string; slug: string; identity: ReturnType<typeof createIdentityFixture>;
}) {
  const path = '/worker/release-artifacts' as const;
  const audience = expectedApi + '/api/v2' + path + '#' + buildId + '-2';
  const ref = 'refs/heads/main';
  const token = (extra: Record<string, string> = {}, target = audience) => signToken(identity, {
    issuer: 'https://token.actions.githubusercontent.com', audience: target,
    extra: { iat: Math.floor(Date.now() / 1000), repository: repo, repository_id: '123', sha: commit,
      workflow_sha: commit, ref, workflow_ref: repo + '/.github/workflows/build.yaml@' + ref,
      event_name: 'workflow_dispatch', run_id: '2', run_attempt: '1', ...extra },
  });
  const key = randomUUID();
  const data = { connectionId: 'included', observedAt: new Date().toISOString(), artifacts: [{
    service: 'web', digest: 'sha256:' + 'a'.repeat(64), repository: registryTeamNamespace(teamId) + '/projects/' + slug + '/web',
  }] };
  const record = (bearer: string, body = data) => client().POST(path, {
    params: { header: { 'Idempotency-Key': key } }, headers: { authorization: 'Bearer ' + bearer }, body,
  });
  assert.equal((await record('bad')).response.status, 401);
  assert.equal((await record(token({}, audience.replace(expectedApi, 'https://other-spoke.fixture.test')))).response.status, 401);
  assert.equal((await record(token({ repository_id: '666' }))).response.status, 404);
  assert.equal((await record(token({ run_attempt: '2' }))).response.status, 404);
  const changed = { ...data.artifacts[0]!, digest: 'sha256:' + 'b'.repeat(64) };
  assert.equal((await record(token(), { ...data, artifacts: [{ ...changed, repository: 'other-team/project/web' }] })).response.status, 422);
  const accepted = await record(token());
  assert.deepEqual(accepted.data, { accepted: true }, JSON.stringify(accepted.error));
  assert.deepEqual((await record(token())).data, accepted.data);
  assert.equal((await record(token(), { ...data, artifacts: [changed] })).response.status, 409);
  return async () => assert.deepEqual((await record(token())).data, accepted.data);
}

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
