import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';

const image = 'ghcr.io/platfolio-fixtures/web:0.1.0@sha256:' + 'abcd'.repeat(16);
export const placedCompose = [
  '# Keep the original development Compose.', 'x-db: &db-env', '  PGPASSWORD: ${PGPASSWORD}',
  'services:', '  web:', '    image: ' + image, '    expose: [8080]', '    environment: { <<: *db-env }',
  '    mem_limit: 512m', '    memswap_limit: 512m', '    extra_hosts: [host.docker.internal:host-gateway]',
  '    depends_on:', '      db: { condition: service_healthy }', '      mail: { condition: service_started }',
  '      migrate: { condition: service_completed_successfully }',
  '  migrate:', '    image: ' + image, '    command: [node, prepare.mjs]',
  '    environment: *db-env', '    depends_on: { db: { condition: service_healthy } }',
  '  mail: { image: ' + image + ' }', '  db: { image: postgres:17 }', '',
].join('\n');

export async function verifyComposePlacement(client: ReturnType<typeof createProductClient>, mcp: Client, teamId: string,
  headers: { Authorization: string }) {
  const key = () => ({ 'Idempotency-Key': randomUUID() });
  const prepared = await client.POST('/teams/{teamId}/apps', { headers, params: { path: { teamId }, header: key() },
    body: { slug: 'compose-placement', displayName: 'Compose placement',
      source: { kind: 'compose_document', filename: 'compose.yaml', text: placedCompose } } });
  assert.equal(prepared.response.status, 202, JSON.stringify(prepared.error));
  const appId = prepared.data?.scope.appId;
  assert.ok(appId);
  const path = { teamId, appId, environment: 'staging' };
  const created = await client.POST('/teams/{teamId}/apps/{appId}/environments', { headers,
    params: { path, header: key() }, body: { name: path.environment } });
  assert.equal(created.response.status, 201);
  const read = () => client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings', { headers, params: { path } });
  const before = await read();
  const revision = before.data?.revision;
  assert.ok(revision);
  const definitionDigest = 'sha256:' + createHash('sha256').update(placedCompose).digest('hex');
  const mapping: components['schemas']['HostingMappings'] = { definitionDigest, connectionId: 'railway', services: [
    { service: 'web', runtime: 'container', exposure: 'https', containerPort: 8080, volumes: [],
      omitDevelopmentSettings: ['memswap_limit', 'extra_hosts'],
      inputs: [{ input: 'PGPASSWORD', source: 'resource', service: 'db', output: 'password' }] },
    { service: 'db', runtime: 'managed_postgres', exposure: 'private', volumes: [], inputs: [] },
    { service: 'mail', runtime: 'container', exposure: 'private', volumes: [], inputs: [], placement: { kind: 'omit' } },
    { service: 'migrate', runtime: 'container', exposure: 'private', volumes: [], inputs: [],
      placement: { kind: 'pre_deploy', consumerService: 'web' } },
  ] };
  const invalid = await mcp.callTool({ name: 'platfolio_set_hosting_mappings', arguments: {
    ...path, requestKey: randomUUID(), revision, input: { ...mapping, services: mapping.services.map((row) =>
      row.service === 'migrate' ? { ...row, placement: { kind: 'pre_deploy', consumerService: 'mail' } } : row) },
  } });
  assert.equal(invalid.isError, true);
  const saved = await mcp.callTool({ name: 'platfolio_set_hosting_mappings',
    arguments: { ...path, requestKey: randomUUID(), revision, input: mapping } });
  assert.ok(!saved.isError, JSON.stringify(saved.structuredContent));
  const { managedDatabases, ...settings } = (await read()).data!;
  assert.deepEqual(saved.structuredContent, { ok: true, result: settings });
  assert.deepEqual(managedDatabases, [{ name: 'db', kind: 'postgres', origin: 'hosting_mapping',
    consumers: [{ service: 'web', input: 'PGPASSWORD', output: 'POSTGRES_PASSWORD' }] }]);
  const source = await client.GET('/teams/{teamId}/apps/{appId}/deployment-definition/compose', { headers, params: { path } });
  assert.deepEqual(source.data, { source: { filename: 'compose.yaml', digest: definitionDigest }, text: placedCompose });
  const planHeaders = key();
  const plan = await client.POST('/teams/{teamId}/apps/{appId}/environments/{environment}/plans',
    { headers, params: { path, header: planHeaders }, body: { action: 'deploy' } });
  assert.ok(plan.data, JSON.stringify(plan.error));
  assert.deepEqual(plan.data.blockers, []);
  assert.ok(plan.data.changes.includes('Leave mail out of this deployment.'));
  assert.ok(plan.data.changes.some((line) => line.startsWith('Run migrate before web deploys')));
  assert.deepEqual(plan.data.services?.map(({ service }) => service).sort(), ['db', 'web']);
  const tool = await mcp.callTool({ name: 'platfolio_plan_deployment',
    arguments: { ...path, requestKey: planHeaders['Idempotency-Key'], input: { action: 'deploy' } } });
  assert.deepEqual(tool.structuredContent, { ok: true, result: plan.data });
}
