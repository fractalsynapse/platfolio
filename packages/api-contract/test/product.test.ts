import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadSpec, validateAgainst, validateRequestBody, validateResponse } from '../src/index.ts';
import { readProductContract } from '../src/product.ts';

const read = (file: string) => readFileSync(new URL(`../../../design/${file}.yaml`, import.meta.url), 'utf8');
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

test('configuration-only deployment reviews require the exact saved setting, service, deployment and pin', () => {
  const contract = readProductContract(sources);
  const tool = contract.tools.platfolio_plan_deployment;
  assert.equal(tool?.operationId, 'planEnvironmentChange');
  assert.equal(tool?.policy.effect, 'preview');
  const expectedAppliedDigest = 'sha256:' + 'a'.repeat(64);
  const input = { action: 'apply_configuration', configurationName: 'UI_BRAND', service: 'web',
    expectedAppliedDigest, previousDeploymentId: 'deployment-1' };
  const validate = (body: unknown) => validateRequestBody(contract.api, 'planEnvironmentChange', body).ok;
  assert.ok(validate(input));
  assert.ok(validate({ action: 'redeploy', service: 'web', expectedAppliedDigest }));
  for (const field of ['configurationName', 'service', 'expectedAppliedDigest', 'previousDeploymentId'] as const) {
    const incomplete: Partial<typeof input> = { ...input };
    delete incomplete[field];
    assert.equal(validate(incomplete), false, field);
  }
  assert.equal(validate({ ...input, value: 'Unreviewed input' }), false);
  assert.equal(validate({ ...input, candidateReleaseId: 'release-1' }), false);
  assert.equal(validate({ ...input, action: 'redeploy' }), false);
});

test('service memory is a reviewed same-deployment redeploy input', () => {
  const contract = readProductContract(sources);
  const args = { teamId: 'team-1', appId: 'app-1', environment: 'production', requestKey: 'resize-service-review' };
  const input = { action: 'redeploy', previousDeploymentId: 'deployment-1', service: 'web', memoryMiB: 1536 };
  assert.ok(validateRequestBody(contract.api, 'planEnvironmentChange', input).ok);
  assert.ok(validateAgainst(contract.api, contract.tools.platfolio_plan_deployment!.inputSchema, { ...args, input }).ok);
  for (const invalid of [{ ...input, memoryMiB: 0 }, { ...input, previousDeploymentId: undefined },
    { ...input, action: 'deploy' }, { ...input, renewDependencyId: 'identity' }]) {
    assert.equal(validateRequestBody(contract.api, 'planEnvironmentChange', Object.fromEntries(
      Object.entries(invalid).filter(([, value]) => value !== undefined))).ok, false);
  }
});

test('invitation recipients and combined workspace approval are browser deployment inputs', () => {
  const contract = readProductContract(sources);
  const tool = contract.tools.platfolio_plan_deployment!;
  const args = { teamId: 'team-1', appId: 'app-1', environment: 'production', requestKey: 'deployment-review-fixture' };
  const validate = (input: object) => validateAgainst(contract.api, tool.inputSchema, { ...args, input }).ok;
  assert.ok(validate({ action: 'deploy' }));
  for (const effects of [{ firstAdministrator: 'admin@example.test' }, { approveWorkspaceRequests: ['request-1'] }]) {
    const input = { action: 'deploy', ...effects };
    assert.ok(validateRequestBody(contract.api, 'planEnvironmentChange', input).ok);
    assert.equal(validate(input), false);
  }
  assert.ok(Object.values(contract.tools).every(({ operationId }) =>
    !['getAppReviewRecipient', 'getAppRecoveryDelegation', 'setAppRecoveryDelegation'].includes(operationId)));
});

test('only the spoke accepts a deployment grant for worker processing reports', () => {
  const contract = readProductContract(sources);
  const name = 'recordWorkerProcessingReport';
  const operation = contract.operations.get(name);
  assert.equal(operation?.installation, 'spoke');
  assert.equal(operation?.method, 'PUT');
  assert.deepEqual(operation?.security, ['WorkerReportGrant']);
  assert.equal(operation?.policy.actor, 'worker');
  assert.ok(Object.values(contract.tools).every(({ operationId }) => operationId !== name));

  const report = { observedAt: '2026-12-07T12:30:00Z', ready: true, completedJobs: 0 };
  assert.ok(validateRequestBody(contract.api, name, report).ok);
  for (const bad of [{ ...report, appId: 'another-app' }, { ...report, completedJobs: -1 },
    { ...report, completedJobs: 1.5 }, { ...report, observedAt: 'yesterday' }]) {
    assert.equal(validateRequestBody(contract.api, name, bad).ok, false);
  }
  const env = { name: 'staging', state: 'healthy', evidence: [],
    workerProcessing: [{ service: 'queue', freshness: 'current', report }] };
  assert.ok(validateResponse(contract.api, 'getEnvironment', 200, env).ok);
  const tool = contract.tools.platfolio_get_environment;
  assert.equal(tool?.operationId, 'getEnvironment');
  assert.match(JSON.stringify(tool?.outputSchema), /workerProcessing/);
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
