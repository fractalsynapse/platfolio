import assert from 'node:assert/strict';
import { test } from 'node:test';
import { physicalServiceName, samplePlan, type StateSnapshot } from '@platfolio/contracts';
import { deploymentObservation } from '../src/deployment-evidence.ts';

function fixture() {
  const plan = samplePlan({ provider: 'railway' });
  const environment = plan.environments[0]!;
  plan.environments = [environment];
  const service = environment.services[0]!;
  const physical = physicalServiceName(service.name, environment.name);
  const snapshot: StateSnapshot = { instanceId: plan.instanceId, projectExternalId: 'fixture-project',
    capturedAt: '2026-12-07T00:00:00Z', ceilings: [], services: [
      { name: physical, environment: environment.name, externalId: 'fixture-web', status: 'live', image: service.image,
        deploymentId: 'fixture-release', deployedDigest: service.digest, numReplicas: 1 },
      { name: physical, environment: 'staging', externalId: 'fixture-staging', status: 'live', image: service.image,
        deploymentId: 'fixture-staging-release', deployedDigest: service.digest, numReplicas: 1 },
    ], domains: [
      { host: 'api-staging.up.railway.app', dnsStatus: 'verified', certificateStatus: 'issued', targetService: physical, environment: 'staging' },
      { host: 'api-production.up.railway.app', dnsStatus: 'verified', certificateStatus: 'issued', targetService: physical, environment: environment.name },
    ] };
  return { plan, snapshot, environment, primary: snapshot.domains[1]! };
}

test('deployment evidence selects the issued address in its own environment', () => {
  const { plan, snapshot } = fixture();
  const record = deploymentObservation(plan, snapshot);
  assert.equal(record?.providerHostname, 'api-production.up.railway.app');
  assert.equal(record?.observed[0]?.deploymentId, 'fixture-release');
  assert.equal(deploymentObservation(plan, { ...snapshot, instanceId: 'another-app' }), undefined);
  snapshot.services[0]!.deployedDigest = `sha256:${'b'.repeat(64)}`;
  assert.equal(deploymentObservation(plan, snapshot), undefined);
});

test('deployment evidence records placement only for the approved workspace', () => {
  const { plan, snapshot } = fixture();
  snapshot.placement = { workspaceId: 'workspace-a', workspaceName: 'Workspace A', projectName: 'App project' };
  assert.deepEqual(deploymentObservation(plan, snapshot, 'workspace-a')?.placement, snapshot.placement);
  assert.equal(deploymentObservation(plan, snapshot, 'different-workspace')?.placement, undefined);
  assert.equal(deploymentObservation(plan, snapshot)?.placement, undefined);
});

test('private, pending, unrelated and ambiguous addresses do not become app links', () => {
  const { plan, snapshot, environment, primary } = fixture();
  for (const candidate of [
    { ...primary, dnsStatus: 'pending' as const },
    { ...primary, certificateStatus: 'pending' as const },
    { ...primary, host: 'api-production.private.example' },
    { ...primary, targetService: 'unrelated-production' },
    { ...primary, environment: 'staging' },
  ]) {
    const record = deploymentObservation(plan, { ...snapshot, domains: [snapshot.domains[0]!, candidate] });
    assert.ok(record?.observed.length);
    assert.equal(record.providerHostname, undefined);
  }
  const conflicting = { ...primary, environment: 'staging' };
  assert.equal(deploymentObservation(plan, { ...snapshot, domains: [...snapshot.domains, conflicting] })?.providerHostname, undefined);
  environment.domains = [];
  assert.equal(deploymentObservation(plan, snapshot)?.providerHostname, undefined);
});
