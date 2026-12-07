import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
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
  assert.deepEqual(before.workerProcessing, []);
  const check = (key = randomUUID(), headers = owner) => client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/checks', {
    headers, params: { path: scope, header: { 'Idempotency-Key': key } }, body: { kind: 'worker_processing' },
  });
  assert.equal((await check(randomUUID(), outside)).response.status, 404);
  const waitingKey = randomUUID();
  const waiting = await check(waitingKey);
  assert.equal(waiting.response.status, 202);
  assert.equal(waiting.data?.state, 'uncertain');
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
  assert.deepEqual((await check(waitingKey)).data, waiting.data);
  const checked = await check();
  assert.equal(checked.response.status, 202);
  assert.equal(checked.data?.action, 'check_worker_processing');
  assert.equal(checked.data?.state, 'succeeded');
  assert.deepEqual(checked.data?.before, before.applied);
  assert.equal(checked.data?.evidence[0]?.observedAt, sample.observedAt);
  const operation = await mcp.callTool({ name: 'platfolio_get_operation', arguments: { operationId: checked.data!.id } });
  assert.deepEqual(operation.structuredContent, { ok: true, result: checked.data });
  assert.ok((await read()).data?.evidence.every(({ reference }) => reference !== 'Private worker processing report'));
  return after.workerProcessing;
}

export async function redeployReportingWorker(client: ReturnType<typeof createProductClient>, scope: Scope,
  headers: Authorization, pin: components['schemas']['Pin']) {
  const header = () => ({ 'Idempotency-Key': randomUUID() });
  const review = await client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
    headers, params: { path: scope, header: header() },
    body: { action: 'redeploy', service: 'queue', expectedAppliedDigest: pin.digest },
  });
  assert.equal(review.response.status, 201, JSON.stringify(review.error));
  assert.deepEqual(review.data?.blockers, []);
  const { id, digest } = review.data!;
  const path = { planId: id };
  const approval = await client.POST('/plans/{planId}/approvals', {
    headers, params: { path, header: header() }, body: { digest },
  });
  assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
  const apply = await client.POST('/plans/{planId}/applications', {
    headers, params: { path, header: header() }, body: { digest, approvalId: approval.data!.id },
  });
  assert.equal(apply.response.status, 202, JSON.stringify(apply.error));
  const deadline = Date.now() + 9000;
  do {
    const result = await client.GET('/operations/{operationId}', { headers, params: { path: { operationId: id } } });
    if (result.data?.state === 'succeeded') {
      assert.deepEqual(result.data.observed, pin);
      return id;
    }
    if (result.data?.state === 'failed' || result.data?.state === 'uncertain') assert.fail(JSON.stringify(result.data.blockers));
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  assert.fail('Expected the reviewed worker redeploy to finish');
}
