import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HostingTarget } from '@platfolio/contracts';
import { sharedCredentialProvisionerInput } from '../../contracts/src/deployment-dependency.ts';
import type { DependencyPlacement } from '../../contracts/src/deployment-dependency-placement.ts';
import { sharedCredentialDigest } from '../../kernel/src/deployment-dependencies.ts';
import { provisionSharedServiceCredentials } from '../src/hosting/shared-service-credentials.ts';

test('the approved service issues credentials once per environment and Vault retains the exact outputs', async () => {
  const origin = 'https://queues.fixture.test';
  const result = { queue: 'consumer-queue', password: 'provider-generated-test-credential' };
  const token = 'a'.repeat(43);
  const target: HostingTarget = { id: 'consumer', name: 'consumer', teamId: 'team', provider: 'railway', workspaceId: 'workspace' };
  const dependency: DependencyPlacement = {
    id: 'queue', capability: 'job-queue@1', adapterDigest: sharedCredentialDigest,
    credentialOutputs: { queue: 'value', password: 'secret' },
    inputs: [{ service: 'web', input: 'QUEUE', output: 'queue' }, { service: 'web', input: 'PASSWORD', output: 'password' }],
    placement: { mode: 'shared', providerId: 'spoke', serviceId: 'service', contractVersion: '1.0.0',
      requestId: 'request', approvalId: 'approval', local: { origin, deploymentId: 'deployment', publicationId: 'publication',
        credentialProvider: { appId: 'provider', environment: 'production', service: 'api' } } },
  };
  let calls = 0;
  let version = 0;
  let grant: unknown;
  const store = {
    async read() { return { grant, version }; },
    async write(value: object, expected: number) {
      assert.equal(expected, version);
      grant = value;
      version++;
    },
    async authority() { throw new Error('Use the provider app Vault scope'); },
  };
  const vault = { async read(address: unknown, service: string) {
    assert.deepEqual(address, { appId: 'provider', environment: 'production', name: sharedCredentialProvisionerInput });
    assert.equal(service, 'api');
    return token;
  } };
  const keys = new Set<string>();
  const request: typeof fetch = async (url, init) => {
    assert.equal(url, origin + '/.well-known/shared-service-credentials');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + token);
    assert.equal(init?.redirect, 'error');
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.outputs, dependency.credentialOutputs);
    assert.equal(body.capability, 'job-queue@1');
    keys.add(body.bindingId);
    calls++;
    return Response.json({ version: 1, bindingId: body.bindingId, expiresAt: new Date(Date.now() + 3600_000).toISOString(), outputs: result });
  };
  const provision = (environment = 'staging') => provisionSharedServiceCredentials(target, environment, dependency, vault, store, request);
  assert.deepEqual((await provision()).outputs, { ...result, origin });
  assert.ok(!JSON.stringify(grant).includes(token));
  assert.deepEqual((await provision()).outputs, { ...result, origin });
  assert.equal(calls, 1);
  assert.deepEqual((await provision('production')).outputs, { ...result, origin });
  assert.equal(keys.size, 2);
  grant = undefined;
  await assert.rejects(provisionSharedServiceCredentials(target, 'staging', dependency, vault, store, async () =>
    new Response('private upstream error', { status: 403 })), /^Error: The approved service could not issue credentials for this binding\.$/);
  assert.equal(grant, undefined);
  const { local: _, ...remote } = dependency.placement as Extract<DependencyPlacement['placement'], { mode: 'shared' }>;
  await assert.rejects(provisionSharedServiceCredentials(target, 'staging', { ...dependency, placement: remote },
    vault, store, request), /approved running credential provider/);
});
