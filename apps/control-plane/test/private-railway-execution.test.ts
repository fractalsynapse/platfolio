import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { RailwayInfraProvider, ReleaseSwitchBlocked, physicalServiceName, samplePlan, type HostingTarget, type ImageSwitchPin, type MarketplaceReleasePin,
  type StateSnapshot } from '@platfolio/contracts';
import { RailwayMock } from '../../../packages/contracts/test/railway-mock.ts';
import { privateRailwayExecution } from '../../../packages/deployments/src/hosting/private-railway-execution.ts';
import { buildImageName } from '../../../packages/contracts/src/spoke-registry-key.ts';
import { createRailwayProject, railwayProjectDescription } from '../../../packages/contracts/src/railway-project.ts';
import { r2Input } from '../../../packages/contracts/src/app-provider-integrations.ts';

test('a reviewed workspace must match the grant at execution time', async (t) => {
  const warning = t.mock.method(console, 'warn', () => {});
  const mock = new RailwayMock({ allowWorkspaceServiceActions: true });
  const plan = samplePlan({ provider: 'railway' });
  const execution = privateRailwayExecution(plan.teamId, async () => ({ token: (await mock.workspace()).token, workspaceId: 'verified-workspace' }),
    { retained: async () => undefined, published: async () => assert.fail('No artifacts requested') }, mock);
  const instance = execution.bindInstance?.({ id: plan.instanceId, name: 'fixture-app', teamId: plan.teamId,
    provider: 'railway', workspaceId: 'changed-workspace' });
  assert.ok(instance);
  await assert.rejects(instance.applyPlan(plan), /Railway could not apply the plan/);
  assert.deepEqual(warning.mock.calls.map(({ arguments: args }) => args), [
    ['Private hosting Railway apply failed. Stage: workspace-grant.'],
  ]);
  assert.deepEqual(mock.operations, []);
});

test('Starter Web can deploy with a grant for its exact staging project', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const mock = new RailwayMock({ allowWorkspaceServiceActions: true, settleAfter: 0 });
  const plan = samplePlan({ provider: 'railway' });
  const staging = plan.environments.find(({ name }) => name === 'staging')!;
  staging.databases = [];
  staging.buckets = [];
  staging.volumes = [];
  const web = staging.services[0]!;
  const inputs = Object.keys(r2Input);
  staging.services = [{ ...web, secrets: inputs.map((name) => ({ name, source: 'customer-held' })) }];
  staging.domains = staging.domains.filter(({ service }) => service === web.name);
  plan.environments = [staging];

  const credential = await mock.workspace();
  const workspaceId = 'ws-1';
  const projectId = await createRailwayProject({ transport: mock, credential }, {
    name: 'starter-web', workspaceId, description: railwayProjectDescription(plan.instanceId), defaultEnvironmentName: 'staging',
  });
  const request = mock.graphql.bind(mock);
  mock.graphql = async (input) => {
    assert.ok(!['projects', 'projectCreate', 'environmentCreate', 'projectDelete'].includes(input.operation),
      'The project grant cannot list or provision sibling projects');
    return request(input);
  };
  const execution = privateRailwayExecution(plan.teamId, async () => ({ token: credential.token, workspaceId, projectId }),
    { retained: async () => undefined, published: async () => assert.fail('No artifacts requested'),
      appSecret: async (appId, { environment, service, name }) =>
        appId === plan.instanceId && environment === 'staging' && service === web.name && inputs.includes(name) ? 'fixture-' + name : undefined,
    }, mock);
  const instance = execution.bindInstance!({ id: plan.instanceId, name: 'starter-web', teamId: plan.teamId, provider: 'railway', workspaceId: projectId })!;
  const calls = mock.operations.length;
  const other = execution.bindInstance!({ id: 'other-app', name: 'starter-web', teamId: plan.teamId, provider: 'railway', workspaceId: projectId })!;
  await assert.rejects(other.readState('other-app'), /verified staging-only Railway project/);
  await assert.rejects(instance.applyPlan({ ...plan, environments: [{ ...staging, name: 'production' }] }), /could not apply/);
  await assert.rejects(instance.deleteInstance(plan.instanceId), /cannot remove the project/);
  assert.ok(mock.operations.slice(calls).every((operation) => /^(project|project\.environments):/.test(operation)));
  assert.equal((await instance.applyPlan(plan)).verified, true);
  assert.equal((await instance.readState(plan.instanceId)).projectExternalId, projectId);
  const [environment] = [...mock.environments.values()];
  const [service] = [...mock.services.values()];
  assert.deepEqual(mock.writtenVariables.filter(({ name }) => inputs.includes(name)).map(({ name, serviceId, environmentId }) =>
    ({ name, serviceId, environmentId })).sort((a, b) => a.name.localeCompare(b.name)),
  inputs.toSorted().map((name) => ({ name, serviceId: service?.id, environmentId: environment?.id })));
});

