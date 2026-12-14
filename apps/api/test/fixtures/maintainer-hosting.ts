import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createProductClient } from '@platfolio/ui/sdk';
import { draftCompose } from './compose-draft.ts';

export const defaultsRepository = 'platfolio-fixtures/hosting-defaults';
export const defaultsCommit = 'b'.repeat(40);
export const defaultsText = [
  'platform: {}',
  'services:',
  '  web:',
  '    hosting:',
  '      public: true',
  '      healthPath: /health',
  '      references: [{ variable: DATABASE_URL, database: db }]',
  '  db:',
  '    hosting: { managed: postgres }',
  'profiles:',
  '  staging:',
  '    services:',
  '      web:',
  '        hosting: { healthPath: /staging-health }',
  '',
].join('\n');

export function defaultsRepoResponse(body: { repository: string; tag: string; composePath: string; hostingDefaultsPath?: string }) {
  const { repository, tag, composePath, hostingDefaultsPath } = body;
  const commit = tag === '0.2.0' ? 'c'.repeat(40) : defaultsCommit;
  const filename = hostingDefaultsPath;
  if (filename) assert.ok(filename.startsWith('apps/starter/'));
  const hostingDefaults = !filename ? undefined : filename.endsWith('missing.yaml') ? { filename, state: 'missing' }
    : filename.endsWith('unreadable.yaml') ? { filename, state: 'unreadable' }
      : { filename, state: 'read', text: tag === '0.2.0' ? defaultsText.replace('/staging-health', '/next-health') : defaultsText };
  return Response.json({ repository, tag, commit, composePath, text: draftCompose, ...(hostingDefaults ? { hostingDefaults } : {}) });
}

export async function verifyMaintainerHosting(client: ReturnType<typeof createProductClient>, mcp: Client, teamId: string,
  headers: { Authorization: string }) {
  const appPath = '/teams/{teamId}/apps' as const;
  const mapPath = '/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings' as const;
  const defPath = '/teams/{teamId}/apps/{appId}/deployment-definition' as const;
  const prepare = (body: components['schemas']['AppCreate'], auth = headers) =>
    client.POST(appPath, { headers: auth, params: { path: { teamId }, header: { 'Idempotency-Key': randomUUID() } }, body });
  const upload = { kind: 'compose_document' as const, filename: 'compose.yaml', text: draftCompose,
    hostingDefaults: { filename: 'hosting.yaml', text: defaultsText } };
  const linked = { kind: 'compose' as const, repository: defaultsRepository, tag: '0.1.0', composePath: 'apps/starter/compose.yaml' };
  const rejected = await prepare({ slug: 'defaults-invalid', displayName: 'Defaults invalid', source: {
    ...upload, hostingDefaults: { ...upload.hostingDefaults, text: defaultsText.replace('  db:', '  missing:') },
  } });
  assert.equal(rejected.response.status, 422);
  assert.match(rejected.error?.title ?? '', /missing from Compose/);
  for (const key of ['missing', 'unreadable']) {
    const failure = await prepare({ slug: 'defaults-' + key, displayName: 'Invalid defaults',
      source: { ...linked, hostingDefaultsPath: 'apps/starter/' + key + '.yaml' } });
    assert.equal(failure.response.status, 422);
  }
  const uploaded = await prepare({ slug: 'defaults-upload', displayName: 'Uploaded defaults', source: upload });
  const tagged = await prepare({ slug: 'defaults-tagged', displayName: 'Tagged defaults', source: linked });
  assert.equal(uploaded.response.status, 202, JSON.stringify(uploaded.error));
  assert.equal(tagged.response.status, 202, JSON.stringify(tagged.error));
  const [uploadId, taggedId] = [uploaded.data?.scope.appId, tagged.data?.scope.appId];
  assert.ok(uploadId && taggedId);
  const path = { teamId, appId: taggedId, environment: 'staging' };
  const first = await client.GET(defPath, { headers, params: { path } });
  assert.equal(first.data?.hostingDefaults?.filename, 'apps/starter/.platfolio/hosting.yaml');
  assert.equal(first.data?.compose?.commit, defaultsCommit);
  const sources = await client.GET('/teams/{teamId}/apps/{appId}/deployment-definition/compose', {
    headers, params: { path, query: { path: first.data?.hostingDefaults?.filename } },
  });
  assert.equal(sources.data?.text, defaultsText);
  for (const appId of [uploadId, taggedId]) {
    const created = await client.POST('/teams/{teamId}/apps/{appId}/environments', {
      headers, params: { path: { teamId, appId }, header: { 'Idempotency-Key': randomUUID() } }, body: { name: 'staging' },
    });
    assert.equal(created.response.status, 201, JSON.stringify(created.error));
  }
  const saved = await client.GET(mapPath, { headers, params: { path } });
  const twin = await client.GET(mapPath, { headers, params: { path: { ...path, appId: uploadId } } });
  assert.ok(saved.data && twin.data);
  assert.deepEqual(saved.data.mappings.services, twin.data.mappings.services);
  assert.equal(saved.data.mappings.services[0]?.healthPath, '/staging-health');
  assert.equal(saved.data.managedDatabases?.[0]?.name, 'db');
  assert.ok(saved.data.settingOrigins?.some(({ field, origin }) => field.endsWith('/healthPath') && origin === 'hosting_defaults'));
  const apply = (mappings: components['schemas']['HostingMappings'], revision: string) => client.PUT(mapPath, {
    headers, params: { path, header: { 'Idempotency-Key': randomUUID(), 'If-Match': revision } }, body: mappings,
  });
  const override = await apply({ ...saved.data.mappings, services: saved.data.mappings.services.map((entry) =>
    entry.service === 'web' ? { ...entry, healthPath: '/workspace-health' } : entry) }, saved.data.revision);
  assert.ok(override.data);
  const revised = await prepare({ appId: taggedId, source: { ...linked, tag: '0.2.0', hostingDefaultsPath: 'apps/starter/release.yaml' } });
  assert.equal(revised.response.status, 202, JSON.stringify(revised.error));
  const projected = await client.GET(mapPath, { headers, params: { path } });
  assert.ok(projected.data);
  assert.notEqual(projected.data.mappings.definitionDigest, saved.data.mappings.definitionDigest);
  assert.equal(projected.data.mappings.services[0]?.healthPath, '/workspace-health');
  const mcpRead = await mcp.callTool({ name: 'platfolio_get_hosting_mappings', arguments: path });
  assert.deepEqual(mcpRead.structuredContent, { ok: true, result: projected.data });
  assert.equal(JSON.stringify(mcpRead.structuredContent).includes(defaultsText), false);
  assert.equal((await apply(saved.data.mappings, override.data.revision)).response.status, 412);
  const reset = await apply({ ...projected.data.mappings, services: projected.data.mappings.services.map((entry) => {
    const { healthPath: _override, ...rest } = entry;
    return rest;
  }) }, projected.data.revision);
  assert.equal(reset.data?.mappings.services[0]?.healthPath, '/next-health');
  assert.ok(reset.data?.settingOrigins?.some(({ field, origin }) => field.endsWith('/healthPath') && origin === 'hosting_defaults'));
  const bypass = await prepare({ slug: 'defaults-bypass', displayName: 'Defaults bypass',
    source: { ...linked, hostingDefaultsPath: null } });
  assert.equal(bypass.response.status, 202);
  assert.ok(bypass.data?.scope.appId);
  const bypassDefinition = await client.GET(defPath, { headers, params: { path: { teamId, appId: bypass.data.scope.appId } } });
  assert.equal(bypassDefinition.data?.hostingDefaults, undefined);
}
