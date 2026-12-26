import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { InfraPlan, StateSnapshot } from '@platfolio/contracts';
import type { ReviewedRedeploy } from '../../contracts/src/customer-hosting-commands.ts';
import { dependencyRenewal } from '../src/hosting/dependency-renewal.ts';

for (const { bundled, scoped } of [{ bundled: false, scoped: false }, { bundled: true, scoped: false }, { bundled: true, scoped: true }]) {
  test('renews ' + (bundled ? 'bundled' : 'shared') + ' dependency on the existing pin' +
    (scoped ? ' without restarting unrelated services' : ' and waits for the new deployment'), async () => {
    const app = 'fixture-app';
    const digest = 'sha256:' + 'abcd'.repeat(16);
    const image = 'fixture/image@' + digest;
    const environment = 'staging';
    const services = bundled ? ['app', 'cache', ...(scoped ? ['worker'] : [])] : ['app'];
    const previous = services.map(service => ({ service, digest, deploymentId: service + '-previous' }));
    const snapshot: StateSnapshot = { instanceId: app, projectExternalId: 'fixture-project', capturedAt: new Date().toISOString(),
      domains: [], ceilings: [], services: previous.map(({ service, deploymentId }) => ({
        environment, deploymentId, externalId: service, name: service + '-staging', image, deployedDigest: digest, status: 'live', numReplicas: 1,
      })) };
    const plan = { provider: 'railway', instanceId: app, teamId: 'team', planHash: 'approved-plan',
      environments: [{ name: environment, services: services.map(name => ({ name, digest })) }] } as InfraPlan;
    const placement = { id: 'content', capability: 'cache@1', adapterDigest: digest, renewable: true, inputs: [{ service: 'app', input: 'CONTENT_TOKEN', output: 'token' }],
      placement: bundled ? { mode: 'bundled', service: 'cache' } : { mode: 'shared', requestId: 'request', approvalId: 'approval',
        serviceId: 'storage', providerId: 'provider', contractVersion: '1' } };
    const command = { target: { provider: 'railway', id: app, teamId: 'team', workspaceId: 'workspace', name: 'fixture' },
      previous, plan, environment, dependencyRenewal: { projectId: snapshot.projectExternalId, operationId: randomUUID(),
        placements: [placement], ...(scoped ? { onlyPlacement: true } : {}) } } as ReviewedRedeploy & {
          dependencyRenewal: NonNullable<ReviewedRedeploy['dependencyRenewal']>;
        };
    let version = 0;
    let grant: unknown;
    let completed = 0;
    const restarts: string[] = [];
    const renew = dependencyRenewal({
      dependency() {
        return {
          async read() { return { grant: structuredClone(grant), version }; },
          async write(value, cas) { assert.equal(cas, version++); grant = structuredClone(value); },
          async authority() { throw new Error('unexpected authority read'); },
        };
      },
    }, async (_target, _plan, _placements, options) => {
      assert.equal(options?.renewal, command.dependencyRenewal.operationId);
      return { plan, values: new Map(services.map(service => [service, new Map([['CONTENT_TOKEN', 'fixture-credential']])])),
        prerequisites: bundled ? new Map([['app', new Set(['cache'])]]) : new Map(),
        omittedImages: new Set(), refresh: true, async complete() { completed++; } };
    });
    const driver: Parameters<typeof renew>[0] = {
      async readState() {
        const state = structuredClone(snapshot);
        for (const workload of state.services.filter(row => row.status === 'deploying')) {
          delete workload.deploymentId;
          delete workload.deployedDigest;
        }
        return state;
      },
      async redeploy({ service }, pinnedImage, deployment, _configuration, inputs) {
        const current = snapshot.services.find(row => row.externalId === service)!;
        assert.equal(pinnedImage, image);
        assert.equal(deployment, current.deploymentId);
        assert.deepEqual(inputs, [{ name: 'CONTENT_TOKEN', value: 'fixture-credential' }]);
        restarts.push(service!);
        current.status = 'deploying';
        current.deploymentId = service + '-replacement';
        return { instanceId: app, environment, services: [service!], refused: [], budgetSkipped: [], verified: true,
          configurationDeploymentId: current.deploymentId };
      },
    };
    const authorize = async () => 'ready' as const;
    assert.equal(await renew(driver, { ...command, checkOnly: true }, authorize), 'ready');
    assert.equal(version, 0);
    assert.equal(await renew(driver, command, authorize), 'pending');
    const first = bundled ? 'cache' : 'app';
    assert.deepEqual(restarts, [first]);
    assert.equal(await renew(driver, command, authorize), 'pending');
    assert.deepEqual(restarts, [first]);
    snapshot.services.find(row => row.externalId === first)!.status = 'live';
    if (bundled) {
      assert.equal(await renew(driver, command, authorize), 'pending');
      assert.deepEqual(restarts, ['cache', 'app']);
      snapshot.services.find(row => row.externalId === 'app')!.status = 'live';
    }
    assert.equal(await renew(driver, command, authorize), 'submitted');
    assert.equal(completed, 1);
    if (scoped) assert.equal(snapshot.services.find(({ externalId }) => externalId === 'worker')?.deploymentId, 'worker-previous');
    assert.equal(await renew(driver, command, authorize), 'submitted');
    assert.equal(completed, 1);
    snapshot.services[0]!.deploymentId = 'unreviewed-deployment';
    assert.equal(await renew(driver, command, authorize), 'stale');
    assert.equal(restarts.length, scoped ? services.length - 1 : services.length);
  });
}