test('failed app applies record the Railway operation without provider inputs or error text', async (t) => {
  const warning = t.mock.method(console, 'warn', () => {});
  const plan = samplePlan({ provider: 'railway' });
  const execution = privateRailwayExecution(plan.teamId, async () => ({ token: 'fixture-secret', workspaceId: 'ws-1' }),
    { retained: async () => undefined, published: async () => assert.fail('No artifacts requested') },
    { async graphql() { throw new Error('Railway response contained fixture-secret'); } });
  const instance = execution.bindInstance?.({ id: plan.instanceId, name: 'fixture-app', teamId: plan.teamId, provider: 'railway' });
  assert.ok(instance);
  await assert.rejects(instance.applyPlan(plan), { message: 'Railway could not apply the plan.' });
  assert.deepEqual(warning.mock.calls.map(({ arguments: args }) => args), [
    ['Private hosting Railway apply failed. Stage: provider-apply. Last request: projects (rejected).'],
  ]);
});

test('source deployment corrects a rejected readiness path on the same scoped placement', async (t) => {
  const warning = t.mock.method(console, 'warn', () => {});
  const driver = new RailwayMock({ allowWorkspaceServiceActions: true, settleAfter: 0 });
  const plan = samplePlan({ provider: 'railway' });
  const production = plan.environments.find(({ name }) => name === 'production')!;
  plan.environments = [production];
  production.buckets = [];
  production.databases = [];
  const service = production.services[0]!;
  production.volumes = [{ name: 'app-data', service: service.name, mountPath: '/data' }];
  service.secrets = [];
  const repository = 'registry.fixture.test/platfolio/team-fixture/projects/app-fixture/' + service.name;
  service.image = buildImageName({ repository, digest: service.digest });
  const privatePin = service.image + '@' + service.digest;
  let available = false;
  const credentials: { image?: string; username: string }[] = [];
  const execute = driver.graphql.bind(driver);
  driver.graphql = async (input) => {
    const body = input.variables?.input as { registryCredentials?: { username: string }; source?: { image?: string }; healthcheckPath?: string } | undefined;
    if (body?.registryCredentials) credentials.push({ username: body.registryCredentials.username,
      ...(body.source?.image ? { image: body.source.image } : {}) });
    if (input.operation === 'serviceInstanceUpdate' && body?.healthcheckPath === '/realms/master/protocol/openid-connect/certs') {
      throw new Error('railway serviceInstanceUpdate: Error in healthcheckPath - Invalid input [BAD_USER_INPUT]');
    }
    return execute(input);
  };
  const execution = privateRailwayExecution(plan.teamId, async () => ({ token: 'fixture', workspaceId: 'ws-1' }), {
    verifyBuild: async () => { if (!available) throw new Error('Pinned content is unavailable'); },
    built: async () => {
      if (!available) throw new Error('Pinned content is unavailable');
      return { username: 'build-pull-fixture', password: 'fixture-password' };
    },
    retained: async () => assert.fail('a source build uses the spoke registry'),
    published: async () => assert.fail('a source build needs no hub credential'),
  }, driver);
  const target: HostingTarget = { id: plan.instanceId, teamId: plan.teamId, provider: 'railway', name: 'app-fixture',
    build: { id: randomUUID(), environment: 'production', images: [{ repository, digest: service.digest, service: service.name,
      mediaType: 'application/vnd.oci.image.manifest.v1+json' }] } };
  const instance = execution.bindInstance!(target)!;
  await assert.rejects(instance.applyPlan({ ...plan, environments: [{ ...production, services: [{ ...service, image: 'other.fixture.test/web' }] }] }),
    /verified build images/);
  await assert.rejects(instance.applyPlan(plan), /Railway could not apply the plan/);
  assert.deepEqual(driver.operations, []);
  available = true;
  const rejected = await instance.applyPlan({ ...plan, planHash: '1'.repeat(64), environments: [
    { ...production, services: [{ ...service, healthPath: '/realms/master/protocol/openid-connect/certs' }] },
  ] });
  assert.equal(rejected.verified, false);
  assert.deepEqual(rejected.failures.map(({ code }) => code), ['readiness-path-rejected']);
  assert.equal(driver.deploys, 0);
  assert.deepEqual(warning.mock.calls.at(-1)?.arguments,
    ['Private hosting Railway apply failed. Stage: provider-apply. Last request: serviceInstanceUpdate (rejected).']);
  const [projectId] = driver.projects.keys();
  service.healthPath = '/realms/master';
  assert.equal((await instance.applyPlan(plan)).verified, true);
  assert.deepEqual([...driver.projects.keys()], [projectId]);
  assert.ok(credentials.some(({ image, username }) => image === privatePin && username === 'build-pull-fixture'));
  const before = (await instance.readState(plan.instanceId)).services.find(({ image }) => image === privatePin);
  const storage = structuredClone(driver.volumes);
  assert.equal(storage.length, 1);
  assert.equal(before?.deployedDigest, service.digest);
  const checked = { target, environment: 'production', previous: [{ service: service.name, digest: service.digest, deploymentId: before!.deploymentId! }] };
  const deploymentCount = () => driver.operations.filter((entry) => entry.startsWith('serviceInstanceDeploy:')).length;
  const calls = deploymentCount();
  const operationStart = driver.operations.length;
  assert.equal(await execution.redeployReviewed({ ...checked, previous: [{ ...checked.previous[0]!, deploymentId: 'stale' }] }), 'stale');
  available = false;
  assert.equal(await execution.redeployReviewed({ ...checked, checkOnly: true }), 'registry');
  assert.equal(await execution.redeployReviewed(checked), 'registry');
  assert.equal(deploymentCount(), calls);
  available = true;
  assert.equal(await execution.redeployReviewed({ ...checked, checkOnly: true }), 'ready');
  assert.equal(deploymentCount(), calls);
  assert.equal(await execution.redeployReviewed(checked), 'submitted');
  const after = (await instance.readState(plan.instanceId)).services.find(({ image }) => image === privatePin);
  assert.equal(after?.deployedDigest, service.digest);
  assert.notEqual(after?.deploymentId, before?.deploymentId);
  assert.equal(await execution.redeployReviewed(checked), 'stale');
  assert.equal(deploymentCount(), calls + 1);
  assert.deepEqual(driver.volumes, storage);
  assert.ok(driver.operations.slice(operationStart).every((entry) =>
    !/^(?:projectCreate|environmentCreate|serviceCreate|volumeCreate|volumeInstanceUpdate|variableUpsert):/.test(entry)));
});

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
  assert.ok(web.port);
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
  const firstLocalWrite = writes.length;
  const applied = await local.applyPlan(planned);
  assert.equal(applied.verified, true);
  assert.ok(writes.slice(firstLocalWrite).some(({ operation, image, username }) =>
    operation === 'serviceInstanceUpdate' && image === alias && username === 'spoke-pull-fixture'));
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
  const firstRedeployWrite = writes.length;
  const redeployed = await local.redeploy!({ instanceId: target.id, environment: staging.name, service: 'web' });
  assert.equal(redeployed.verified, true);
  const after = await local.readState(target.id);
  assert.equal(after.services[0]?.image, alias);
  assert.equal(after.services[0]?.deployedDigest, web.digest);
  assert.notEqual(after.services[0]?.deploymentId, before.services[0]?.deploymentId);
  assert.equal(hubPulls, initialHubPulls);
  assert.ok(writes.slice(firstRedeployWrite).some(({ operation, username }) =>
    operation === 'serviceInstanceUpdate' && username === 'spoke-pull-fixture'));

  const digest = ('sha256:' + 'e'.repeat(64)) as typeof web.digest;
  const candidate = { ...web, image: 'registry.example.test/releases/web-fixture/1.1.0/web:release', digest };
  const candidateImage = candidate.image + '@' + candidate.digest;
  const candidateAlias = 'spoke.example.test/platfolio/fixture/releases/web-fixture/1.1.0/web:verified@' + digest;
  images.set(candidateImage, candidateAlias);
  const candidateArtifact = { selection: { ...artifact.selection, version: '1.1.0' }, receiptId: 'next', images: [candidateImage] };
  const candidateTarget = { ...target, artifact: candidateArtifact };
  const candidatePlan = { ...planned, environments: [{ ...staging, services: [candidate] }] };
  function pin(snapshot: typeof after, release: typeof artifact): MarketplaceReleasePin {
    return { projectId: snapshot.projectExternalId, verifiedAt: snapshot.capturedAt, environment: 'staging',
      release: release.selection, receiptId: release.receiptId, planHash: planned.planHash,
      services: [{ name: 'web', digest: snapshot.services[0]!.deployedDigest!, deploymentId: snapshot.services[0]!.deploymentId! }] };
  }
  const previous = pin(after, artifact);
  await assert.rejects(execution.switchStagingRelease(candidateTarget, candidatePlan, { ...previous, projectId: 'unknown' }), /project no longer matches/);
  await assert.rejects(execution.switchStagingRelease(candidateTarget, candidatePlan, {
    ...previous, services: [{ ...previous.services[0]!, deploymentId: 'stale' }],
  }), /deployment changed/);
  let startSwitch: () => void = () => {};
  let finishSwitch: () => void = () => {};
  const switchStarted = new Promise<void>((resolve) => { startSwitch = resolve; });
  const switchPaused = new Promise<void>((resolve) => { finishSwitch = resolve; });
  const transport = mock.graphql.bind(mock);
  mock.graphql = async (input) => {
    if (input.operation === 'serviceInstanceDeploy') { startSwitch(); await switchPaused; }
    return await transport(input) as never;
  };
  const applying = execution.switchStagingRelease(candidateTarget, candidatePlan, previous);
  await Promise.race([switchStarted, applying]);
  try { await assert.rejects(execution.observeSettled(target), /hosting operation is already in progress/); }
  finally { finishSwitch(); }
  const updated = await applying;
  mock.graphql = transport;
  assert.equal(updated.services[0]?.image, candidateAlias);
  assert.equal(updated.services[0]?.deployedDigest, digest);
  assert.notEqual(updated.services[0]?.deploymentId, after.services[0]?.deploymentId);
  const replayed = await execution.switchStagingRelease(candidateTarget, candidatePlan, previous);
  assert.equal(replayed.services[0]?.deploymentId, updated.services[0]?.deploymentId);
  const restored = await execution.switchStagingRelease(target, planned, pin(updated, candidateArtifact));
  assert.equal(restored.services[0]?.image, alias);
  assert.equal(restored.services[0]?.deployedDigest, web.digest);
  assert.notEqual(restored.services[0]?.deploymentId, updated.services[0]?.deploymentId);
  assert.equal(hubPulls, initialHubPulls);
});

