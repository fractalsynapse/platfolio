import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { CustomerHostingCommand, HostingTarget } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';
import { RailwayMock } from '../../../../packages/contracts/test/railway-mock.ts';
import { privateRailwayExecution } from '../../../control-plane/src/private-railway-execution.ts';
import type { fixtureOciAcquisition } from './oci-acquisition.ts';

type Acquired = ReturnType<typeof fixtureOciAcquisition>;

export function sharedServiceWorker(teamId: string, release: Acquired) {
  const mock = new RailwayMock({ allowWorkspaceServiceActions: true, settleAfter: 0 });
  const execution = privateRailwayExecution(teamId, async () => ({ token: 'fixture', workspaceId: 'fixture-hosting-target' }), {
    retained: async () => undefined,
    published: async ({ receiptId }) => {
      assert.equal(receiptId, release.receipt.id);
      return { username: 'fixture-pull-user', password: 'fixture-pull-password' };
    },
  }, mock);
  let target: HostingTarget | undefined;
  return {
    provider: mock,
    async reply(command: CustomerHostingCommand): Promise<Response | undefined> {
      if (command.action === 'hosting-apply' && command.body.target.artifact?.receiptId === release.receipt.id) {
        target = command.body.target;
        assert.equal(target.teamId, teamId);
        assert.deepEqual(command.body.plan.environments.map(({ name }) => name), ['production']);
        assert.deepEqual(command.body.plan.environments[0]?.domains.map(({ service, port }) => ({ service, port })), [{ service: 'web', port: 8080 }]);
        return Response.json(await execution.bindInstance!(target)!.applyPlan(command.body.plan));
      }
      if (command.action === 'hosting-observe' && target?.id === command.body.id) {
        return Response.json(await execution.observeSettled(target));
      }
    },
  };
}

export async function verifySharedServiceDeployment({ client, mcp, owner, outside, path, pin, provider }: {
  client: () => ReturnType<typeof createProductClient>; mcp: Client;
  owner: { Authorization: string }; outside: { Authorization: string }; path: { teamId: string; appId: string };
  pin: Acquired['receipt']['pin']; provider: RailwayMock;
}) {
  const scope = { ...path, environment: 'production' };
  const key = () => ({ 'Idempotency-Key': randomUUID() });
  assert.equal((await client().POST('/teams/{teamId}/apps/{appId}/environments', {
    headers: owner, params: { path, header: key() }, body: { name: 'production' },
  })).response.status, 201);
  const header = key();
  const input = { action: 'deploy' as const, hostingConnectionId: 'railway' };
  const review = await client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans', {
    headers: owner, params: { path: scope, header }, body: input,
  });
  assert.equal(review.response.status, 201, JSON.stringify(review.error));
  assert.deepEqual(review.data?.blockers, []);
  assert.deepEqual(review.data?.proposed, pin);
  assert.deepEqual(review.data?.services, [{ service: 'web', kind: 'web', change: 'create',
    public: true, imageDigest: pin.images?.[0]?.digest }]);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: { ...scope, requestKey: header['Idempotency-Key'], input } }))
    .structuredContent, { ok: true, result: review.data });

  const reviewPath = { planId: review.data!.id };
  const digest = review.data!.digest;
  const approved = await client().POST('/plans/{planId}/approvals', {
    headers: owner, params: { path: reviewPath, header: key() }, body: { digest },
  });
  assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
  const request = () => client().POST('/plans/{planId}/applications', {
    headers: owner, params: { path: reviewPath, header: key() }, body: { digest, approvalId: approved.data!.id },
  });
  const applies = await Promise.all([request(), request()]);
  assert.ok(applies.every(({ data, response }) => response.status === 202 && data?.id === reviewPath.planId));
  const deployment = { ...scope, deploymentId: reviewPath.planId };
  const read = (headers = owner) => client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/deployments/{deploymentId}', {
    headers, params: { path: deployment },
  });
  const deadline = Date.now() + 9000;
  do {
    const { data } = await read();
    if (data?.state === 'succeeded') {
      assert.deepEqual(data.applied, pin);
      assert.equal((await read(outside)).response.status, 404);
      assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_deployment', arguments: deployment })).structuredContent,
        { ok: true, result: data });
      assert.equal(provider.projects.size, 1);
      assert.equal(provider.deploys, 1);
      assert.equal(provider.operations.filter((entry) => entry.startsWith('serviceDomainCreate:')).length, 1);
      return;
    }
    if (data?.state === 'failed' || data?.state === 'uncertain') assert.fail(JSON.stringify(data.evidence));
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < deadline);
  assert.fail(JSON.stringify((await read()).data));
}
