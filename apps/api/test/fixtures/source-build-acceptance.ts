import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import { type createIdentityFixture, signToken } from '@platfolio/contracts';
import { registryTeamNamespace, type SpokeBuildImages } from '../../../../packages/contracts/src/spoke-registry-key.ts';

export function fixtureBuildRegistry() {
  let checks = 0;
  return ({ artifacts }: SpokeBuildImages) => Response.json({ verifiedAt: new Date().toISOString(), artifacts: artifacts.map((artifact) => ({
    ...artifact, repository: 'registry.fixture.test/' + artifact.repository, mediaType: 'application/vnd.oci.image.manifest.v1+json',
    digest: ++checks === 1 ? 'sha256:' + 'f'.repeat(64) : artifact.digest,
  })) });
}

export async function proveRegistryReport({ client, mcp, teamId, appId, buildId, repo, commit, expectedApi, slug, identity, operator, finishRun }: {
  client: () => ReturnType<typeof createProductClient>; mcp: Client; teamId: string; appId: string; buildId: string; repo: string;
  commit: string; expectedApi: string; slug: string; identity: ReturnType<typeof createIdentityFixture>;
  operator: () => { Authorization: string };
  finishRun: () => void;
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
    service: 'web', digest: 'sha256:' + 'a1'.repeat(32), repository: registryTeamNamespace(teamId) + '/projects/' + slug + '/web',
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
  const operationPath = { operationId: buildId };
  const read = () => client().GET('/operations/{operationId}', { headers: operator(), params: { path: operationPath } });
  const pending = (await read()).data!;
  assert.equal(pending.state, 'applying');
  assert.equal(pending.observed, undefined);
  assert.deepEqual(pending.evidence.map(({ source, result }) => [source, result]), [['ci', 'pending'], ['registry', 'pending']]);
  const agentRead = await mcp.callTool({ name: 'platfolio_get_operation', arguments: operationPath });
  const content = agentRead.structuredContent as { ok?: boolean; result?: components['schemas']['Operation'] } | undefined;
  assert.equal(content?.ok, true);
  const reported = content?.result;
  assert.ok(reported);
  assert.equal(reported.id, pending.id);
  assert.equal(reported.state, pending.state);
  assert.equal(reported.observed, undefined);
  assert.deepEqual(reported.evidence.map(({ source, result }) => [source, result]), [['ci', 'pending'], ['registry', 'pending']]);
  finishRun();
  async function reaches(state: components['schemas']['OperationState']) {
    const deadline = Date.now() + 16000;
    do {
      const result = await read();
      if (result.data?.state === state) return result.data;
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < deadline);
    assert.fail('Expected registry verification to reach ' + state);
  }
  assert.equal((await reaches('failed')).observed, undefined);
  assert.deepEqual((await record(token())).data, accepted.data);
  assert.equal((await record(token(), { ...data, artifacts: [changed] })).response.status, 409);
  const retried = await client().POST('/operations/{operationId}/retries', {
    headers: operator(), params: { path: operationPath, header: { 'Idempotency-Key': randomUUID() } },
  });
  assert.equal(retried.data?.state, 'verifying', JSON.stringify(retried.error));
  const verified = await reaches('succeeded');
  assert.equal(verified.observed?.images?.[0]?.digest, data.artifacts[0]?.digest);
  assert.equal(verified.observed?.sourceCommit, commit);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: operationPath })).structuredContent, { ok: true, result: verified });
  const address = { teamId, appId, environment: 'staging', deploymentId: buildId };
  const deployment = (await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}',
    { headers: operator(), params: { path: address } })).data;
  assert.deepEqual(deployment?.desired, verified.observed);
  assert.equal(deployment?.applied, undefined);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_deployment', arguments: address })).structuredContent, { ok: true, result: deployment });
  const stage = await proveBuildReview(client, mcp, operator(), { teamId, appId, environment: address.environment }, verified.observed!);
  return { stage, replay: async () => assert.deepEqual((await record(token())).data, accepted.data) };
}

export async function proveBuildReview(client: () => ReturnType<typeof createProductClient>, mcp: Client, headers: { Authorization: string },
  path: { teamId: string; appId: string; environment: string }, expected: components['schemas']['Pin']) {
  const settings = '/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings' as const;
  const before = await client().GET(settings, { headers, params: { path } });
  assert.ok(before.data);
  const saved = await client().PUT(settings, { headers, params: { path,
    header: { 'If-Match': before.data.revision, 'Idempotency-Key': randomUUID() } }, body: {
    definitionDigest: before.data.mappings.definitionDigest, connectionId: 'railway', services: [
      { service: 'web', runtime: 'container', exposure: 'https', containerPort: 8080, volumes: [],
        inputs: [{ input: 'DATABASE_URL', source: 'resource', service: 'db', output: 'connection_url' }] },
      { service: 'db', runtime: 'managed_postgres', exposure: 'private', inputs: [], volumes: [{ volume: 'data', storage: 'new' }] },
    ],
  } });
  assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
  const requestKey = randomUUID();
  const input = { action: 'deploy' } as const;
  const reviewed = await client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
    headers, params: { path, header: { 'Idempotency-Key': requestKey } }, body: input,
  });
  assert.deepEqual(reviewed.data?.blockers, [], JSON.stringify(reviewed.error ?? reviewed.data));
  assert.deepEqual(reviewed.data?.proposed, expected);
  assert.equal(reviewed.data?.services?.find(({ service }) => service === 'web')?.imageDigest, expected.images?.[0]?.digest);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...path, requestKey, input } })).structuredContent,
    { ok: true, result: reviewed.data });
  return reviewed.data!;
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
  assert.equal((await request('not-a-commit')).response.status, 422);
  assert.equal((await request(commit, 'outside-team')).response.status, 404);
  const queued = await Promise.all([request(), request()]);
  assert.equal(queued[0]?.response.status, 202, JSON.stringify(queued[0]?.error));
  assert.equal(queued[1]?.response.status, 202);
  const id = queued[0]!.data!.id;
  assert.equal(queued[1]?.data?.id, id);
  assert.equal((await request(commit, 'draft-owner', 'other.yaml')).response.status, 409);
  const operation = { operationId: id };
  const read = (subject = 'draft-owner') => client().GET('/operations/{operationId}', { headers: auth(subject), params: { path: operation } });
  async function reaches(state: components['schemas']['OperationState'], linked = false) {
    const deadline = Date.now() + 9000;
    do {
      const result = await read();
      if (result.data?.state === state && (!linked || result.data.evidence.some(({ link }) => link?.rel === 'github-run'))) return result.data;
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
  const running = await reaches('applying', true);
  assert.equal(dispatches(), 2);
  assert.equal(running.before?.sourceCommit, commit);
  assert.equal(running.observed, undefined);
  assert.equal((await read('outside-team')).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: operation })).structuredContent,
    { ok: true, result: running });
  const dependency = { ...path, deploymentId: id };
  const evidence = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
    headers: auth('draft-owner'), params: { path: dependency },
  });
  assert.equal(evidence.data?.state, 'applying');
  assert.equal(evidence.data?.applied, undefined);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_deployment', arguments: dependency })).structuredContent,
    { ok: true, result: evidence.data });
  return running;
}