test('recovery inventory stays on the verified staging deployment and its single attached database volume', async () => {
  const mock = new RailwayMock({ settleAfter: 0, allowWorkspaceServiceActions: true });
  const plan = samplePlan({ provider: 'railway', planHash: 'd'.repeat(64) });
  const staging = plan.environments.find(({ name }) => name === 'staging')!;
  plan.environments = [staging];
  const service = staging.services[0]!;
  service.references = [{ variable: 'DATABASE_URL', database: 'app-db' }];
  const published = service.image + '@' + service.digest;
  const alias = 'spoke.example.test/releases/rehearsal:verified@' + service.digest;
  const selection = { platformId: 'fixture.portal', version: '1.4.0', descriptorDigest: '0'.repeat(64) };
  const target = { id: plan.instanceId, name: 'checkpoint', teamId: plan.teamId, provider: plan.provider,
    artifact: { selection, receiptId: 'receipt-app', images: [published] } };
  const grant = async () => ({ token: 'test-only', workspaceId: 'ws-1' });
  let duringRegistryAuthorization: (() => void) | undefined;
  const sources = {
    retained: async () => ({ images: new Map([[published, alias]]), credential: async () => {
      duringRegistryAuthorization?.();
      return { username: 'registry', password: 'test-only' };
    } }),
    published: async () => assert.fail('recovery must use the spoke registry'),
  };
  const hosting = privateRailwayExecution(target.teamId, grant, sources, mock);
  const plugin = hosting.bindInstance!(target)!;
  const applied = await plugin.applyPlan(plan);
  assert.equal(applied.verified, true, JSON.stringify(applied.failures));
  const snapshot = await plugin.readState(target.id);
  const observed = snapshot.services.find(({ name }) => name === physicalServiceName(service.name, 'staging'))!;
  const pin: MarketplaceReleasePin = { environment: 'staging', projectId: snapshot.projectExternalId,
    planHash: plan.planHash, receiptId: target.artifact.receiptId, verifiedAt: snapshot.capturedAt, release: selection,
    services: [{ name: service.name, digest: service.digest, deploymentId: observed.deploymentId! }] };
  const environmentId = [...mock.environments.values()].find(({ name }) => name === 'staging')!.id;
  const databaseServiceId = [...mock.services.values()].find(({ name }) => name === physicalServiceName('app-db', 'staging'))!.id;
  const backup = { id: 'backup-staging', createdAt: snapshot.capturedAt };
  const safetyBackup = { id: 'safety-backup', createdAt: new Date(Date.parse(backup.createdAt) + 1000).toISOString() };
  const attachment = { id: 'mount-staging', serviceId: databaseServiceId, volumeId: 'volume-staging',
    mountPath: '/var/lib/postgresql/data', isPendingDeletion: false };
  const dispatch = mock.graphql.bind(mock);
  let listCalls = 0;
  let copyAvailable = true;
  let safetyAvailable = false;
  mock.graphql = async (input) => {
    if (input.operation === 'environment.recoveryVolumes') {
      assert.deepEqual(input.variables, { projectId: snapshot.projectExternalId, environmentId });
      return { environment: { volumeInstances: { edges: [{ node: attachment }], pageInfo: { hasNextPage: false } } } } as never;
    }
    if (input.operation === 'volumeInstanceBackupList') {
      listCalls += 1;
      if (input.variables?.volumeInstanceId === 'mount-staging') {
        return { volumeInstanceBackupList: safetyAvailable ? [backup, safetyBackup] : [backup] } as never;
      }
      assert.ok(input.variables?.volumeInstanceId === 'mount-restored' || input.variables?.volumeInstanceId === 'mount-restored-again');
      return { volumeInstanceBackupList: copyAvailable ? [{ ...backup, id: 'copied-backup' }] : [] } as never;
    }
    return await dispatch(input) as never;
  };
  const retained = async () => new Map([[published, alias]]);
  const recovery = await hosting.readRecoveryInventory(target, plan, pin, retained);
  assert.deepEqual(recovery, {
    target: { projectId: snapshot.projectExternalId, environmentId, database: 'app-db', databaseServiceId,
      volumeId: attachment.volumeId, volumeInstanceId: attachment.id, mountPath: attachment.mountPath },
    backups: [backup],
  });
  await assert.rejects(hosting.readRecoveryInventory(target, plan, pin, async () => undefined), /verify the exact retained image/);
  await assert.rejects(hosting.readRecoveryInventory(target, plan, { ...pin, services: [{ ...pin.services[0]!, deploymentId: 'stale' }] }, retained),
    /no longer matches the verified release/);
  attachment.serviceId = 'foreign-database';
  await assert.rejects(hosting.readRecoveryInventory(target, plan, pin, retained), /one attached Postgres volume/);
  assert.equal(listCalls, 1);
  attachment.serviceId = databaseServiceId;
  const checkpoint = { id: '3ea90571-0c89-4705-ac68-80d5af997ced', pin: { ...pin, environment: 'staging' as const },
    target: recovery.target, backup, writeCutoff: snapshot.capturedAt, recordedAt: snapshot.capturedAt, recordedBy: 'owner' };
  const command = { target, plan, previous: pin, checkpoint: { ...checkpoint, data: { schema: 'record-v1', recordDigest: 'a'.repeat(64) } },
    probe: { service: service.name, path: '/recoveryz', schema: 'record-v1' }, bindingVariables: {} };
  const verifyRegistry = async () => true;
  assert.deepEqual(await hosting.restoreRecovery({ ...command, reviewStep: 'prepare' }, verifyRegistry), { volumeInstanceId: 'mount-staging' });
  const driver = new RailwayInfraProvider({ credentials: mock, transport: mock, workspaceId: 'ws-1',
    project: { instanceId: target.id, name: target.name }, registryCredentials: () => ({ username: 'local', password: 'test-only' }),
    deployTimeoutMs: 100, pollIntervalMs: 1 });
  await assert.rejects(driver.verifyRestoreVolume(target.id, checkpoint, 'mount-staging'), /matching replacement volume/);
  await assert.rejects(driver.verifyRestoreVolume(target.id, checkpoint, 'mount-staging', true), { code: 'recovery-approval-required' });
  attachment.id = 'mount-restored';
  attachment.volumeId = 'volume-restored';
  copyAvailable = false;
  await assert.rejects(driver.verifyRestoreVolume(target.id, checkpoint, 'mount-staging'), /matching replacement volume/);
  copyAvailable = true;
  assert.equal(await driver.verifyRestoreVolume(target.id, checkpoint, 'mount-staging'), 'mount-restored');
  assert.equal(await driver.verifyRestoreVolume(target.id, checkpoint, 'mount-staging', true), 'mount-restored');
  await assert.rejects(driver.verifyRestoreVolume(target.id, checkpoint, 'mount-staging', true, safetyBackup),
    { code: 'recovery-backup-unavailable' });
  safetyAvailable = true;
  assert.equal(await driver.verifyRestoreVolume(target.id, checkpoint, 'mount-staging', true, safetyBackup), 'mount-restored');
  await assert.rejects(driver.verifyRestoreVolume(target.id, checkpoint, 'another-mount', true), { code: 'recovery-backup-unavailable' });
  const candidate = [{ ...service, image: alias.split('@')[0]! }];
  const guarded = { beforeWrite: async () => {
    assert.equal(await driver.verifyRestoreVolume(target.id, checkpoint, 'mount-staging', true), 'mount-restored');
  } };
  await assert.rejects(driver.switchRecoveredImages(target.id, pin, candidate, {}, 'inspect'), { code: 'recovery-writers-running' });
  await assert.rejects(driver.switchRecoveredImages(target.id, pin, candidate, {}, guarded), /Stop the staging app/);
  const app = [...mock.instances.values()].find(({ deploymentId }) => deploymentId === observed.deploymentId)!;
  app.status = 'REMOVING';
  await assert.rejects(driver.switchRecoveredImages(target.id, pin, candidate, {}, guarded), /Stop the staging app/);
  app.status = 'REMOVED';
  const read = mock.graphql.bind(mock);
  mock.graphql = async (input) => {
    const result = await read(input);
    if (input.operation === 'environment.serviceInstances' && app.status === 'REMOVED') {
      const { environment } = result as { environment?: { serviceInstances: {
        edges: { node: { latestDeployment: { id?: string } | null; activeDeployments: unknown[] } }[];
      } } };
      const stopped = environment?.serviceInstances.edges.find(({ node }) => node.latestDeployment?.id === observed.deploymentId);
      if (stopped) {
        stopped.node.latestDeployment = null;
        stopped.node.activeDeployments = [];
      }
    }
    return result as never;
  };
  const beforeRestore = mock.deploys;
  await driver.switchRecoveredImages(target.id, pin, candidate, {}, 'inspect');
  assert.deepEqual(await hosting.restoreRecovery({ ...command, reviewStep: 'inspect', sourceVolumeInstanceId: 'mount-staging' }, verifyRegistry),
    { volumeInstanceId: 'mount-restored' });
  await assert.rejects(hosting.restoreRecovery({ ...command, reviewStep: 'apply', sourceVolumeInstanceId: 'mount-staging',
    replacementVolumeId: 'another-replacement' }, verifyRegistry), { code: 'recovery-backup-unavailable' });
  assert.equal(mock.deploys, beforeRestore, 'inspection must leave the paused deployment untouched');
  // The provider is still independently administered while the spoke prepares the registry grant.
  // Reattaching the original volume after inspection must not restart the app against it.
  duringRegistryAuthorization = () => { attachment.id = 'mount-staging'; attachment.volumeId = 'volume-staging'; };
  await assert.rejects(hosting.restoreRecovery({ ...command, reviewStep: 'apply', sourceVolumeInstanceId: 'mount-staging',
    replacementVolumeId: 'mount-restored' }, verifyRegistry), { code: 'recovery-approval-required' });
  assert.equal(mock.deploys, beforeRestore, 'a changed replacement must stop work before any deploy');
  duringRegistryAuthorization = undefined;
  attachment.id = 'mount-restored';
  attachment.volumeId = 'volume-restored';
  const configuredImage = app.image;
  const replacementSource = candidate.map((entry) => ({ ...entry, image: 'spoke.example.test/releases/rehearsal-next:verified' }));
  await assert.rejects(driver.switchRecoveredImages(target.id, pin, replacementSource, {}, { beforeWrite: async () => {
    app.status = 'SUCCESS';
  } }), { code: 'recovery-writers-running' });
  assert.equal(app.image, configuredImage, 'a restarted writer must stop source configuration');
  assert.equal(mock.deploys, beforeRestore);
  app.status = 'REMOVED';
  let checked = 0;
  await assert.rejects(driver.switchRecoveredImages(target.id, pin, replacementSource, {}, { beforeWrite: async () => {
    if (++checked === 2) app.instanceId = 'replacement-service-instance';
  } }), { code: 'recovery-placement-changed' });
  assert.equal(checked, 2, 'the stopped writer must be checked before both provider writes');
  assert.equal(app.image, replacementSource[0]!.image + '@' + service.digest);
  assert.equal(mock.deploys, beforeRestore, 'a replaced writer must stop before deploy');
  app.image = configuredImage;
  const restored = await driver.switchRecoveredImages(target.id, pin, candidate, {}, guarded);
  const restoredApp = restored.services.find(({ name }) => name === observed.name);
  assert.notEqual(restoredApp?.deploymentId, observed.deploymentId);
  const deploys = mock.deploys;
  await driver.verifyRecoveredImages(target.id, pin, candidate, {});
  await driver.switchRecoveredImages(target.id, pin, candidate, {}, guarded);
  assert.equal(mock.deploys, deploys, 'resuming verification cannot deploy again');
  assert.equal(await driver.verifyStagingRestoreFromReplacement(target.id, checkpoint, 'mount-restored', true), 'mount-restored');
  await assert.rejects(driver.verifyStagingRestoreFromReplacement(target.id, checkpoint, 'mount-restored', false),
    { code: 'recovery-approval-required' });
  attachment.id = 'mount-restored-again';
  attachment.volumeId = 'volume-restored-again';
  await assert.rejects(driver.verifyStagingRestoreFromReplacement(target.id, checkpoint, 'mount-restored', true),
    { code: 'recovery-backup-unavailable' });
  assert.equal(await driver.verifyStagingRestoreFromReplacement(target.id, checkpoint, 'mount-restored', false), 'mount-restored-again');
  assert.equal(mock.deploys, deploys, 'recovery placement inspection must leave workloads untouched');
});

