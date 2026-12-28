import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { r2Input } from '../../../packages/contracts/src/app-provider-integrations.ts';
import type { HostingTarget } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import type { InfraPlan } from '../../../packages/contracts/src/infra.ts';
import cloudflare from '../../../integrations/cloudflare/src/index.ts';
import { bucketValue, checkedR2 } from '../src/app-integration-hosting.ts';

const scope = { teamId: 'app-team', appId: randomUUID(), environment: 'staging' as const };
const bundleDigest = 'sha256:' + 'b'.repeat(64);
const digest = 'sha256:' + 'a'.repeat(64);
const image = 'registry.example.test/platfolio-fixtures/site@' + digest;
const target: HostingTarget = { id: scope.appId, teamId: scope.teamId, provider: 'railway', name: 'site', workspaceId: 'fixture' };
function plan(provider: string, secrets: InfraPlan['environments'][number]['services'][number]['secrets'] = []): InfraPlan {
  return { instanceId: scope.appId, teamId: scope.teamId, provider, contract: '1.0.0', planHash: 'a'.repeat(64),
    manifestRef: { template: 'site', version: '1.0.0' }, environments: [{ name: scope.environment, buckets: [], databases: [],
      domains: [], services: [{ name: 'site', image, digest, secrets, replicas: 1, limits: { cpu: 1, memoryMB: 128 }, env: [] }] }] };
}

test('R2 brokers signed readback and confines grant values to the reviewed app, environment and container', async () => {
  const grant = { ...scope, service: 'site', bucket: 'staging-assets', accountId: 'a'.repeat(32), credentialRef: 'app-r2',
    accessKeyId: '1'.repeat(32), secretAccessKey: '2'.repeat(64) };
  let reads = 0;
  let version = 1;
  const worker = { team: scope.teamId, bao: { async readR2Grant(input: typeof scope) {
    reads++;
    assert.deepEqual(input, scope);
    return { grant, version };
  } } };
  const providerPlan = plan('railway', Object.keys(r2Input).map(name => ({ name, source: 'customer-held' })));
  let requests = 0;
  const request: typeof fetch = async (url, init) => {
    requests++;
    assert.equal(String(url), 'https://' + grant.accountId + '.r2.cloudflarestorage.com/staging-assets');
    assert.equal(init?.method, 'HEAD');
    assert.equal(init?.redirect, 'error');
    const signature = new Headers(init?.headers).get('authorization');
    assert.match(signature ?? '', /^AWS4-HMAC-SHA256 Credential=[a-f0-9]{32}\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify(init), new RegExp(grant.secretAccessKey));
    return new Response(null, { status: 200 });
  };
  const binding = cloudflare()['object-storage'];
  const verified = await checkedR2(worker, binding, bundleDigest, target, providerPlan, request);
  assert.ok(verified);
  assert.equal(bucketValue(verified, scope, 'site', 'R2_SECRET_ACCESS_KEY'), grant.secretAccessKey);
  assert.equal(bucketValue(verified, scope, 'different-container', 'R2_SECRET_ACCESS_KEY'), undefined);
  assert.equal(bucketValue(verified, { ...scope, environment: 'production' }, 'site', 'R2_SECRET_ACCESS_KEY'), undefined);
  assert.doesNotMatch(JSON.stringify(verified.evidence), new RegExp(grant.secretAccessKey));
  const approved = { ...target, appIntegrations: { r2: verified.evidence } };
  const wrongApp = { ...approved, id: randomUUID() };
  assert.equal(await checkedR2(worker, binding, bundleDigest, wrongApp, providerPlan, request), undefined);
  assert.equal(reads, 1);
  version++;
  assert.equal(await checkedR2(worker, binding, bundleDigest, approved, providerPlan, request), undefined);
  assert.equal(await checkedR2(worker, binding, 'sha256:' + 'c'.repeat(64), approved, providerPlan, request), undefined);
  assert.equal(requests, 1);
});

