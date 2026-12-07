import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Client } from '@modelcontextprotocol/client';
import type { CustomerHostingCommand } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';

export function checkpointWorker() {
  let writes = 0;
  const volume = { scope: 'web.assets', volumeId: 'saved-volume', volumeInstanceId: 'volume-attachment', serviceId: 'railway-web', mountPath: '/assets' };
  const backup = { id: 'verified-backup', createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
  let submitted: string | undefined;
  return {
    writes: () => writes,
    reply(command: CustomerHostingCommand) {
      if (command.action !== 'hosting-app-backups') return;
      const { body } = command;
      assert.equal(body.pin.environment, 'production');
      assert.equal(body.plan.environments[0]?.name, 'production');
      assert.equal(body.target.build?.environment, 'staging');
      const scope = { projectId: body.pin.projectId, environmentId: 'source-production' };
      if (body.mode === 'prepare') return Response.json({ ...scope, volumes: [{ ...volume, schedules: [] }], uncovered: [] });
      assert.equal(body.mode, 'checkpoint');
      assert.deepEqual(body.checkpoint.volumes, [volume]);
      assert.equal(body.checkpoint.environmentId, scope.environmentId);
      if (body.checkpoint.mode === 'submit') {
        submitted = body.checkpoint.id;
        writes++;
        throw new Error('The provider accepted the backup before this call lost its response');
      }
      assert.equal(body.checkpoint.id, submitted);
      return Response.json({ ...scope, volumes: [{ ...volume, backup }] });
    },
  };
}

export async function verifyCheckpoint(input: { client: () => ReturnType<typeof createProductClient>;
  mcp: Client; auth: (subject: string) => { Authorization: string }; teamId: string; appId: string; worker: ReturnType<typeof checkpointWorker> }) {
  const { client, mcp, auth, teamId, appId, worker } = input;
  const path = { teamId, appId, environment: 'production' };
  const header = { 'Idempotency-Key': randomUUID() };
  const headers = auth('draft-owner');
  const prepare = (dataScopes: string[], credentials = headers) => client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/restore-points',
    { headers: credentials, params: { path, header }, body: { dataScopes } });
  assert.equal((await prepare([], auth('outside-team'))).response.status, 404);
  const [first, repeated] = await Promise.all([prepare([]), prepare([])]);
  assert.equal(first.response.status, 202, JSON.stringify(first.error));
  assert.ok(first.data);
  assert.equal(first.data.id, repeated.data?.id);
  assert.equal((await prepare(['other-volume'])).response.status, 409);
  const id = first.data.id;
  let state;
  for (let attempt = 0; attempt < 110; attempt++) {
    const result = await client().GET('/operations/{operationId}', { headers, params: { path: { operationId: id } } });
    assert.equal(result.response.status, 202, JSON.stringify(result.error));
    state = result.data?.state;
    if (state === 'succeeded' || state === 'failed') break;
    await delay(100);
  }
  assert.equal(state, 'succeeded');
  assert.equal(worker.writes(), 1);
  const points = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/restore-points', { headers, params: { path } });
  const { items } = points.data!;
  assert.ok(items[0]?.pin);
  assert.equal(items[0].id, id);
  assert.equal(items[0].status, 'verified');
  assert.deepEqual(items[0].dataScopes, ['web.assets']);
  assert.ok(!JSON.stringify(points.data).includes('volume-attachment'));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_restore_points', arguments: path })).structuredContent,
    { ok: true, result: points.data });
  const detail = (environment: string, credentials = headers) =>
    client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/restore-points/{restorePointId}',
      { headers: credentials, params: { path: { ...path, environment, restorePointId: id } } });
  assert.deepEqual((await detail(path.environment)).data, items[0]);
  assert.equal((await detail('staging')).response.status, 404);
  assert.equal((await detail(path.environment, auth('outside-team'))).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_restore_point', arguments: { ...path, restorePointId: id } })).structuredContent,
    { ok: true, result: items[0] });
}