test('production promotion rechecks live staging and production, and reconciles a lost deploy response', async () => {
  const mock = new RailwayMock({ settleAfter: 0, allowWorkspaceServiceActions: true });
  const plan = samplePlan({ provider: 'railway', planHash: '1'.repeat(64) });
  const registryCredential = { username: 'registry-user', password: 'test-only-password' };
  let stagedHealthy = true;
  let productionHealthy = true;
  const driver = new RailwayInfraProvider({
    transport: mock, credentials: mock, workspaceId: 'ws-1',
    project: { instanceId: plan.instanceId, name: 'promotion-test' },
    registryCredentials: () => registryCredential,
    releaseHealthFetch: async (input, init) => {
      assert.equal(init?.redirect, 'error');
      assert.ok(String(input).endsWith('/healthz'));
      const healthy = String(input).includes('staging') ? stagedHealthy : productionHealthy;
      return new Response(null, { status: healthy ? 204 : 503 });
    },
  });
  for (const env of plan.environments) {
    env.databases = [];
    env.buckets = [];
    env.domains = [];
    env.services[0]!.secrets = [];
  }
  const applied = await driver.applyPlan(plan);
  assert.equal(applied.verified, true, JSON.stringify(applied.failures));
  const stable = await driver.readState(plan.instanceId);
  const version = (digest: string) => ({ platformId: 'fixture.portal', version: digest === 'a' ? '1.4.0' : '1.5.0',
    descriptorDigest: 'sha256:' + digest.repeat(64) });
  function pin(snapshot: StateSnapshot, environment: MarketplaceReleasePin['environment'], release: string): MarketplaceReleasePin {
    const observed = snapshot.services.find((service) => service.environment === environment)!;
    return { environment, release: version(release), receiptId: 'receipt-' + release,
      planHash: plan.planHash, projectId: snapshot.projectExternalId, verifiedAt: snapshot.capturedAt,
      services: [{ name: 'api', digest: observed.deployedDigest!, deploymentId: observed.deploymentId! }] };
  }
  const previousProduction = pin(stable, 'production', 'a');
  const candidate = { ...plan.environments[0]!.services[0]!, image: 'spoke.example.test/releases/portal:1.5.0',
    digest: 'sha256:' + 'b'.repeat(64) };
  const previousStaging = pin(stable, 'staging', 'a');
  const beforeStagingWrites = mock.deploys;
  await assert.rejects(driver.switchBoundStagingImages(plan.instanceId,
    { ...previousStaging, projectId: 'wrong-project' }, [candidate], {}, true), { code: 'staging-changed' });
  await assert.rejects(driver.switchBoundStagingImages(plan.instanceId,
    { ...previousStaging, services: [{ ...previousStaging.services[0]!, deploymentId: 'outdated' }] },
    [candidate], {}, true), { code: 'staging-changed' });
  assert.equal(mock.deploys, beforeStagingWrites);
  const updated = await driver.switchBoundStagingImages(plan.instanceId, previousStaging, [candidate], {}, true);
  assert.deepEqual(pin(updated, 'production', 'a').services, previousProduction.services);
  await assert.rejects(driver.switchBoundStagingImages(plan.instanceId, previousStaging, [candidate], {}, true), { code: 'staging-changed' });
  const staged = pin(updated, 'staging', 'b');
  const prod = [...mock.instances.values()].find(({ deploymentId }) => deploymentId === previousProduction.services[0]!.deploymentId)!;
  const stage = [...mock.instances.values()].find(({ deploymentId }) => deploymentId === staged.services[0]!.deploymentId)!;
  stage.domains.push('staging-test.up.railway.app');
  prod.domains.push('production-test.up.railway.app');
  const promote = (readOnly?: 'check' | 'verify') => driver.switchProductionImages(plan.instanceId, previousProduction, [candidate], staged, [candidate],
    { api: ['BINDING_ENDPOINT'] }, {}, { strictPrevious: true, ...(readOnly ? { readOnly } : {}) });
  const blocker = (code: ReleaseSwitchBlocked['code']) => (error: unknown) => error instanceof ReleaseSwitchBlocked && error.code === code;
  const deploys = mock.deploys;
  await assert.rejects(promote, blocker('production-configuration'));
  prod.variables.add('BINDING_ENDPOINT');
  const prodDeployment = prod.deploymentId!;
  prod.deploymentId = 'new-unexpected-production-deployment';
  await assert.rejects(promote, blocker('production-changed'));
  prod.deploymentId = prodDeployment;
  stage.status = 'FAILED';
  await assert.rejects(promote, blocker('staging-changed'));
  stage.status = 'SUCCESS';
  stagedHealthy = false;
  await assert.rejects(promote, blocker('staging-changed'));
  stagedHealthy = true;
  await promote('check');
  assert.equal(mock.deploys, deploys);
  assert.equal(prod.image, stable.services.find(({ environment }) => environment === 'production')?.image);

  const dispatch = mock.graphql.bind(mock);
  let loseResponse = true;
  mock.graphql = async (input) => {
    const result = await dispatch(input);
    if (input.operation === 'serviceInstanceDeploy' && loseResponse) {
      loseResponse = false;
      throw new Error('The network lost the accepted deploy response');
    }
    return result as never;
  };
  await assert.rejects(promote(), /lost the accepted deploy response/);
  assert.equal(mock.deploys, deploys + 1);
  productionHealthy = false;
  await assert.rejects(promote('verify'), blocker('production-unhealthy'));
  productionHealthy = true;
  const promoted = await promote('verify');
  assert.equal(mock.deploys, deploys + 1);
  assert.equal(pin(promoted, 'production', 'b').services[0]?.digest, staged.services[0]?.digest);
  assert.equal(pin(promoted, 'staging', 'b').services[0]?.deploymentId, staged.services[0]?.deploymentId);
  assert.ok(prod.variables.has('BINDING_ENDPOINT'));
});

