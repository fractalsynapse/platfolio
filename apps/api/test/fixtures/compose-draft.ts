import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Client } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';

export const draftCompose = ['# Source file is shown unchanged.', 'services:', '  web:', '    build: .',
    '    ports: ["8080:8080", "5353:53/udp"]', '    environment:', '      DATABASE_URL: ${DATABASE_URL}',
    '  db:', '    image: postgres:17', '    volumes: [data:/var/lib/postgresql/data]', 'volumes:', '  data:', ''].join('\r\n');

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
