import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';

type Types = components['schemas'];
type ClientFactory = () => ReturnType<typeof createProductClient>;
type Auth = (subject: string, clientId?: string) => { Authorization: string };
const key = () => ({ 'Idempotency-Key': randomUUID() });

export async function verifyRegistryHandover(client: ClientFactory, auth: Auth, mcp: Client,
  scope: { teamId: string; appId: string; environment: string }, pin: Types['Pin'], restorePointId: string) {
  const recipient = await client().GET('/teams/{teamId}/members', {
    headers: auth('draft-owner'), params: { path: { teamId: scope.teamId } },
  });
  const member = recipient.data?.items.find(({ role }) => role === 'member');
  assert.ok(member);
  const body = { recipientId: member.id, destination: 'Team recovery workspace',
    expectedAppliedDigest: pin.digest, restorePointId };
  const header = key();
  const review = (actor = 'draft-owner', target = body, clientId?: string) =>
    client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/handovers', {
      headers: auth(actor, clientId), params: { path: scope, header }, body: target,
    });
  assert.equal((await review('outside-team')).response.status, 404);
  assert.equal((await review('deployment-reviewer')).response.status, 403);
  assert.equal((await review('draft-owner', body, 'automation-client')).response.status, 403);
  const planned = await review();
  assert.equal(planned.response.status, 201, JSON.stringify(planned.error));
  assert.equal(planned.data?.handover?.source.kind, 'release');
  assert.equal(planned.data?.handover?.recipientId, member.id);
  assert.deepEqual(planned.data?.handover?.images, pin.images?.map(({ service, digest }) => ({ service, digest })));
  assert.ok(planned.data?.handover?.cutoff);
  assert.deepEqual((await review()).data, planned.data);
  assert.equal((await review('draft-owner', { ...body, destination: 'Changed destination' })).response.status, 409);
  const plan = planned.data!;
  const handoverId = plan.id;
  const path = { ...scope, handoverId };
  const read = (actor: string, target = path, clientId?: string) =>
    client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/handovers/{handoverId}', {
      headers: auth(actor, clientId), params: { path: target },
    });
  assert.equal((await read('draft-owner')).response.status, 404);
  const approval = await client().POST('/plans/{planId}/approvals', {
    headers: auth('draft-owner'), params: { path: { planId: handoverId }, header: key() }, body: { digest: plan.digest },
  });
  assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
  const apply = (clientId?: string) => client().POST('/plans/{planId}/applications', {
    headers: auth('draft-owner', clientId), params: { path: { planId: handoverId }, header: key() },
    body: { digest: plan.digest, approvalId: approval.data!.id },
  });
  assert.equal((await apply('automation-client')).response.status, 403);
  const [opened, replay] = await Promise.all([apply(), apply()]);
  assert.equal(opened.response.status, 202, JSON.stringify(opened.error));
  assert.deepEqual(replay.data, opened.data);
  assert.equal(opened.data?.action, 'handover_app');
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: { operationId: handoverId } })).structuredContent,
    { ok: true, result: opened.data });
  assert.equal((await read('outside-team')).response.status, 404);
  assert.equal((await read('draft-owner', path, 'automation-client')).response.status, 403);
  assert.equal((await read('deployment-reviewer', { ...path, environment: 'staging' })).response.status, 404);
  const delivered = await read('deployment-reviewer');
  assert.equal(delivered.response.status, 200, JSON.stringify(delivered.error));
  assert.equal(delivered.data?.canRecordVerification, true);
  assert.equal((await read('draft-owner')).data?.canRecordVerification, false);
  assert.equal(delivered.data?.documents.some(({ name }) => name === 'compose.yaml'), true);
  assert.ok(!delivered.data?.documents.some(({ name }) => name.includes('zip')));
  assert.deepEqual(delivered.data?.details, plan.handover);
  const checks: Types['AppHandoverChecks'] = { data: 'confirmed', identity: 'not_applicable', dependencies: 'confirmed', health: true,
    images: pin.images?.map(({ service, digest }) => ({ service, digest })) ?? [] };
  const submission = { digest: plan.digest, destination: body.destination, checks };
  const confirm = (actor = 'deployment-reviewer', details = submission) =>
    client().PUT('/teams/{teamId}/apps/{appId}/environments/{environment}/handovers/{handoverId}/verification', {
      headers: auth(actor), params: { path }, body: details,
    });
  assert.equal((await confirm('draft-owner')).response.status, 404);
  assert.equal((await confirm('deployment-reviewer', { ...submission, destination: 'Wrong host' })).response.status, 409);
  const images = checks.images.map((image) => ({ ...image, digest: 'sha256:' + 'e'.repeat(64) }));
  assert.equal((await confirm('deployment-reviewer', { ...submission, checks: { ...checks, images } })).response.status, 409);
  const [recorded, identical] = await Promise.all([confirm(), confirm()]);
  assert.equal(recorded.response.status, 200, JSON.stringify(recorded.error));
  assert.deepEqual(identical.data, recorded.data);
  assert.deepEqual((await read('draft-owner')).data?.verification, recorded.data);
  assert.equal((await confirm('deployment-reviewer', { ...submission, checks: { ...checks, identity: 'confirmed' } })).response.status, 409);
  assert.deepEqual((await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}', {
    headers: auth('draft-owner'), params: { path: scope },
  })).data?.applied, pin);
}
