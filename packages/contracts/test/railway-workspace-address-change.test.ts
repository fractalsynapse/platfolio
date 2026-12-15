import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { InstallationService } from '../src/railway-installation-inventory.ts';
import { setWorkspaceRuntimeAddress } from '../src/railway-workspace-address-change.ts';

test('an unverified API hostname restores the preceding origin on exactly the pinned services', async () => {
  const ingress = 'https://platfolio-fractalsynapse-api-production.up.railway.app';
  const custom = 'https://api.example.test';
  const pin = 'fixture.invalid/app@sha256:' + 'a'.repeat(64);
  const service = (serviceId: string): InstallationService => ({
    serviceId, serviceName: serviceId, source: { image: pin },
    latestDeployment: { id: serviceId + '-current', status: 'SUCCESS' }, activeDeployments: [],
    domains: { serviceDomains: [], customDomains: [] },
  });
  const placement = { api: service('api'), site: service('site'), worker: service('worker') };
  const writes: { serviceId: string; variables: Record<string, string> }[] = [];
  const deployed: string[] = [];
  let writesApproved = 0;
  const attempt = setWorkspaceRuntimeAddress({
    access: {
      credential: { kind: 'workspace', token: 'fixture-grant' },
      transport: {
        async graphql<T>({ operation, variables }: { operation: string; variables?: Record<string, unknown> }) {
          const args = (variables?.input ?? variables) as {
            projectId?: string; serviceId: string; environmentId: string; variables: Record<string, string>;
          };
          assert.equal(args.environmentId, 'prod');
          if (operation === 'variableCollectionUpsert') {
            assert.equal(args.projectId, 'owned-project');
            writes.push({ serviceId: args.serviceId, variables: args.variables });
            return { variableCollectionUpsert: true } as T;
          }
          assert.equal(operation, 'serviceInstanceDeploy');
          deployed.push(args.serviceId);
          return { serviceInstanceDeploy: true } as T;
        },
      },
    },
    projectId: 'owned-project', environmentId: 'prod', service: 'api', origin: custom, ingress,
    previousOrigin: ingress, placement, readCurrent: async () => Object.values(placement),
    beforeWrite: async () => { writesApproved++; }, sleep: async () => undefined,
    wait: async (_access, projectId, scope, previous, image) => {
      assert.equal(projectId, 'owned-project');
      assert.equal(previous, scope.serviceId + '-current');
      assert.equal(image, pin);
    },
    verify: async (role, provider, origin) => {
      assert.equal(role, 'api');
      assert.equal(provider, ingress);
      return origin === ingress;
    },
  });
  await assert.rejects(attempt, /did not verify its new address/);
  assert.deepEqual(deployed, ['api', 'site', 'worker', 'api', 'site', 'worker']);
  assert.equal(writesApproved, 12);
  assert.deepEqual(writes.map(({ serviceId, variables }) => [serviceId, Object.values(variables)[0]?.split('/api/v1/')[0]]),
    [['api', custom], ['site', custom], ['worker', custom], ['api', ingress], ['site', ingress], ['worker', ingress]]);
});

test('Identity activation stops before changing Railway when the installed API cannot preserve owner bindings', async () => {
  const origin = 'https://identity.example.test';
  const ingress = 'https://private-idp.up.railway.app';
  const placement = Object.fromEntries(['api', 'site', 'identity'].map((serviceId) => [
    serviceId, {
      serviceId, serviceName: serviceId, source: { image: 'fixture.invalid/app@sha256:' + 'a'.repeat(64) },
      latestDeployment: { id: serviceId + '-current', status: 'SUCCESS' }, activeDeployments: [],
      domains: { serviceDomains: [{ domain: 'private-' + serviceId + '.up.railway.app', targetPort: 8080 }], customDomains: [] },
    },
  ]));
  const api = 'https://private-api.up.railway.app';
  await assert.rejects(setWorkspaceRuntimeAddress({
    access: { credential: { kind: 'workspace', token: 'fixture-grant' }, transport: {
      async graphql() { assert.fail('the installation must not be changed'); },
    } },
    projectId: 'owned-project', environmentId: 'prod', service: 'identity', origin, ingress,
    previousOrigin: ingress, placement,
    readCurrent: async () => assert.fail('the installation must not be changed'),
    beforeWrite: async () => assert.fail('the installation must not be changed'),
    sleep: async () => undefined,
    wait: async () => assert.fail('no service should redeploy'),
    verify: async (...args) => {
      assert.deepEqual(args, ['api', api, api, undefined, { support: true }]);
      return false;
    },
  }), /Update the private workspace before changing its sign-in address/);
});
