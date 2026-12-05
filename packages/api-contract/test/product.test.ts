import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadSpec, validateResponse } from '../src/index.ts';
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
