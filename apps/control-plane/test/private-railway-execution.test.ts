import assert from 'node:assert/strict';
import { test } from 'node:test';
import { samplePlan, type HostingTarget } from '@platfolio/contracts';
import { RailwayMock } from '../../../packages/contracts/test/railway-mock.ts';
import { privateRailwayExecution } from '../src/private-railway-execution.ts';

test('retained pulls use the exact copy on first apply and redeploy while existing hub pulls keep their source', async () => {
  const mock = new RailwayMock({ settleAfter: 0, allowWorkspaceServiceActions: true });
  const planned = samplePlan({ provider: 'railway' });
  const [staging] = planned.environments.filter(({ name }) => name === 'staging');
  assert.ok(staging);
  planned.environments = [staging];
  staging.databases = [];
  staging.buckets = [];
  const web = staging.services[0]!;
  web.name = 'web';
  web.image = 'registry.example.test/releases/web-fixture/1.0.0/web:1.0.0';
  const host = 'app.example.test';
  staging.domains = [{ host, service: 'web', port: web.port, verificationName: 'verify-domain' }];
  const callback = `https://${host}/auth/callback`;
  const published = web.image + '@' + web.digest;
  const alias = 'spoke.example.test/platfolio/fixture/releases/web-fixture/1.0.0/web:verified@' + web.digest;
  const images = new Map([[published, alias]]);
  const artifact = { selection: { platformId: 'fixture.web', version: '1.0.0', descriptorDigest: 'sha256:' + '0'.repeat(64) },
    images: [published], receiptId: 'fixture-receipt' };
  const target: HostingTarget = { id: planned.instanceId, teamId: planned.teamId, name: 'local-copy', provider: 'railway', artifact };
  const legacyTarget = { ...target, id: 'inst-legacy', name: 'legacy-copy' };
  const legacyPlan = { ...planned, instanceId: legacyTarget.id };
  let available = false;
  let hubOffline = false;
  let hubPulls = 0;
  let localPulls = 0;
  const writes: Array<{ operation: string; username: string; image?: string }> = [];
  const execute = mock.graphql.bind(mock);
  mock.graphql = async (input) => {
    const configuration = input.variables?.input as { registryCredentials?: { username: string }; source?: { image: string } } | undefined;
    if (configuration?.registryCredentials) writes.push({ operation: input.operation,
      username: configuration.registryCredentials.username, ...configuration.source && { image: configuration.source.image } });
    return execute(input);
  };
  const execution = privateRailwayExecution(target.teamId, async () => ({ token: 'fixture-grant', workspaceId: 'ws-1' }), {
    retained: async () => available ? { images, credential: async () => {
      localPulls += 1;
      return { username: 'spoke-pull-fixture', password: 'spoke-password-fixture' };
    } } : undefined,
    published: async () => {
      hubPulls += 1;
      if (hubOffline) throw new Error('Hub is offline');
      return { username: 'hub-pull-fixture', password: 'hub-password-fixture' };
    },
  }, mock);
  assert.equal(execution.bindInstance?.({ ...target, teamId: 'another-team' }), undefined);
  const legacy = execution.bindInstance!(legacyTarget)!;
  assert.equal((await legacy.applyPlan(legacyPlan)).verified, true);
  available = true;
  assert.equal((await legacy.applyPlan(legacyPlan)).noop, true);
  assert.equal((await legacy.redeploy!({ instanceId: legacyTarget.id, environment: staging.name })).verified, true);
  assert.ok(writes.every(({ username }) => username === 'hub-pull-fixture'));
  assert.equal((await legacy.readState(legacyTarget.id)).services[0]?.image, published);
  assert.equal(localPulls, 0);
  hubOffline = true;
  const initialHubPulls = hubPulls;
  const local = execution.bindInstance!(target)!;
  const rejected = { ...planned, environments: [{ ...staging, services: [{ ...web, digest: 'sha256:' + 'f'.repeat(64) }] }] };
  await assert.rejects(local.applyPlan(rejected), /plan images do not match/);
  const applied = await local.applyPlan(planned);
  assert.equal(applied.verified, true);
  assert.equal(applied.planHash, planned.planHash);
  assert.equal(web.image + '@' + web.digest, published);
  assert.equal((await local.applyPlan(planned)).noop, true);
  const before = await local.readState(target.id);
  assert.equal(before.services[0]?.image, alias);
  assert.equal(before.services[0]?.deployedDigest, web.digest);
  const localInstance = [...mock.instances.values()].find(({ image }) => image === alias);
  assert.ok(localInstance);
  localInstance.deployedDigest = 'sha256:' + 'f'.repeat(64);
  const unverified = await local.applyPlan(planned);
  assert.equal(unverified.verified, false);
  assert.equal(unverified.failures[0]?.code, 'retained-image-unverified');
  localInstance.deployedDigest = web.digest;
  available = false;
  await assert.rejects(local.applyPlan(planned), /Railway could not apply/);
  assert.equal((await local.readState(target.id)).services[0]?.image, alias);
  available = true;
  await execution.configureIdentity({ ...target, artifact, provider: 'railway', image: published, planHash: planned.planHash },
    staging.name, callback, 'check');
  const redeployed = await local.redeploy!({ instanceId: target.id, environment: staging.name, service: 'web' });
  assert.equal(redeployed.verified, true);
  const after = await local.readState(target.id);
  assert.equal(after.services[0]?.image, alias);
  assert.equal(after.services[0]?.deployedDigest, web.digest);
  assert.notEqual(after.services[0]?.deploymentId, before.services[0]?.deploymentId);
  assert.equal(hubPulls, initialHubPulls);
  assert.ok(writes.some(({ operation, image, username }) => operation === 'serviceCreate' && image === alias && username === 'spoke-pull-fixture'));
  assert.ok(writes.some(({ operation, username }) => operation === 'serviceInstanceUpdate' && username === 'spoke-pull-fixture'));
});
