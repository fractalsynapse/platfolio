import assert from 'node:assert/strict';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';

export function registryUpstreamFixture(encryptedHandoff: string) {
  const target = { origin: 'https://registry.example.test', repository: 'team/app', digest: 'sha256:' + 'a'.repeat(64) };
  const observed = { ...target, verifiedAt: '2026-01-01T00:00:00.000Z' };
  let writes = 0;
  return {
    input: { ...target, encryptedHandoff }, observed,
    writes: () => writes,
    read: () => Response.json({ mode: 'included', status: 'pending', ...(writes ? { upstream: observed } : {}) }),
    attach(body: unknown) {
      assert.deepEqual(body, { ...target, encryptedHandoff });
      writes++;
      return Response.json(observed);
    },
  };
}

export async function verifyRegistryUpstream({ client, mcp, team, headers, owner, outsider, fixture, wait }: {
  client: ReturnType<typeof createProductClient>; mcp: Client; team: { teamId: string }; owner: string;
  headers(subject: string, client?: string): { Authorization: string }; outsider: string;
  fixture: ReturnType<typeof registryUpstreamFixture>; wait: (id: string, state: string) => Promise<void>;
}) {
  type Input = components['schemas']['RegistryAttach'];
  const attach = (authorization = headers(owner), body: Input = fixture.input) => client.POST('/teams/{teamId}/registry/existing', {
    headers: authorization, params: { path: team, header: { 'Idempotency-Key': 'scoped-registry-fixture' } }, body,
  });
  assert.equal((await attach(headers(owner, 'machine-fixture'))).response.status, 403);
  assert.equal((await attach(headers(outsider))).response.status, 404);
  const [accepted, repeated] = await Promise.all([attach(), attach()]);
  assert.equal(accepted.response.status, 202);
  assert.ok(accepted.data);
  assert.equal(repeated.data?.id, accepted.data.id);
  await wait(accepted.data.id, 'succeeded');
  assert.equal(fixture.writes(), 1);
  assert.equal((await attach(headers(owner), { ...fixture.input, digest: 'sha256:' + 'f'.repeat(64) })).response.status, 409);
  const read = await client.GET('/teams/{teamId}/registry', { headers: headers(owner), params: { path: team } });
  assert.deepEqual(read.data?.upstream, fixture.observed);
  assert.equal(read.data?.mode, 'included');
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_registry', arguments: team })).structuredContent, { ok: true, result: read.data });
  assert.ok(!(await mcp.listTools()).tools.some(({ name }) => name.includes('attach_existing_registry')));
}
