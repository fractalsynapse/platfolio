import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { physicalServiceName, samplePlan, type StateSnapshot } from '@platfolio/contracts';
import { sharedCredentialProvisionerInput } from '../../contracts/src/deployment-dependency.ts';
import { AppDeploymentRecordSchema, queuedAppDeployment } from '../../contracts/src/app-deployment.ts';
import { deploymentEvidence, deploymentObservation } from '../src/deployment-evidence.ts';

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

test('deployment evidence admits only a running managed database in the reviewed environment', () => {
  const { plan, snapshot, environment } = fixture();
  environment.databases = [{ name: 'app-db', kind: 'postgres' }];
  const managed = { name: physicalServiceName('app-db', environment.name), environment: environment.name,
    externalId: 'fixture-database', status: 'live' as const, image: 'postgres:17', numReplicas: 1 };
  const withDatabase = (...services: StateSnapshot['services']) => deploymentObservation(plan, { ...snapshot, services: [...snapshot.services, ...services] });
  const observation = withDatabase(managed, { ...managed, environment: 'staging', externalId: 'fixture-staging-database' });
  assert.deepEqual(observation?.managedDatabases, [{ name: 'app-db', kind: 'postgres', instanceId: 'fixture-database', observedAt: snapshot.capturedAt }]);
  assert.equal(observation?.observed.length, 1);
  const intent = { id: randomUUID(), appId: randomUUID(), teamId: plan.teamId, actorId: 'owner', environment: environment.name,
    createdAt: snapshot.capturedAt, action: 'deploy' as const, approvalId: randomUUID(), mappingRevision: 'reviewed' };
  const saved = AppDeploymentRecordSchema.parse(JSON.parse(JSON.stringify({ ...queuedAppDeployment(intent), ...observation, state: 'succeeded' })));
  assert.deepEqual(saved.managedDatabases, observation?.managedDatabases);
  assert.doesNotMatch(JSON.stringify(deploymentEvidence(saved)), /fixture-database/);
  for (const candidate of [{ ...managed, numReplicas: 0 }, { ...managed, status: 'failed' as const },
    { ...managed, name: 'another-database' }, { ...managed, environment: 'staging' }]) {
    assert.equal(withDatabase(candidate)?.managedDatabases, undefined);
  }
  assert.equal(withDatabase(managed, { ...managed, externalId: 'fixture-other-database' })?.managedDatabases, undefined);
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

test('Server HTTPS and managed database evidence survive durable serialization', () => {
  const { plan, snapshot, environment, primary } = fixture();
  plan.provider = 'server';
  const service = environment.services[0]!;
  snapshot.services[0]!.name = service.name;
  snapshot.domains = [{ ...primary, targetService: service.name, host: 'site.example.test' }];
  environment.databases = [{ name: 'app-db', kind: 'postgres' }];
  assert.equal(deploymentObservation(plan, snapshot), undefined);
  snapshot.services.push({ name: 'app-db', environment: environment.name, externalId: 'fixture-fleet/app-db',
    status: 'live', image: 'postgres:17', numReplicas: 1 });
  const observed = deploymentObservation(plan, snapshot);
  assert.ok(observed);
  const intent = { id: randomUUID(), appId: randomUUID(), teamId: plan.teamId, actorId: 'owner', environment: environment.name,
    createdAt: snapshot.capturedAt, action: 'deploy' as const, approvalId: randomUUID(), mappingRevision: 'reviewed' };
  const saved = AppDeploymentRecordSchema.parse(JSON.parse(JSON.stringify({ ...queuedAppDeployment(intent), ...observed, state: 'succeeded' })));
  assert.equal(saved.serverHostname, 'site.example.test');
  assert.equal(saved.providerHostname, undefined);
  assert.deepEqual(saved.managedDatabases, [{
    name: 'app-db', kind: 'postgres', instanceId: 'fixture-fleet/app-db', observedAt: snapshot.capturedAt,
  }]);
  assert.equal(deploymentObservation(plan, { ...snapshot, domains: [] }), undefined);
});

test('a credential provider is recorded only with a verified public service', () => {
  const { plan, snapshot, environment } = fixture();
  assert.equal(deploymentObservation(plan, snapshot)?.providerIssuesCredentials, undefined);
  environment.services[0]!.secrets.push({ name: sharedCredentialProvisionerInput, source: 'customer-held' });
  const observed = deploymentObservation(plan, snapshot);
  assert.equal(observed?.providerIssuesCredentials, true);
  assert.equal(observed?.providerService, environment.services[0]!.name);
  assert.equal(deploymentObservation(plan, { ...snapshot, domains: [] })?.providerIssuesCredentials, undefined);
});
