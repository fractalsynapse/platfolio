import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';

export async function verifyServiceDrafts(client: ReturnType<typeof createProductClient>,
  scope: { teamId: string; appId: string; environment: string }, auth: (subject: string) => { Authorization: string }) {
  const route = '/teams/{teamId}/apps/{appId}/environments/{environment}/services' as const;
  const header = { 'Idempotency-Key': randomUUID() };
  const input: components['schemas']['ServiceWrite'] = { name: 'Shared Identity', capability: 'identity', version: '1.0',
    audience: 'allowed_teams', availability: 'connect_running', allowedHubTeamIds: ['eligible'], publicDescription: 'Sign-in for approved teams.' };
  const save = (subject = 'draft-owner', body = input) => client.POST(route, { params: { path: scope, header }, headers: auth(subject), body });
  const list = (subject = 'draft-owner', path = scope) => client.GET(route, { params: { path }, headers: auth(subject) });
  assert.deepEqual((await list()).data, { items: [] });
  assert.equal((await save('outside-team')).response.status, 404);
  assert.equal((await save('deployment-reviewer')).response.status, 403);
  assert.equal((await save('draft-owner', { ...input, allowedHubTeamIds: [] })).response.status, 422);
  const [first, retry] = await Promise.all([save(), save()]);
  assert.equal(first.response.status, 201, JSON.stringify(first.error));
  assert.deepEqual(retry.data, first.data);
  assert.ok(first.data?.id);
  assert.deepEqual(first.data, { id: first.data.id, name: input.name, version: input.version, capability: input.capability,
    audience: input.audience, availability: input.availability, publicationState: 'draft' });
  assert.deepEqual((await list('deployment-reviewer')).data, { items: [first.data] });
  assert.equal((await list('outside-team')).response.status, 404);
  assert.equal((await list('draft-owner', { ...scope, environment: 'absent' })).response.status, 404);
  assert.equal((await save('draft-owner', { ...input, version: '2.0' })).response.status, 409);
}
