import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { operations } from '@platfolio/api-contract/product-types';
import type { CustomerHostingCommand, InfraPlan, Store } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';

const configPath = '/teams/{teamId}/apps/{appId}/environments/{environment}/configuration';
type Address = operations['getConfiguration']['parameters']['path'];
const secretName = 'SESSION_SIGNING_KEY';
const secrets = [{ name: secretName, destination: 'Vault · web', status: 'missing' }];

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
  const secret = 'v1.YQ==.YQ==.Yg==';
  const secretKey = randomUUID();
  const place = (headers = owner) => client.PUT('/teams/{teamId}/apps/{appId}/environments/{environment}/secrets/{name}', {
    headers, params: { path: { ...path, name: secretName }, header: { 'Idempotency-Key': secretKey } }, body: { value: secret },
  });
  assert.equal((await place(other)).response.status, 404);
  assert.equal((await place()).response.status, 204);
  assert.equal((await place()).response.status, 204);
  const prepared = (await read()).data!;
  assert.equal(prepared.secrets[0]?.status, 'set');
  assert.equal(prepared.secrets[0]?.evidence?.source, 'worker');
  assert.equal(prepared.secrets[0]?.restartRequired, undefined);
  assert.doesNotMatch(JSON.stringify(prepared), /v1\.YQ/);
  const tool = await mcp.callTool({ name: 'platfolio_get_configuration_status', arguments: path });
  const observed = (tool.structuredContent as { result: typeof prepared }).result.secrets[0];
  assert.equal(observed?.name, secretName);
  assert.equal(observed?.status, 'set');
  assert.equal(observed?.evidence?.source, 'worker');
  assert.doesNotMatch(JSON.stringify(tool.structuredContent), /v1\.YQ/);
}

export function secretWorker(teamId: string) {
  let writes = 0;
  let draftWrites = 0;
  return {
    writes: () => writes,
    reply(command: CustomerHostingCommand) {
      if (command.action === 'hosting-draft-secret-save' || command.action === 'hosting-draft-secret-presence') {
        assert.equal(command.body.target.teamId, teamId);
        if (command.action === 'hosting-draft-secret-save') {
          assert.equal(command.body.environment, 'production');
          assert.deepEqual(command.body.secret, { name: secretName, services: ['web'] });
          assert.equal(++draftWrites, 1);
          return Response.json([{ name: secretName, status: 'set' }]);
        }
        return Response.json(command.body.secrets.map(({ name }) => ({
          name, status: name === secretName && command.body.environment === 'production' && draftWrites ? 'set' : 'missing',
        })));
      }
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

export async function verifyConfigurationDeployment(client: ReturnType<typeof createProductClient>, mcp: Client, target: Address,
  auth: (subject: string, clientId?: string) => { Authorization: string }, store: Pick<Store, 'latestAppDeployment'>,
  provider: { configurationWrites(): number; revealConfiguration(): void }) {
  const headers = auth('draft-owner');
  const previous = await store.latestAppDeployment(target);
  assert.ok(previous?.observed?.length);
  const pin = (await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}', { headers, params: { path: target } })).data?.applied;
  assert.ok(pin);
  const idempotency = () => ({ 'Idempotency-Key': randomUUID() });
  const save = async (value: string) => {
    const before = await client.GET(configPath, { headers, params: { path: target } });
    const revision = before.response.headers.get('etag');
    assert.ok(revision);
    const next = await client.PUT(configPath, { headers, params: { path: target, header: { ...idempotency(), 'If-Match': revision } },
      body: { nonsecretValues: [{ name: 'UI_BRAND', value }] } });
    assert.equal(next.response.status, 200, JSON.stringify(next.error));
  };
  await save('Updated workspace');
  const intent = { action: 'apply_configuration' as const, configurationName: 'UI_BRAND', service: 'web',
    expectedAppliedDigest: pin.digest, previousDeploymentId: previous.id };
  const requestKey = randomUUID();
  const preview = (body = intent, caller = headers, key = requestKey) => client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
    headers: caller, params: { path: target, header: { 'Idempotency-Key': key } }, body,
  });
  assert.equal((await preview(intent, auth('outside-team'))).response.status, 404);
  assert.equal((await preview({ ...intent, previousDeploymentId: randomUUID() })).response.status, 412);
  assert.equal((await preview({ ...intent, configurationName: secretName })).response.status, 422);
  const review = await preview();
  assert.equal(review.response.status, 201, JSON.stringify(review.error));
  assert.ok(review.data);
  const plan = review.data;
  assert.deepEqual(plan.blockers, []);
  assert.deepEqual(plan.configurationChange, { name: 'UI_BRAND', previousValue: 'Fixture Studio', value: 'Updated workspace' });
  assert.deepEqual(plan.expected, pin);
  assert.deepEqual(plan.proposed, pin);
  assert.deepEqual(plan.services, [{ service: 'web', kind: 'web', change: 'update', public: true, imageDigest: previous.observed[0]!.digest }]);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...target, requestKey, input: intent } })).structuredContent,
    { ok: true, result: plan });
  assert.equal(provider.configurationWrites(), 0);
  const reviewPath = { planId: plan.id };
  const approval = (caller = headers) => client.POST('/plans/{planId}/approvals', { headers: caller,
    params: { path: reviewPath, header: idempotency() }, body: { digest: plan.digest } });
  assert.equal((await approval(auth('draft-owner', 'automation-client'))).response.status, 403);
  const approved = await approval();
  assert.ok(approved.data, JSON.stringify(approved.error));
  const apply = () => client.POST('/plans/{planId}/applications', { headers,
    params: { path: reviewPath, header: idempotency() }, body: { digest: plan.digest, approvalId: approved.data!.id } });
  const submissions = await Promise.all([apply(), apply()]);
  assert.ok(submissions.every((item) => item.response.status === 202 && item.data?.id === plan.id));
  const operationPath = { operationId: plan.id };
  const observe = async (state: 'uncertain' | 'succeeded') => {
    const deadline = Date.now() + 7500;
    do {
      const result = (await client.GET('/operations/{operationId}', { headers, params: { path: operationPath } })).data;
      if (result?.state === state) return result;
      await new Promise((done) => setTimeout(done, 50));
    } while (Date.now() < deadline);
    assert.fail('Configuration operation did not reach ' + state);
  };
  await observe('uncertain');
  provider.revealConfiguration();
  assert.equal((await client.POST('/operations/{operationId}/retries',
    { headers, params: { path: operationPath, header: idempotency() } })).response.status, 202);
  const verified = await observe('succeeded');
  assert.equal(verified.action, 'apply_configuration');
  assert.deepEqual(verified.observed, pin);
  assert.equal(provider.configurationWrites(), 1);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: operationPath })).structuredContent,
    { ok: true, result: verified });
  const recorded = await store.latestAppDeployment(target);
  assert.deepEqual(recorded?.observed, [{ ...previous.observed[0], deploymentId: 'fixture-configuration' }]);
  assert.equal(recorded?.configurationDeploymentId, 'fixture-configuration');
}
