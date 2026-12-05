import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadSpec, validateRequestBody, validateResponse } from '../src/index.ts';
import { readProductContract } from '../src/product.ts';

const read = (file: string) => readFileSync(new URL(`../../../docs/${file}.yaml`, import.meta.url), 'utf8');
const sources = { openapi: read('openapi'), sitemap: read('sitemap'), mcp: read('mcp') };

test('locked tools resolve their operations, roles and schemas', () => {
  const contract = readProductContract(sources);
  assert.equal(contract.base, '/api/v2');
  assert.equal(contract.routes.home?.operations?.[0], 'getInstallation');
  const installation = contract.tools.platfolio_get_installation;
  assert.ok(installation);
  assert.equal(installation.policy.capability, 'system:read');
  assert.doesNotMatch(JSON.stringify(installation.outputSchema), /"\$ref"/);
});

test('Compose read-back is interactive and MCP hosting mappings carry only references', () => {
  const contract = readProductContract(sources);
  const original = contract.operations.get('getAppComposeSource');
  assert.deepEqual(original?.security, ['InteractiveOperator']);
  assert.equal(original?.policy.actor, 'interactive_team_owner');
  assert.ok(Object.values(contract.tools).every(({ operationId }) => operationId !== 'getAppComposeSource'));

  const digest = 'sha256:' + 'a'.repeat(64);
  const composition = { filename: 'compose.yaml', digest };
  const text = 'services:\r\n  web:\r\n    build: ./app\r\n';
  assert.ok(validateResponse(contract.api, 'getAppComposeSource', 200, { source: composition, text }).ok);
  const definition = { sourceKind: 'compose_document', definitionDigest: digest,
    compose: composition, services: [{ name: 'web', source: 'build', containerPorts: [8080], volumes: [],
      inputs: ['DATABASE_URL'] }], issues: [] };
  assert.ok(validateResponse(contract.api, 'getAppDeploymentDefinition', 200, definition).ok);
  assert.equal(validateResponse(contract.api, 'getAppDeploymentDefinition', 200,
    { ...definition, compose: { ...composition, text } }).ok, false);

  const input = { input: 'DATABASE_URL', source: 'resource', service: 'db', output: 'connection_url' };
  const secret = { input: 'APP_TOKEN', source: 'secret', name: 'APP_TOKEN' };
  const service = { service: 'web', runtime: 'container', exposure: 'https', inputs: [input, secret], volumes: [] };
  const mappings = { definitionDigest: digest, connectionId: 'railway', services: [service] };
  assert.ok(validateRequestBody(contract.api, 'setHostingMappings', mappings).ok);
  assert.equal(validateRequestBody(contract.api, 'setHostingMappings',
    { ...mappings, services: [{ ...service, inputs: [{ ...secret, value: 'not-a-reference' }] }] }).ok, false);
  assert.ok(validateResponse(contract.api, 'getHostingMappings', 200, { revision: '"revision-1"', mappings, issues: [] }).ok);
  const writeTool = contract.tools.platfolio_set_hosting_mappings;
  assert.equal(writeTool?.policy.capability, 'apps:write');
  assert.equal(writeTool?.argumentBindings.revision, 'header:If-Match');
});

test('the gate rejects a sitemap reference to a missing operation', () => {
  const sitemap = sources.sitemap.replace('operations: [ getInstallation ]', 'operations: [ missingInstallation ]');
  assert.throws(() => readProductContract({ ...sources, sitemap }), /home references missing operation missingInstallation/);
});

test('the gate rejects a tool mounted in a different installation role', () => {
  const mcp = sources.mcp.replace(
    'operationId: getInstallation\n    installation: both',
    'operationId: getInstallation\n    installation: hub',
  );
  assert.throws(() => readProductContract({ ...sources, mcp }), /platfolio_get_installation policy differs/);
});

test('the gate resolves parameters and rejects an undeclared MCP target', () => {
  const mcp = sources.mcp.replace('cursor: query:cursor', 'cursor: query:unknown');
  assert.throws(() => readProductContract({ ...sources, mcp }), /invalid argument binding for cursor/);
});

test('the product validator applies JSON Schema 2020-12 keywords', () => {
  const api = loadSpec(`
openapi: 3.1.1
jsonSchemaDialect: https://json-schema.org/draft/2020-12/schema
paths:
  /object:
    get:
      operationId: getObject
      responses:
        "200":
          content:
            application/json:
              schema:
                allOf:
                  - type: object
                    properties:
                      safe: { type: string }
                unevaluatedProperties: false
`);
  assert.equal(validateResponse(api, 'getObject', 200, { safe: 'value' }).ok, true);
  assert.equal(validateResponse(api, 'getObject', 200, { safe: 'value', extra: true }).ok, false);
});
