import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { r2Input, type AppIntegrationEvidence } from '../../../packages/contracts/src/app-provider-integrations.ts';
import type { HostingTarget } from '../../../packages/contracts/src/customer-hosting-commands.ts';
import type { InfraPlan, StateSnapshot } from '../../../packages/contracts/src/infra.ts';
import cloudflare from '../../../integrations/cloudflare/src/index.ts';
import server from '../../../integrations/server/src/index.ts';
import { bucketValue, checkedR2, serverAppOperation } from '../src/app-integration-hosting.ts';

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

test('Server prepares the exact pinned Compose project and returns only verified images from the authorized host', async () => {
  const project = 'pf-' + createHash('sha256').update(JSON.stringify([scope.teamId, scope.appId, scope.environment])).digest('hex').slice(0, 32);
  const connection = { host: 'compose.example.test', port: 22, user: 'platfolio',
    hostKeyFingerprint: 'SHA256:' + 'a'.repeat(43), credentialRef: 'server-key' };
  const grant = { teamId: scope.teamId, label: 'Staging server', targetId: 'fixture', connection, privateKey: 'fixture-key'.repeat(8) };
  let placementVersion = 1;
  const worker = { team: scope.teamId, bao: {
    async readServerGrant() { return { grant, version: 1 }; },
    async readServerPlacement() { return { grant: { ...scope, project, targetId: grant.targetId }, version: placementVersion }; },
    appSecrets: {
      async read() { return 'scoped-fixture-value'; },
      async save() { assert.fail('hosting must never write the Vault grant'); },
    },
  } };
  const calls: string[] = [];
  const binding: ReturnType<typeof server>['hosting'] = {
    ...server().hosting,
    openSshServerRunner(options) {
      return {
        async hostKey() { return connection.hostKeyFingerprint; },
        async invoke(selected, action, pin, payload) {
          assert.ok('key' in options);
          assert.equal(await options.key(selected), grant.privateKey);
          assert.equal(pin.project, project);
          assert.deepEqual(pin.images, [image]);
          assert.equal(pin.planDigest, 'sha256:' + createHash('sha256').update(JSON.stringify(payload?.compose)).digest('hex'));
          assert.equal(Object.values(payload!.secrets)[0], ['deploy', 'rollback', 'redeploy'].includes(action) ? 'scoped-fixture-value' : 'unused-readback');
          calls.push(action);
          return { ...pin, state: 'healthy', services: [{ name: 'site', image, containerId: 'b'.repeat(64) }] };
        },
      };
    },
  };
  const recipe = plan('server', [{ name: 'APP_SECRET', source: 'customer-held' }]);
  const app = { ...target, provider: 'server' };
  async function perform(mode: 'preview' | 'apply' | 'observe' | 'rollback', selected: HostingTarget = app) {
    let result: { status: number; data: unknown } | undefined;
    await serverAppOperation(worker, binding, bundleDigest, { target: selected, plan: recipe, mode, adapter: 'server' },
      (status, data) => { result = { status, data }; });
    assert.ok(result);
    return result;
  }
  const preview = await perform('preview');
  assert.equal(preview.status, 200);
  assert.doesNotMatch(JSON.stringify(preview.data), /scoped-fixture-value|fixture-key/);
  const approved = { ...app, appIntegrations: preview.data as AppIntegrationEvidence, serverOperation: { id: randomUUID() } };
  const applied = await perform('apply', approved);
  assert.equal(applied.status, 200);
  assert.equal((applied.data as StateSnapshot).services[0]?.deployedDigest, digest);
  assert.equal((await perform('observe', approved)).status, 200);
  assert.equal((await perform('rollback', approved)).status, 200);
  assert.equal((await perform('apply', { ...approved, id: randomUUID() })).status, 404);
  placementVersion++;
  assert.equal((await perform('apply', approved)).status, 409);
  assert.deepEqual(calls, ['preview', 'deploy', 'status', 'rollback']);
});
