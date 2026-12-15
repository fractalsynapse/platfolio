import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { PrivateRegistryReleaseStatus } from '../../../../packages/contracts/src/customer-hosting-commands.ts';
import type { SpokeAcquiredRelease } from '../../../../packages/contracts/src/spoke-acquisition.ts';

export function retentionWorker(acquired: SpokeAcquiredRelease) {
  const image = acquired.acquisition.release.images[0]!;
  const retained = { state: 'ready' as const, registry: 'https://registry.fixture.test',
    images: [{ published: image, retained: image.replace('ghcr.io', 'registry.fixture.test') }] };
  let status: PrivateRegistryReleaseStatus = { state: 'available' };
  let started = 0;
  let unavailable = false;
  return {
    respond(mode: 'status' | 'sync') {
      if (mode === 'sync') {
        if (unavailable) {
          unavailable = false;
          return new Response(null, { status: 503 });
        }
        started++;
        status = { state: 'syncing' };
      }
      return Response.json(status);
    },
    offer() { status = { state: 'available' }; },
    complete() { status = { ...retained, verifiedAt: new Date().toISOString() }; },
    fail() { status = { state: 'failed' }; },
    restoreEarlierProof() { status = { ...retained, verifiedAt: '2024-01-01T00:00:00.000Z' }; },
    loseNextSync() { unavailable = true; },
    starts: () => started,
  };
}

export async function verifyRetention(options: {
  client: () => ReturnType<typeof createProductClient>; mcp: Client; teamId: string;
  auth: (subject: string) => { Authorization: string }; acquired: SpokeAcquiredRelease;
  worker: ReturnType<typeof retentionWorker>;
}) {
  const { client, mcp, teamId, auth, acquired, worker } = options;
  const path = { teamId, receiptId: acquired.receipt.id };
  const owner = auth('draft-owner');
  const outsider = auth('outside-team');
  const request = { registryMode: 'active_registry' } as const;
  const read = (headers = owner) => client().GET('/teams/{teamId}/receipts/{receiptId}/retention', { headers, params: { path } });
  const retain = (key: string, headers = owner) => client().POST('/teams/{teamId}/receipts/{receiptId}/retention', {
    headers, params: { path, header: { 'Idempotency-Key': key } }, body: request,
  });
  const retainViaMcp = async (requestKey: string) => (await mcp.callTool({ name: 'platfolio_retain_acquired_release',
    arguments: { ...path, requestKey, input: request } })).structuredContent;
  const readOperation = (operationId: string) => client().GET('/operations/{operationId}', {
    headers: owner, params: { path: { operationId } },
  });

  const receipt = await client().GET('/teams/{teamId}/receipts/{receiptId}', { headers: owner, params: { path } });
  assert.equal(receipt.response.status, 200);
  assert.deepEqual(receipt.data?.pin.images, acquired.receipt.pin.images?.map((pin) => ({
    ...pin, repository: 'ghcr.io/platfolio-fixtures/starter-web',
  })));
  assert.equal((await client().GET('/teams/{teamId}/receipts/{receiptId}', { headers: outsider, params: { path } })).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_receipt', arguments: path })).structuredContent,
    { ok: true, result: receipt.data });

  assert.equal((await read()).data?.status, 'upstream_only');
  assert.equal((await read(outsider)).response.status, 404);
  const key = randomUUID();
  assert.equal((await retain(key, outsider)).response.status, 404);
  const pending = await retain(key);
  assert.equal(pending.data?.state, 'applying', JSON.stringify(pending.error));
  assert.deepEqual(await retainViaMcp(key), { ok: true, result: pending.data });
  assert.equal(worker.starts(), 1);
  worker.complete();
  const copy = (await read()).data;
  assert.equal(copy?.status, 'verified_offline');
  assert.deepEqual(copy?.pin, { ...acquired.receipt.pin,
    images: acquired.receipt.pin.images?.map((pin) => ({ ...pin, repository: 'registry.fixture.test/platfolio-fixtures/starter-web' })) });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_retained_release', arguments: path })).structuredContent,
    { ok: true, result: copy });

  const retryKey = randomUUID();
  worker.restoreEarlierProof();
  worker.loseNextSync();
  assert.equal((await retain(retryKey)).response.status, 503);
  const resumed = await retain(retryKey);
  assert.equal(resumed.data?.state, 'applying');
  assert.equal(worker.starts(), 2);
  assert.deepEqual(await retainViaMcp(retryKey), { ok: true, result: resumed.data });

  // A restarted worker can recover the old receipt evidence before the new check finishes.
  worker.restoreEarlierProof();
  const interrupted = (await readOperation(resumed.data!.id)).data;
  assert.equal(interrupted?.state, 'waiting');
  assert.equal(interrupted?.observed, undefined);
  assert.equal(interrupted?.evidence[0]?.result, 'pending');
  assert.equal(worker.starts(), 2);
  assert.deepEqual(await retainViaMcp(retryKey), { ok: true, result: resumed.data });
  assert.equal(worker.starts(), 3);
  const operationId = resumed.data!.id;
  const resume = (requestKey: string, headers = owner) => client().POST('/operations/{operationId}/retries', {
    headers, params: { path: { operationId }, header: { 'Idempotency-Key': requestKey } },
  });
  worker.fail();
  const failed = (await readOperation(operationId)).data;
  assert.equal(failed?.state, 'failed');
  assert.equal(failed?.retryable, true);
  const resumeKey = randomUUID();
  assert.equal((await resume(resumeKey, outsider)).response.status, 404);
  const restarted = await resume(resumeKey);
  assert.equal(restarted.data?.state, 'applying');
  assert.equal(restarted.data?.id, operationId);
  worker.fail();
  assert.deepEqual((await resume(resumeKey)).data, failed);
  assert.equal(worker.starts(), 4);
  const mcpRetryKey = randomUUID();
  const toolResult = await mcp.callTool({ name: 'platfolio_retry_operation',
    arguments: { operationId, requestKey: mcpRetryKey } });
  assert.deepEqual(toolResult.structuredContent, { ok: true, result: resumed.data });
  assert.equal(worker.starts(), 5);
  worker.fail();

  return async () => {
    assert.deepEqual((await resume(mcpRetryKey)).data, failed);
    assert.equal(worker.starts(), 5);
    assert.deepEqual((await resume(randomUUID())).data, resumed.data);
    worker.complete();
    const recovered = (await readOperation(operationId)).data;
    assert.equal(recovered?.state, 'succeeded');
    assert.deepEqual(recovered?.observed, acquired.receipt.pin);
    assert.deepEqual((await retain(retryKey)).data, recovered);
    assert.deepEqual((await resume(resumeKey)).data, recovered);
    assert.equal(worker.starts(), 6);
  };
}