test('a reviewed image update preserves Railway storage and service inputs and reconciles without another deploy', async () => {
  const mock = new RailwayMock({ simulateDatabaseVolume: true, allowWorkspaceServiceActions: true, settleAfter: 0 });
  const plan = samplePlan({ provider: 'railway' });
  const target = { id: plan.instanceId, teamId: plan.teamId, provider: 'railway', workspaceId: 'ws-1', name: 'fixture-app' };
  const execution = privateRailwayExecution(plan.teamId, async () => ({ token: (await mock.workspace()).token, workspaceId: 'ws-1' }),
    { retained: async () => undefined, published: async () => assert.fail('This Compose upload has no receipt') }, mock);
  plan.environments = plan.environments.filter(({ name }) => name === 'production');
  const [environment] = plan.environments;
  assert.ok(environment);
  environment.domains = [];
  environment.buckets = [];
  const [api] = environment.services;
  assert.ok(api);
  api.secrets = [];
  const instance = execution.bindInstance?.(target);
  assert.ok(instance);
  const initial = await instance.applyPlan(plan);
  assert.equal(initial.verified, true, JSON.stringify(initial.failures));
  const snapshot = await execution.observeSettled(target);
  const serviceName = physicalServiceName(api.name, 'production');
  const app = snapshot.services.find(({ name }) => name === serviceName);
  assert.ok(app?.deploymentId && app.deployedDigest);
  const previous: ImageSwitchPin = {
    projectId: snapshot.projectExternalId, environment: 'production', planHash: plan.planHash,
    verifiedAt: snapshot.capturedAt, services: [{ name: api.name, digest: app.deployedDigest, deploymentId: app.deploymentId }],
  };
  const runtime = [...mock.instances.values()].find(({ deploymentId }) => deploymentId === app.deploymentId);
  assert.ok(runtime);
  const volumes = structuredClone(mock.volumes);
  assert.ok(volumes.length);
  const candidate = structuredClone(plan);
  candidate.environments[0]!.services[0]!.digest = 'sha256:' + 'e'.repeat(64);
  const update = { target, plan: candidate, previous, update: { bindingVariables: { [api.name]: ['OIDC_ISSUER'] } } };
  const deploys = mock.deploys;
  await assert.rejects(execution.rollbackImages({ ...update, readOnly: 'check' }), { code: 'production-configuration' });
  runtime.variables.add('OIDC_ISSUER');
  const { witness } = await execution.rollbackImages({ ...update, readOnly: 'check' });
  assert.ok(witness.volumes.length);
  assert.equal(mock.deploys, deploys);
  assert.equal(runtime.deploymentId, app.deploymentId);
  await assert.rejects(execution.rollbackImages({ ...update, witness: { volumes: [] } }), { code: 'existing-volume-changed' });
  assert.equal(mock.deploys, deploys);
  const replaced = await execution.rollbackImages({ ...update, witness });
  assert.equal(replaced.snapshot.projectExternalId, previous.projectId);
  assert.equal(replaced.snapshot.services.find(({ name }) => name === serviceName)?.deployedDigest, 'sha256:' + 'e'.repeat(64));
  assert.equal(mock.deploys, deploys + 1);
  assert.ok(runtime.variables.has('OIDC_ISSUER'));
  assert.deepEqual(mock.volumes, volumes);
  await execution.rollbackImages({ ...update, witness, readOnly: 'verify' });
  assert.equal(mock.deploys, deploys + 1);
});