test('the fleet seals only the reviewed version of an R2 grant for its authorized service', async () => {
  const { createServiceRelayKey, openServiceBindingCredential } =
    await import('../../../packages/contracts/src/service-relay-crypto.ts');
  const { registerHosting } = await import('../src/commands/hosting.ts');
  const { installationCommands } = await import('../src/commands.ts');
  const recipient = await createServiceRelayKey();
  const association = { ...scope, service: 'site', bucket: 'staging-assets', accountId: 'a'.repeat(32),
    credentialRef: 'app-r2', accessKeyId: 'b'.repeat(32), secretAccessKey: 'c'.repeat(64) };
  const evidence = { bucket: association.bucket, service: association.service, bundleDigest,
    endpoint: 'https://' + association.accountId + '.r2.cloudflarestorage.com', vaultRevision: 3 };
  const commands = installationCommands();
  commands.register(on => registerHosting(on, { team: scope.teamId, bao: {
    async readR2Grant(address: typeof scope) {
      assert.deepEqual(address, scope);
      return { grant: association, version: 3 };
    },
    appSecrets: { async read() { assert.fail('The fixture references only the reviewed bucket grant'); } },
  } } as never, undefined as never));
  const ref = 'input-' + 'd'.repeat(64);
  const body = { ...scope, assignmentId: randomUUID(), operationId: randomUUID(), placementId: randomUUID(), servicePlanDigest: digest,
    expiresAt: new Date(Date.now() + 60_000).toISOString(), ephemeralPublicKey: recipient.public.publicKey,
    inputs: [{ ref, service: association.service, variable: 'R2_SECRET_ACCESS_KEY' }], r2: evidence };
  async function dispatch(input: typeof body) {
    let status: number | undefined;
    let value: unknown;
    await commands.dispatch({ action: 'hosting-fleet-sealed-inputs', body: input }, (code, result) => {
      status = code;
      value = result;
    });
    return { status, value };
  }
  assert.equal((await dispatch({ ...body, r2: { ...evidence, vaultRevision: 4 } })).status, 422);
  assert.equal((await dispatch({ ...body, inputs: [{ ...body.inputs[0]!, service: 'wrong-service' }] })).status, 422);
  const sealed = await dispatch(body);
  assert.equal(sealed.status, 200);
  assert.ok(!JSON.stringify(sealed).includes(association.secretAccessKey));
  const opened = await openServiceBindingCredential((sealed.value as { sealedInputs: string }).sealedInputs, recipient) as
    { assignmentId: string; values: Record<string, string> };
  assert.deepEqual(opened.values, { [ref]: association.secretAccessKey });
  assert.equal(opened.assignmentId, body.assignmentId);
});

test('the fleet seals a Vault-managed PostgreSQL password only for the reviewed database service', async () => {
  const { createServiceRelayKey, openServiceBindingCredential } =
    await import('../../../packages/contracts/src/service-relay-crypto.ts');
  const { registerHosting } = await import('../src/commands/hosting.ts');
  const { installationCommands } = await import('../src/commands.ts');
  const recipient = await createServiceRelayKey();
  const commands = installationCommands();
  const database = 'keycloak-db';
  const password = 'fixture-managed-postgres-password';
  let requests = 0;
  commands.register(on => registerHosting(on, { team: scope.teamId, bao: {
    async fleetPostgresPassword(address: { appId: string; environment: string; id: string }) {
      requests++;
      assert.deepEqual(address, { appId: scope.appId, environment: scope.environment, id: database });
      return password;
    },
    appSecrets: { async read(_address: unknown, service: string) { assert.equal(service, 'keycloak'); } },
  } } as never, undefined as never));
  const ref = 'input-' + 'a'.repeat(64);
  const body = { ...scope, assignmentId: randomUUID(), operationId: randomUUID(), placementId: randomUUID(), servicePlanDigest: digest,
    expiresAt: new Date(Date.now() + 60_000).toISOString(), ephemeralPublicKey: recipient.public.publicKey, managedPostgres: database,
    inputs: [{ ref, service: database, variable: 'POSTGRES_PASSWORD' },
      { ref: 'input-' + 'b'.repeat(64), service: 'keycloak', variable: 'KC_BOOTSTRAP_ADMIN_PASSWORD', required: false as const }] };
  async function dispatch(input: typeof body) {
    let status: number | undefined;
    let value: unknown;
    await commands.dispatch({ action: 'hosting-fleet-sealed-inputs', body: input }, (code, result) => { status = code; value = result; });
    return { status, value };
  }
  assert.equal((await dispatch({ ...body, managedPostgres: 'another-db' })).status, 422);
  assert.equal((await dispatch({ ...body, teamId: 'another-team' })).status, 404);
  assert.equal(requests, 0);
  const sealed = await dispatch(body);
  assert.equal(sealed.status, 200);
  assert.ok(!JSON.stringify(sealed).includes(password));
  const opened = await openServiceBindingCredential((sealed.value as { sealedInputs: string }).sealedInputs, recipient) as
    { values: Record<string, string> };
  assert.deepEqual(opened.values, { [ref]: password });
  assert.equal(requests, 1);
});
