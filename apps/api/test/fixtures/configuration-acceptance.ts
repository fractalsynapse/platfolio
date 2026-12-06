import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { operations } from '@platfolio/api-contract/product-types';
import type { CustomerHostingCommand, InfraPlan, Store } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';

const configPath = '/teams/{teamId}/apps/{appId}/environments/{environment}/configuration';
type Address = operations['getConfiguration']['parameters']['path'];
const secretName = 'SESSION_SIGNING_KEY';
const destination = 'Railway · web';
const secrets = [{ name: secretName, destination, status: 'unverifiable' }];

export async function verifyConfiguration(client: ReturnType<typeof createProductClient>, mcp: Client, target: Address,
  auth: (subject: string) => { Authorization: string }) {
  const owner = auth('draft-owner');
  const other = auth('outside-team');
  const path = { teamId: target.teamId, appId: target.appId, environment: target.environment };
  const read = (headers = owner) => client.GET(configPath, { headers, params: { path } });
  const initial = await read();
  assert.deepEqual(initial.data, { nonsecretValues: [], secrets });
  const revision = initial.response.headers.get('etag');
  assert.ok(revision);
  const key = randomUUID();
  const save = (name: string, value: string, requestKey = randomUUID(), headers = owner) => client.PUT(configPath, {
    headers, params: { path, header: { 'Idempotency-Key': requestKey, 'If-Match': revision } },
    body: { nonsecretValues: [{ name, value }] },
  });
  assert.equal((await read(other)).response.status, 404);
  assert.equal((await save('UI_BRAND', 'Fixture Studio', randomUUID(), other)).response.status, 404);
  const rejected = await save('UI_BRAND', 'postgres://owner:fixture-sensitive@db.example.test/app');
  assert.equal(rejected.response.status, 422);
  assert.doesNotMatch(JSON.stringify(rejected.error), /fixture-sensitive/);
  assert.equal((await save('UI_BRAND', '${{ postgres.DATABASE_URL }}')).response.status, 422);
  assert.equal((await save('NOT_DECLARED', 'Public value')).response.status, 422);
  const saved = await save('UI_BRAND', 'Fixture Studio', key);
  assert.equal(saved.response.status, 200);
  assert.notEqual(saved.response.headers.get('etag'), revision);
  assert.deepEqual((await save('UI_BRAND', 'Fixture Studio', key)).data, saved.data);
  assert.equal((await save('UI_BRAND', 'Another Studio', key)).response.status, 409);
  assert.equal((await save('UI_BRAND', 'Another Studio')).response.status, 412);
  assert.deepEqual((await read()).data, { nonsecretValues: [{ name: 'UI_BRAND', value: 'Fixture Studio' }], secrets });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_configuration_status', arguments: path })).structuredContent,
    { ok: true, result: saved.data });
}

export function secretWorker(teamId: string) {
  let writes = 0;
  return {
    writes: () => writes,
    reply(command: CustomerHostingCommand) {
      if (command.action !== 'hosting-secret-place' && command.action !== 'hosting-secret-presence') return;
      const { target, environment } = command.body;
      assert.equal(target.teamId, teamId);
      assert.equal(environment, 'production');
      if (command.action === 'hosting-secret-place') {
        assert.deepEqual(command.body.secret, { name: secretName, services: ['web'] });
        writes++;
      }
      return Response.json([{ name: secretName, status: writes ? 'set' : 'missing' }]);
    },
  };
}

export async function verifyPlacedSecret(client: ReturnType<typeof createProductClient>, mcp: Client, path: Address,
  auth: (subject: string, clientId?: string) => { Authorization: string }, writes: () => number) {
  const owner = auth('draft-owner');
  const key = randomUUID();
  const place = (value: string, requestKey = key, headers = owner) =>
    client.PUT('/teams/{teamId}/apps/{appId}/environments/{environment}/secrets/{name}', {
      headers, params: { path: { ...path, name: secretName }, header: { 'Idempotency-Key': requestKey } }, body: { value },
    });
  const first = 'v1.YQ==.YQ==.Yg==';
  const second = 'v1.YQ==.YQ==.Yw==';
  assert.equal((await place(first, key, auth('outside-team'))).response.status, 404);
  assert.equal((await place(first, key, auth('draft-owner', 'automation-client'))).response.status, 403);
  assert.equal((await place('plain fixture')).response.status, 422);
  assert.equal(writes(), 0);
  const accepted = await place(first);
  assert.equal(accepted.response.status, 204);
  assert.equal(accepted.response.headers.get('cache-control'), 'no-store');
  assert.equal((await place(first)).response.status, 204);
  assert.equal((await place(second)).response.status, 409);
  assert.equal(writes(), 1);
  assert.equal((await place(second, randomUUID())).response.status, 204);
  assert.equal((await place(first)).response.status, 409);
  assert.equal(writes(), 2);
  const http = await client.GET(configPath, { headers: owner, params: { path } });
  const tool = await mcp.callTool({ name: 'platfolio_get_configuration_status', arguments: path });
  const result = (tool.structuredContent as { result: typeof http.data }).result;
  for (const view of [http.data, result]) {
    const secret = view?.secrets[0];
    assert.equal(secret?.name, secretName);
    assert.equal(secret?.status, 'set');
    assert.equal(secret?.restartRequired, true);
    assert.equal(secret?.evidence?.source, 'provider');
    assert.doesNotMatch(JSON.stringify(view), /v1\.YQ/);
  }
}

export async function checkReviewedVariable(store: Pick<Store, 'readWorkspaceReview'>, planId: string, ownerId: string) {
  const review = await store.readWorkspaceReview(planId, ownerId);
  const providerPlan = (review?.document as { providerPlan?: InfraPlan } | undefined)?.providerPlan;
  assert.deepEqual(providerPlan?.environments[0]?.services[0]?.env, [{ name: 'UI_BRAND', literal: 'Fixture Studio' }]);
}
