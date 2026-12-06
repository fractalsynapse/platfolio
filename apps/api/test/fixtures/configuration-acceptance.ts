import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { operations } from '@platfolio/api-contract/product-types';
import type { InfraPlan, Store } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';

const configPath = '/teams/{teamId}/apps/{appId}/environments/{environment}/configuration';
type Address = operations['getConfiguration']['parameters']['path'];

export async function verifyConfiguration(client: ReturnType<typeof createProductClient>, mcp: Client, target: Address,
  auth: (subject: string) => { Authorization: string }) {
  const owner = auth('draft-owner');
  const other = auth('outside-team');
  const path = { teamId: target.teamId, appId: target.appId, environment: target.environment };
  const read = (headers = owner) => client.GET(configPath, { headers, params: { path } });
  const initial = await read();
  assert.deepEqual(initial.data, { nonsecretValues: [], secrets: [] });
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
  assert.deepEqual((await read()).data, { nonsecretValues: [{ name: 'UI_BRAND', value: 'Fixture Studio' }], secrets: [] });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_configuration_status', arguments: path })).structuredContent,
    { ok: true, result: saved.data });
}

export async function checkReviewedVariable(store: Pick<Store, 'readWorkspaceReview'>, planId: string, ownerId: string) {
  const review = await store.readWorkspaceReview(planId, ownerId);
  const providerPlan = (review?.document as { providerPlan?: InfraPlan } | undefined)?.providerPlan;
  assert.deepEqual(providerPlan?.environments[0]?.services[0]?.env, [{ name: 'UI_BRAND', literal: 'Fixture Studio' }]);
}
