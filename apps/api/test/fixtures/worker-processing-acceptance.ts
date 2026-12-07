import assert from 'node:assert/strict';
import type { Client } from '@modelcontextprotocol/client';
import type { createProductClient } from '@platfolio/ui/sdk';

type Scope = { teamId: string; appId: string; environment: string };
type Authorization = { Authorization: string };

export async function verifyWorkerProcessing({ client, mcp, owner, outside, scope, credential, wrongSpoke, missingService }: {
  client: ReturnType<typeof createProductClient>; mcp: Client; owner: Authorization; outside: Authorization; scope: Scope;
  credential: string; wrongSpoke: string; missingService: string;
}) {
  const path = '/teams/{teamId}/apps/{appId}/environments/{environment}' as const;
  const read = (headers: Authorization = owner) => client.GET(path, { headers, params: { path: scope } });
  const before = (await read()).data;
  assert.ok(before?.applied);
  assert.equal(before.workerProcessing, undefined);
  const grant = { Authorization: 'Bearer ' + credential };
  const observedAt = new Date().toISOString();
  const sample = { observedAt, ready: true, completedJobs: 3 };
  const write = (headers: Authorization, body = sample) => client.PUT('/worker/processing-report', { headers, body });
  assert.equal((await write(owner)).response.status, 401);
  assert.equal((await write({ Authorization: 'Bearer ' + wrongSpoke })).response.status, 401);
  assert.equal((await write({ Authorization: 'Bearer ' + missingService })).response.status, 404);
  assert.equal((await write(grant, { ...sample, observedAt: new Date(Date.now() + 30_000).toISOString() })).response.status, 422);
  assert.equal((await read(grant)).response.status, 401);
  const result = await write(grant);
  assert.equal(result.response.status, 200, JSON.stringify(result.error));
  assert.deepEqual(result.data, { accepted: true });
  assert.deepEqual((await write(grant)).data, result.data);
  assert.equal((await write(grant, { ...sample, completedJobs: 4 })).response.status, 409);
  const after = (await read()).data!;
  assert.deepEqual(after.workerProcessing, [{ service: 'queue', freshness: 'current', report: sample }]);
  assert.deepEqual(after.applied, before.applied);
  assert.equal((await read(outside)).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_environment', arguments: scope })).structuredContent,
    { ok: true, result: after });
  assert.equal(JSON.stringify(after).includes(credential), false);
  return after.workerProcessing;
}
