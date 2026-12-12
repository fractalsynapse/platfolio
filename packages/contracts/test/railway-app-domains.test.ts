import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appDomainReadinessProbe, observeRailwayAppDomains } from '../src/railway-app-domains.ts';
import { AppDomainCommandSchema } from '../src/app-domain.ts';
import { railwayServiceDomains, type RailwayCustomDomain } from '../src/railway-domains.ts';
import { RailwayInfraProvider, samplePlan } from '../src/index.ts';
import { RailwayMock } from './railway-mock.ts';

test('a domain read reuses one Railway placement snapshot while a write rejects a stale deployment', async () => {
  const railway = new RailwayMock();
  const plan = samplePlan();
  const production = plan.environments[0]!;
  const [api] = production.services;
  const hostname = 'starter-web.example.test';
  plan.environments = [{ ...production, services: [{ ...api!, secrets: [] }], databases: [], buckets: [],
    domains: [{ ...production.domains[0]!, host: 'fixture.up.railway.app' }, { ...production.domains[0]!, host: hostname }] }];
  const provider = new RailwayInfraProvider({
    credentials: railway, transport: railway, workspaceId: 'ws-1',
    project: { instanceId: plan.instanceId, name: 'starter-web' },
    pollIntervalMs: 1, sleep: async () => {},
  });
  const applied = await provider.applyPlan(plan);
  assert.ok(applied.verified, JSON.stringify(applied.failures));
  const projectId = (await provider.readState(plan.instanceId)).projectExternalId;
  const target = { projectId, environment: 'production' as const,
    service: { service: 'api', digest: api!.digest!, deploymentId: 'older-deployment', port: 3000 } };
  const start = railway.operations.length;
  const observed = await provider.appDomains(plan.instanceId, { ...target, command: { action: 'list' } });
  assert.equal(observed?.outcome, 'observed');
  assert.equal(observed?.activeDeploymentId, [...railway.instances.values()][0]?.deploymentId);
  assert.equal(observed?.domains[0]?.host, hostname);
  assert.equal(observed?.domains[0]?.endpoint, 'pending');
  const reads = railway.operations.slice(start);
  assert.equal(reads.filter((op) => op.startsWith('environment.serviceInstances:')).length, 1);
  assert.equal(reads.some((op) => op.startsWith('app custom domain status:')), false);
  const refused = await provider.appDomains(plan.instanceId, { ...target, command: { action: 'attach', hostname } });
  assert.equal(refused?.outcome, 'changed');
});

test('app domains distinguish DNS, TLS, and app checks and reconcile a lost attach response', async () => {
  const domain = 'starter-web.example.test';
  const ingress = 'fixture.up.railway.app';
  const rows: RailwayCustomDomain[] = [];
  let matches = true;
  let attaches = 0;
  const other: RailwayCustomDomain = { id: 'other', domain: 'other.example.test' };
  const driver = railwayServiceDomains({
    credential: { kind: 'project', token: 'fixture' },
    transport: {
      async graphql<T>({ operation, variables }: Parameters<Parameters<typeof railwayServiceDomains>[0]['transport']['graphql']>[0]) {
        switch (operation) {
          case 'app custom domain status':
            return { environment: { serviceInstances: { edges: [
              { node: { serviceId: 'other', domains: { customDomains: [other] } } },
              { node: { serviceId: 'web', domains: { customDomains: rows } } },
            ] } } } as T;
          case 'attach app custom domain':
            assert.deepEqual(variables?.input, { projectId: 'project', environmentId: 'environment', serviceId: 'web', domain, targetPort: 8080 });
            attaches++;
            rows.push({ id: 'domain', domain, status: { verified: false } });
            throw new Error('Railway accepted the hostname before the transport disconnected');
          case 'detach app custom domain':
            assert.equal(variables?.id, 'domain');
            rows.pop();
            return { customDomainDelete: true } as T;
          default: assert.fail(`Unexpected provider request ${operation}`);
        }
      },
    },
  }, { projectId: 'project', environmentId: 'environment', serviceId: 'web' }, 'app');
  let probes = 0;
  let passing = true;
  const check = async (command: Parameters<typeof observeRailwayAppDomains>[1]) =>
    observeRailwayAppDomains(driver, command, 8080, ingress, async () => matches, appDomainReadinessProbe('/api/v1/ready', async (address, host, path) => {
      assert.equal(address, ingress);
      assert.equal(host, domain);
      assert.equal(path, '/api/v1/ready');
      probes++;
      return passing;
    }), 'issued');
  matches = false;
  assert.equal((await check({ action: 'attach', hostname: domain })).outcome, 'changed');
  matches = true;
  assert.equal((await check({ action: 'attach', hostname: domain })).domains[0]?.endpoint, 'pending');
  assert.equal((await check({ action: 'attach', hostname: domain })).domains[0]?.endpoint, 'pending');
  assert.equal(attaches, 1);
  rows[0]!.status = { verified: true, certificateStatus: 'CERTIFICATE_STATUS_TYPE_VALIDATING_OWNERSHIP' };
  assert.equal((await check({ action: 'list' })).domains[0]?.endpoint, 'pending');
  assert.equal(probes, 0);
  rows[0]!.status.certificateStatus = 'CERTIFICATE_STATUS_TYPE_VALID';
  matches = false;
  assert.equal((await check({ action: 'list' })).domains[0]?.endpoint, 'pending');
  assert.equal(probes, 0);
  matches = true;
  passing = false;
  assert.equal((await check({ action: 'list' })).domains[0]?.endpoint, 'failed');
  passing = true;
  assert.equal((await check({ action: 'list' })).domains[0]?.endpoint, 'verified');
  assert.equal(probes, 2);
  assert.equal((await check({ action: 'detach', hostname: domain, domainId: other.id! })).outcome, 'unconfirmed');
  assert.deepEqual((await check({ action: 'detach', hostname: domain, domainId: 'domain' })).domains, []);
  const readiness = AppDomainCommandSchema.parse({ action: 'health', path: '/healthz?detail=ready' });
  assert.equal(AppDomainCommandSchema.safeParse({ action: 'health', path: '//other.example.test/healthz' }).success, false);
  const probe = async (address: string, host: string, path?: string) => {
    assert.deepEqual([address, host, path], [ingress, ingress, '/healthz?detail=ready']);
    probes++;
    return false;
  };
  const pending = await observeRailwayAppDomains(driver, readiness, 8080, ingress, async () => true, probe, 'pending');
  assert.equal(pending.outcome, 'unconfirmed');
  assert.equal(probes, 2);
  const failed = await observeRailwayAppDomains(driver, readiness, 8080, ingress, async () => true, probe, 'issued');
  assert.equal(failed.endpoint, 'failed');
  assert.equal(probes, 3);
  const drift = await observeRailwayAppDomains(driver, readiness, 8080, ingress, async () => matches, async () => {
    matches = false;
    return true;
  }, 'issued');
  assert.equal(drift.outcome, 'changed');
  assert.equal(drift.endpoint, undefined);
});
