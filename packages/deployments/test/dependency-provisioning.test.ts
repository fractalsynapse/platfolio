import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTRACT_VERSION, type HostingTarget, type InfraPlan } from '@platfolio/contracts';
import type { DependencyPlacement } from '../../contracts/src/deployment-dependency-placement.ts';
import { withHosting } from '../../kernel/src/hosting.ts';
import { dependencyProvisioning } from '../src/hosting/dependency-provisioning.ts';

test('a reviewed workspace identity dependency uses its exact provider grant and app callback', async () => {
  const origin = 'https://identity.fixture.test';
  const issuer = origin + '/realms/workspace-apps';
  const consumerOrigin = 'https://consumer.fixture.test';
  const digest = 'sha256:' + '1'.repeat(64);
  const manager = { issuer, clientId: 'fixture-manager', clientSecret: 'fixture-client-secret-only' };
  await withHosting({ deploymentDependencies: [{
    moduleDigest: digest,
    dependency: {
      capability: 'oidc@1', modes: ['shared'], outputs: { issuer: 'value' }, providers: ['railway'], callback: true,
      async prepare({ store }) {
        const authority = await store.authority();
        if (!authority) throw new Error('Missing provider authority');
        assert.deepEqual(authority, { ...manager, definitionDigest: digest, consumerOrigin, callbackPaths: ['/auth/callback'] });
        return { outputs: { issuer } };
      },
    },
  }] }, async ({ deploymentDependencies }) => {
    const provision = dependencyProvisioning({
      dependency() {
        return {
          async read() { return { version: 0, grant: undefined }; },
          async write() { throw new Error('Unexpected checkpoint write'); },
          async authority() { throw new Error('A local approval must use the reviewed realm manager'); },
        };
      },
      identity: { async read<T>(kind: string, id: string, environment: string) {
        assert.deepEqual([kind, id, environment], ['state', 'realm-manager-provider', 'staging']);
        return { version: 1, grant: manager as T };
      } },
    }, deploymentDependencies);
    const target: HostingTarget = { id: 'app', name: 'consumer', teamId: 'team', provider: 'railway', workspaceId: 'workspace' };
    const plan: InfraPlan = { provider: 'railway', instanceId: 'app', teamId: 'team', planHash: 'd'.repeat(64),
      contract: CONTRACT_VERSION, manifestRef: { template: 'consumer', version: '1.0.0' },
      environments: [{ name: 'production', services: [{ name: 'web', image: 'fixture/web:1', digest, replicas: 1,
        limits: { cpu: 1, memoryMB: 256 }, env: [], secrets: [] }], domains: [], databases: [], buckets: [] }] };
    const dependency: DependencyPlacement = {
      id: 'sign-in', capability: 'oidc@1', adapterDigest: digest,
      inputs: [{ service: 'web', input: 'OIDC_ISSUER', output: 'issuer' }],
      callback: { definitionDigest: digest, consumerOrigin, paths: ['/auth/callback'] },
      placement: { mode: 'shared', requestId: 'request', providerId: 'spoke', serviceId: 'identity', contractVersion: '1',
        approvalId: 'approval', local: { publicationId: 'publication', deploymentId: 'deployment', origin,
          identityProvider: { appId: 'provider', environment: 'staging' } } },
    };
    const options = { operatorIssuer: origin + '/realms/operators' };
    const prepared = await provision(target, plan, [dependency], options);
    assert.deepEqual([...prepared.values.get('web')!], [['OIDC_ISSUER', issuer]]);
    assert.ok(!JSON.stringify(prepared.plan).includes(manager.clientSecret));
    await assert.rejects(provision(target, plan, [dependency], { operatorIssuer: issuer }), /Missing provider authority/);
  });
});
