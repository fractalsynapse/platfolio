import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';

export const draftCompose = ['# Source file is shown unchanged.', 'x-app-env: &app-env', '  DATABASE_URL: ${DATABASE_URL}',
    'services:', '  web:', '    build: .', '    ports: ["8080:8080", "5353:53/udp"]', '    environment:', '      <<: *app-env',
    '  db:', '    image: postgres:17', '    volumes: [data:/var/lib/postgresql/data]', 'volumes:', '  data:', ''].join('\r\n');

export const composeInclude = 'include:\r\n  - ./worker.yaml\r\n';

export async function verifyComposeInclude(
  client: ReturnType<typeof createProductClient>, mcp: Client, teamId: string, headers: { Authorization: string },
) {
  const input = { slug: 'compose-include', displayName: 'Compose with an included service',
    source: { kind: 'compose_document' as const, filename: 'compose.yaml', text: composeInclude + draftCompose } };
  const header = () => ({ 'Idempotency-Key': randomUUID() });
  const prepare = (body: typeof input) => client.POST('/teams/{teamId}/apps',
    { headers, params: { path: { teamId }, header: header() }, body });
  const includeOnly = await prepare({ ...input, source: { ...input.source, text: composeInclude } });
  assert.equal(includeOnly.response.status, 422);
  assert.match(JSON.stringify(includeOnly.error), /all required services/);
  const draft = await prepare(input);
  assert.equal(draft.response.status, 202);
  assert.equal(draft.data?.state, 'failed');
  const path = { teamId, appId: draft.data!.scope.appId! };
  const definition = await client.GET('/teams/{teamId}/apps/{appId}/deployment-definition', { headers, params: { path } });
  assert.deepEqual(definition.data?.issues, draft.data?.blockers);
  assert.ok(definition.data?.issues.some(({ code, field }) => code === 'unsupported_capability' && field === 'include'));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_app_deployment_definition', arguments: path })).structuredContent,
    { ok: true, result: definition.data });
  const environment = 'production';
  assert.equal((await client.POST('/teams/{teamId}/apps/{appId}/environments',
    { headers, params: { path, header: header() }, body: { name: environment } })).response.status, 201);
  const plan = await client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans',
    { headers, params: { path: { ...path, environment }, header: header() }, body: { action: 'deploy' } });
  assert.ok(plan.data);
  assert.ok(plan.data.blockers.some(({ field }) => field === 'include'));
  assert.equal(plan.data.services, undefined);
  assert.equal((await client.POST('/plans/{planId}/approvals', {
    headers, params: { path: { planId: plan.data.id }, header: header() }, body: { digest: plan.data.digest },
  })).response.status, 422);
}

export async function verifyComposeMappingMcp(
  mcp: Client,
  address: { teamId: string; appId: string; environment: string },
  saved: components['schemas']['EnvironmentHostingMappings'],
) {
  const services = saved.mappings.services.map((service) => service.service === 'web' ? { ...service, containerPort: 53 } : service);
  const udpMapping = await mcp.callTool({ name: 'platfolio_set_hosting_mappings', arguments: {
    ...address, requestKey: randomUUID(), revision: saved.revision, input: { ...saved.mappings, services },
  } });
  assert.equal(udpMapping.isError, true);
  assert.match(JSON.stringify(udpMapping.structuredContent), /declared TCP container port/);
  const readBack = await mcp.callTool({ name: 'platfolio_get_hosting_mappings', arguments: address });
  assert.deepEqual(readBack.structuredContent, { ok: true, result: saved });
}
