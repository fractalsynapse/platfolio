import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createIdentityFixture, CustomerHostingCommandSchema, defaultIdentityConfig, FakeInfraProvider, marketplacePlatformDescriptorDigest,
  physicalServiceName, samplePlan, signToken, type MarketplacePlatformAcquisition, type StateSnapshot,
} from '@platfolio/contracts';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import type { SuccessOf } from '@platfolio/api-contract/generated/types';
import { buildCapabilities } from '../src/capabilities.ts';
import { customerLaunch } from '../src/customer-launch.ts';

const at = '2026-11-27T00:00:00Z';
const teamId = 'release-test-team';
const instanceId = 'inst-release-fixture';
const platformId = 'fixture.portal';

function fixture(version: string, hex: string, recovery?: string) {
  const plan = samplePlan({ instanceId, teamId, provider: 'railway', planHash: hex.repeat(64) });
  for (const environment of plan.environments) {
    for (const service of environment.services) {
      service.digest = 'sha256:' + hex.repeat(64);
      service.image = 'ghcr.io/platfolio-fixtures/portal:' + version;
    }
  }
  const service = plan.environments[0]!.services[0]!;
  const descriptor = { platformId, version, installer: 'compose-bundle@1', images: [service.image + '@' + service.digest],
    bundle: {
      compose: `name: portal
services:
  api:
    image: ${service.image}@${service.digest}
    expose: ["3000"]
    x-platfolio: { public: true }
x-platfolio:
  metadata: { name: portal, version: ${version}, title: Portal, summary: Test platform, kind: web }
  environments: { production: { enabled: true }, staging: { enabled: true, branch: staging }, preview: { enabled: false } }
  capabilities: [{ capability: identity, as: [OIDC_ISSUER], required: true }]
${recovery ? '  dataRecovery: ' + recovery : ''}
`,
      inventory: "variables:\n- {name: OIDC_ISSUER, kind: output, service: api, from: 'identity#issuer'}\n",
      offer: 'maintenance' as const,
    } };
  const release = { platformId, version, descriptorDigest: marketplacePlatformDescriptorDigest(descriptor) };
  const receipt: MarketplacePlatformAcquisition = {
    id: 'receipt-' + version, teamId: 'hub-buyer', acquiredAt: at, variant: 'hosted-application', release: { ...descriptor, ...release },
  };
  return { plan, receipt, release };
}

test('private release requests adopt observed pins, preserve legacy redeploy, and enforce instance scope', { timeout: 15_000 }, async (t) => {
  const identity = createIdentityFixture();
  const original = fixture('1.4.0', 'a');
  const next = fixture('1.5.0', 'b');
  const baseline = fixture('1.6.0', 'c', '{ schema: fixture-one, service: api, path: /probe }');
  const successor = fixture('1.7.0', 'd', '{ schema: fixture-two, previousSchema: fixture-one, service: api, path: /probe }');
  const probeData = { schema: 'fixture-one', recordDigest: 'e'.repeat(64) };
  let restoredVolume: string | undefined;
  let offline = false;
  let restoreCalls = 0;
  let acquisitions = 0;
  let syncs = 0;
  let keyCalls = 0;
  let keysEnabled = false;
  let ciKeyCalls = 0;
  let switchCalls = 0;
  let promotionCalls = 0;
  let placementReady = false;
  let retainedRecoveryImageMissing = false;
  let recoveryCalls = 0;
  const recoveryBackup = { id: 'backup-staging', createdAt: new Date().toISOString() };
  let promotionDrift = true;
  let startPromotion: (() => void) | undefined;
  let finishPromotion: Promise<void> | undefined;
  let unhealthy = true;
  const key = { id: randomUUID(), label: 'Workstation', createdAt: at };
  const ciKey = { id: randomUUID(), label: 'CI', createdAt: at, repository: 'starter-web',
    image: 'registry.example.test/platfolio/' + 'a'.repeat(64) + '/projects/starter-web' };
  const password = 'x'.repeat(43);
  const worker = customerLaunch({ teamId, siteOrigin: 'https://site.example.test', workerUrl: 'http://127.0.0.1:9091',
    workerKey: 'private-worker-key-for-test-only' }, async (input, init) => {
    if (String(input).endsWith('/identity')) return Response.json({ state: placementReady ? 'placed' : 'pending' });
    const command = CustomerHostingCommandSchema.parse(JSON.parse(String(init?.body)));
    if (command.action === 'hosting-recovery-inventory') {
      recoveryCalls += 1;
      const { target, pin, verifyImages, probe } = command.body;
      assert.equal(target.id, instanceId);
      assert.equal(target.artifact?.receiptId, probe ? baseline.receipt.id : next.receipt.id);
      assert.equal(pin.environment, 'staging');
      if (verifyImages && retainedRecoveryImageMissing) return Response.json({ code: 'recovery-image-unavailable' }, { status: 409 });
      return Response.json({
        target: { projectId: pin.projectId, environmentId: 'staging-env', database: 'app-db', databaseServiceId: 'pg-staging',
          volumeId: 'volume-staging', volumeInstanceId: 'mount-staging', mountPath: '/var/lib/postgresql/data' },
        backups: [recoveryBackup],
        ...(probe ? { data: probeData } : {}),
      });
    }
    if (command.action === 'hosting-recovery-apply') {
      restoreCalls += 1;
      const { target, plan, checkpoint, sourceVolumeInstanceId } = command.body;
      assert.equal(target.artifact?.receiptId, baseline.receipt.id);
      assert.deepEqual(checkpoint.data, probeData);
      if (!sourceVolumeInstanceId) return Response.json({ volumeInstanceId: restoredVolume ?? 'mount-staging' });
      if (!restoredVolume || restoredVolume === sourceVolumeInstanceId) {
        return Response.json({ code: 'recovery-backup-unavailable' }, { status: 409 });
      }
      const snapshot = await readState(instanceId);
      const image = plan.environments.find(({ name }) => name === 'staging')!.services[0]!;
      return Response.json({ volumeInstanceId: restoredVolume, snapshot: { ...snapshot, services: snapshot.services.map((service) =>
        service.environment === 'staging' && service.name === image.name ? { ...service, status: 'live', name: physicalServiceName(image.name, 'staging'),
          deployedDigest: image.digest, deploymentId: restoredVolume } : service) } });
    }
    if (command.action === 'hosting-observe' && command.body.settledOnly) return Response.json(await railway.readState(command.body.id));
    if (command.action === 'hosting-staging-release') {
      switchCalls += 1;
      const { target, plan, previous, bindingVariables, recovery } = command.body;
      assert.equal(target.id, instanceId);
      assert.equal(target.teamId, teamId);
      assert.equal(previous.environment, 'staging');
      assert.deepEqual(bindingVariables, { api: ['OIDC_ISSUER'] });
      const snapshot = await readState(instanceId);
      const staging = plan.environments.find(({ name }) => name === 'staging')!;
      assert.equal(target.artifact?.receiptId, [original, next, baseline, successor].find(({ plan: matched }) =>
        matched.planHash === plan.planHash)?.receipt.id);
      if (plan.planHash === successor.plan.planHash) {
        assert.equal(recovery?.probe.schema, 'fixture-two');
        assert.deepEqual(recovery?.checkpoint.data, probeData);
      }
      return Response.json({ ...snapshot, services: snapshot.services.map((service) => {
        const image = staging.services[0]!;
        if (service.environment !== 'staging' || service.name !== image.name) return service;
        return { ...service, status: unhealthy ? 'failed' : 'live',
          name: physicalServiceName(image.name, 'staging'), image: image.image + '@' + image.digest,
          deployedDigest: image.digest, deploymentId: 'switch-' + switchCalls };
      }) });
    }
    if (command.action === 'hosting-promote-release') {
      promotionCalls += 1;
      const { plan, previous, staged, bindingVariables, stagedBindingVariables } = command.body;
      assert.deepEqual(bindingVariables, { api: ['OIDC_ISSUER'] });
      assert.deepEqual(stagedBindingVariables, bindingVariables);
      assert.equal(previous.environment, 'production');
      assert.equal(staged.environment, 'staging');
      assert.equal(staged.planHash, plan.planHash);
      if (promotionDrift) return Response.json({ code: 'staging-changed' }, { status: 409 });
      startPromotion?.();
      await finishPromotion;
      const snapshot = await readState(instanceId);
      const service = plan.environments.find(({ name }) => name === 'production')!.services[0]!;
      return Response.json({ ...snapshot, services: snapshot.services.map((observed) =>
        observed.environment === 'production' && observed.name === service.name ? { ...observed, status: 'live',
          name: physicalServiceName(service.name, 'production'), image: service.image + '@' + service.digest,
          deployedDigest: service.digest, deploymentId: 'switch-production' } : observed) });
    }
    if (command.action === 'registry-ci-keys-list' || command.action === 'registry-ci-key-create' || command.action === 'registry-ci-key-revoke') {
      ciKeyCalls += 1;
      if (command.action === 'registry-ci-keys-list') return Response.json([ciKey]);
      if (command.action === 'registry-ci-key-create') {
        assert.deepEqual(command.body, { label: ciKey.label, repository: ciKey.repository });
        return Response.json({ ...ciKey, password });
      }
      return command.body.keyId === ciKey.id ? Response.json(true) : new Response(null, { status: 404 });
    }
    if (command.action === 'registry-release-status' || command.action === 'registry-release-sync') {
      assert.deepEqual(command.body, original.receipt);
      if (command.action === 'registry-release-status') return Response.json({ state: 'available' });
      syncs += 1;
      return Response.json({ state: 'syncing' });
    }
    if (command.action === 'registry-keys-list' || command.action === 'registry-key-create' || command.action === 'registry-key-revoke') {
      keyCalls += 1;
      assert.deepEqual(command.action === 'registry-keys-list' ? command.body : command.body.receipt, original.receipt);
      if (!keysEnabled) return new Response(null, { status: 409 });
      if (command.action === 'registry-keys-list') return Response.json([key]);
      if (command.action === 'registry-key-create') {
        assert.deepEqual(command.body.input, { label: key.label });
        return Response.json({ ...key, password });
      }
      return command.body.keyId === key.id ? Response.json(true) : new Response(null, { status: 404 });
    }
    if (command.action !== 'marketplace-verify-install') return new Response(null, { status: 404 });
    if (offline) return new Response(null, { status: 503 });
    acquisitions += 1;
    const selected = [next, baseline, successor].find(({ release }) => release.version === command.body.release.version)!;
    assert.deepEqual(command.body.release, selected.release);
    assert.equal(command.body.target.id, instanceId);
    return Response.json({ receipt: selected.receipt, plan: selected.plan });
  });
  const railway = new FakeInfraProvider({ name: 'railway' });
  const app = await createKernel({
    identity: defaultIdentityConfig(identity), identityKeys: [identity.jwk], infrastructure: [railway],
    store: { driver: 'memory' }, server: { port: 0 },
    extensions: buildCapabilities({ build: { version: null, commit: 'c'.repeat(40), buildTime: at }, customerLaunch: worker }),
  });
  t.after(() => disposeKernel(app));
  const owner = await app.store.resolvePerson({ issuer: identity.issuer, subject: 'owner' });
  const member = await app.store.resolvePerson({ issuer: identity.issuer, subject: 'member' });
  assert.ok(owner.ok && member.ok);
  assert.ok((await app.store.seedInstallationTeam({ id: teamId, name: 'workspace', personId: owner.value.person.id })).ok);
  assert.ok((await app.store.putTeamMember({ teamId, personId: member.value.person.id, role: 'member' })).ok);
  const inserted = await app.store.recordMarketplaceInstall({
    id: instanceId, teamId, provider: 'railway', template: platformId, name: 'portal', state: 'pending',
    desiredPlanHash: original.plan.planHash, createdAt: at, updatedAt: at,
  }, { receipt: original.receipt, plan: original.plan });
  assert.ok(inserted.ok);

  const readState = railway.readState.bind(railway);
  let digestDrift = true;
  t.mock.method(railway, 'readState', async (id: string): Promise<StateSnapshot> => {
    const snapshot = await readState(id);
    return { ...snapshot, services: snapshot.services.map((service) => ({ ...service,
      name: physicalServiceName(service.name, service.environment), deploymentId: 'initial-' + service.environment,
      deployedDigest: digestDrift ? 'sha256:' + 'f'.repeat(64) : service.image.split('@')[1]!,
    })) };
  });
  const instance = '/api/v1/instances/' + instanceId;
  const path = instance + '/release-updates';
  const request = (url: string, body?: object, subject = 'owner', method = body ? 'POST' : 'GET') => fetch('http://127.0.0.1:' + app.server.address.port + url, {
    method,
    headers: { authorization: 'Bearer ' + signToken(identity, { scope: 'platfolio.user', subject }), 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const registry = instance + '/registry-release';
  assert.deepEqual(await (await request(registry)).json(), { state: 'available' });
  assert.equal((await request(registry, {}, 'member')).status, 403);
  assert.equal((await request(registry, {}, 'outsider')).status, 404);
  assert.equal(syncs, 0);
  const sync = await request(registry, {});
  assert.equal(sync.status, 202);
  assert.deepEqual(await sync.json(), { state: 'syncing' });
  assert.equal(syncs, 1);
  assert.deepEqual((await app.store.getMarketplaceInstall(teamId, 'portal'))?.receipt, original.receipt);

  const keyPath = instance + '/registry-keys';
  assert.equal((await request(keyPath, undefined, 'member')).status, 403);
  assert.equal((await request(keyPath, { label: key.label }, 'outsider')).status, 404);
  assert.equal((await request(keyPath + '/' + key.id, undefined, 'member', 'DELETE')).status, 403);
  assert.equal((await request(keyPath + '/invalid-id', undefined, 'owner', 'DELETE')).status, 404);
  assert.equal((await request(keyPath, { label: ' ' })).status, 400);
  assert.equal(keyCalls, 0);
  assert.equal((await request(keyPath)).status, 409);
  assert.equal((await request(keyPath, { label: key.label })).status, 409);
  keysEnabled = true;
  const issued = await request(keyPath, { label: key.label });
  assert.equal(issued.status, 201, await issued.clone().text());
  assert.equal(issued.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await issued.json(), { ...key, password });
  assert.deepEqual(await (await request(keyPath)).json(), [key]);
  assert.equal((await request(keyPath + '/' + randomUUID(), undefined, 'owner', 'DELETE')).status, 404);
  assert.equal((await request(keyPath + '/' + key.id, undefined, 'owner', 'DELETE')).status, 204);
  const ciPath = '/api/v1/teams/' + teamId + '/registry-ci-keys';
  const ciInput = { label: ciKey.label, repository: ciKey.repository };
  assert.equal((await request(ciPath, undefined, 'member')).status, 403);
  assert.equal((await request(ciPath, ciInput, 'outsider')).status, 404);
  assert.equal((await request(ciPath, { ...ciInput, repository: 'org/other' })).status, 400);
  assert.equal((await request(ciPath + '/' + ciKey.id, undefined, 'member', 'DELETE')).status, 403);
  assert.equal(ciKeyCalls, 0);
  const ciIssued = await request(ciPath, ciInput);
  assert.equal(ciIssued.status, 201);
  assert.equal(ciIssued.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await ciIssued.json(), { ...ciKey, password });
  assert.deepEqual(await (await request(ciPath)).json(), [ciKey]);
  assert.equal((await request(ciPath + '/' + ciKey.id, undefined, 'owner', 'DELETE')).status, 204);
  const audit = await request('/api/v1/audit?limit=20');
  assert.equal(audit.status, 200);
  const auditBody = await audit.text();
  assert.match(auditBody, /marketplace.registry.key.create/);
  assert.match(auditBody, /marketplace.registry.key.revoke/);
  assert.ok(auditBody.includes(key.id));
  assert.ok(!auditBody.includes(password));
  const teamAudit = await request('/api/v1/teams/' + teamId + '/activity');
  assert.equal(teamAudit.status, 200);
  const teamAuditBody = await teamAudit.text();
  assert.match(teamAuditBody, /registry.ci.key.create/);
  assert.match(teamAuditBody, /registry.ci.key.revoke/);
  assert.ok(teamAuditBody.includes(ciKey.id));
  assert.ok(!teamAuditBody.includes(password));

  assert.equal((await request(instance + '/hosting/apply', {})).status, 200);
  const installed = await request(instance);
  assert.equal(installed.status, 200);
  assert.deepEqual((await installed.json() as SuccessOf<'getInstance'>).environments.map(({ environment, state }) =>
    [environment, state]).sort(), [['production', 'live'], ['staging', 'live']]);
  const payload = { release: next.release, expectedRelease: original.release, idempotencyKey: randomUUID() };
  assert.equal((await request(path + '/stage', payload, 'member')).status, 403);
  assert.equal((await request(path + '/stage', payload, 'outsider')).status, 404);
  assert.equal((await request(path + '/stage', { ...payload, token: 'unrecognized-field' })).status, 400);
  assert.equal((await request(path + '/stage', payload)).status, 409, 'configured images cannot substitute for a deployed digest');
  assert.equal(acquisitions, 0);
  digestDrift = false;
  const response = await request(path + '/stage', payload);
  assert.equal(response.status, 202, await response.clone().text());
  const recorded = await response.json() as SuccessOf<'stageMarketplaceRelease'>;
  assert.equal(recorded.state, 'recorded');
  assert.equal(recorded.receiptId, next.receipt.id);
  assert.deepEqual(await (await request(path + '/stage', payload)).json(), recorded);
  assert.equal(acquisitions, 1);
  assert.equal((await request(path + '/stage', { ...payload, expectedRelease: next.release })).status, 409);
  const status = await request(path + '/' + recorded.id, undefined, 'member');
  assert.equal(status.status, 200, await status.clone().text());
  const saved = await status.json() as SuccessOf<'getMarketplaceReleaseUpdate'>;
  assert.deepEqual(saved.active?.release, original.release);
  assert.equal(saved.active?.services[0]?.deploymentId, 'initial-staging');
  assert.equal((await request(path + '/' + recorded.id, undefined, 'outsider')).status, 404);
  const promote = { expectedRelease: original.release, idempotencyKey: randomUUID(), stagingOperationId: recorded.id };
  assert.equal((await request(path + '/promote', promote)).status, 409);

  const evidence = { ...saved.active!, release: next.release, receiptId: next.receipt.id, planHash: next.plan.planHash,
    services: [{ name: 'api', digest: 'sha256:' + 'b'.repeat(64), deploymentId: 'verified-stage' }] };
  assert.equal((await app.store.verifyMarketplaceReleaseUpdate(instanceId, recorded.id, { ...evidence, services: saved.active!.services })).ok, false);
  const applyPath = path + '/' + recorded.id + '/apply';
  assert.equal((await request(applyPath, {}, 'member')).status, 403);
  assert.equal((await request(applyPath, {}, 'outsider')).status, 404);
  assert.equal((await request(applyPath, {})).status, 409);
  const provider = await app.store.createInstance({ teamId, name: 'identity', template: 'identity', state: 'live' });
  assert.ok(provider.ok);
  const providerInstanceId = provider.value.id;
  assert.ok((await app.store.ensureCapabilityOffer({ instanceId: providerInstanceId, teamId, capability: 'identity',
    outputs: [{ output: 'issuer', kind: 'url', state: 'issued-and-placed' }] })).ok);
  assert.ok((await app.store.ensureCapabilityBinding({ consumerInstanceId: instanceId, capability: 'identity', providerInstanceId,
    destinations: [{ output: 'issuer', into: ['OIDC_ISSUER'] }], boundBy: 'owner', boundAt: at })).ok);
  assert.ok(await app.store.reserveIdentityClient({ teamId, consumerInstanceId: instanceId, providerInstanceId,
    environment: 'staging', providerEnvironment: 'staging', boundAt: at, clientType: 'public' }));
  placementReady = true;
  assert.equal((await request(applyPath, {})).status, 503);
  assert.deepEqual((await app.store.getMarketplaceReleasePin(instanceId, 'staging'))?.release, original.release);
  unhealthy = false;
  const applied = await request(applyPath, {});
  assert.equal(applied.status, 200, await applied.clone().text());
  const result = await applied.json() as SuccessOf<'applyStagingMarketplaceRelease'>;
  assert.deepEqual(result.active?.release, next.release);
  assert.equal(result.active?.services[0]?.deploymentId, 'switch-2');
  assert.deepEqual(await (await request(applyPath, {})).json(), result);
  assert.equal(switchCalls, 2);
  const recovery = instance + '/recovery-checkpoints/staging';
  assert.equal((await request(recovery, undefined, 'member')).status, 403);
  assert.equal((await request(recovery, undefined, 'outsider')).status, 404);
  assert.equal(recoveryCalls, 0);
  const recoveryRead = await request(recovery);
  assert.equal(recoveryRead.status, 200, await recoveryRead.clone().text());
  const inventory = await recoveryRead.json() as SuccessOf<'readStagingRecoveryCheckpoints'>;
  assert.equal(inventory.pin.release.version, next.release.version);
  assert.deepEqual(inventory.checkpoints, []);
  recoveryBackup.createdAt = new Date().toISOString();
  const recoveryInput = { backupId: recoveryBackup.id, expectedPin: inventory.pin, writeCutoff: inventory.pin.verifiedAt };
  assert.equal((await request(recovery, { ...recoveryInput, secret: 'unexpected' })).status, 400);
  assert.equal((await request(recovery, { ...recoveryInput, expectedPin: { ...inventory.pin, release: original.release } })).status, 409);
  assert.equal(recoveryCalls, 1);
  assert.equal((await request(recovery, { ...recoveryInput, backupId: 'backup-production' })).status, 409);
  retainedRecoveryImageMissing = true;
  const missingImage = await request(recovery, recoveryInput);
  assert.equal(missingImage.status, 409);
  assert.match(await missingImage.text(), /retained image/);
  assert.deepEqual(await app.store.listMarketplaceRecoveryCheckpoints(instanceId), []);
  retainedRecoveryImageMissing = false;
  const checkpoint = await request(recovery, recoveryInput);
  assert.equal(checkpoint.status, 200, await checkpoint.clone().text());
  const recoveryRecord = await checkpoint.json() as SuccessOf<'recordStagingRecoveryCheckpoint'>;
  assert.equal(recoveryRecord.pin.planHash, next.plan.planHash);
  assert.equal(recoveryRecord.backup.id, recoveryBackup.id);
  assert.deepEqual(await (await request(recovery, recoveryInput)).json(), recoveryRecord);
  assert.equal(recoveryCalls, 4);
  const recovered = await request(recovery);
  assert.deepEqual((await recovered.json() as SuccessOf<'readStagingRecoveryCheckpoints'>).checkpoints, [recoveryRecord]);
  const overview = await request(path, undefined, 'member');
  assert.equal(overview.status, 200);
  assert.deepEqual((await overview.json() as SuccessOf<'readStagingMarketplaceRelease'>).rollback, original.release);
  const promotion = await request(path + '/promote', promote);
  assert.equal(promotion.status, 202, await promotion.clone().text());
  const cancelledCandidate = await promotion.json() as SuccessOf<'promoteMarketplaceRelease'>;
  const cancelled = await request(path + '/' + cancelledCandidate.id + '/cancel-promotion', {});
  assert.equal(cancelled.status, 200, await cancelled.clone().text());
  assert.ok((await cancelled.json() as SuccessOf<'cancelMarketplacePromotion'>).operation.cancelledAt);
  assert.equal((await request(path + '/' + cancelledCandidate.id + '/apply-production', {})).status, 409);
  assert.equal((await request(path + '/promote', { ...promote, expectedRelease: next.release, idempotencyKey: randomUUID() })).status, 409);
  const production = await request(path + '/promote', { ...promote, idempotencyKey: randomUUID() });
  assert.equal(production.status, 202, await production.clone().text());
  const operation = await production.json() as SuccessOf<'promoteMarketplaceRelease'>;
  const applyProduction = path + '/' + operation.id + '/apply-production';
  assert.equal((await request(applyProduction, {}, 'member')).status, 403);
  assert.equal((await request(applyProduction, {}, 'outsider')).status, 404);
  assert.equal((await request(path + '/' + recorded.id + '/apply-production', {})).status, 404);
  const missing = await request(applyProduction, {});
  assert.equal(missing.status, 409, await missing.clone().text());
  assert.match(await missing.text(), /required service binding/);
  assert.equal(promotionCalls, 0);
  assert.ok(await app.store.reserveIdentityClient({ teamId, consumerInstanceId: instanceId, providerInstanceId,
    environment: 'production', providerEnvironment: 'production', boundAt: at, clientType: 'public' }));
  placementReady = false;
  assert.equal((await request(applyProduction, {})).status, 409, 'unplaced identity must block deployment');
  assert.equal(promotionCalls, 0);
  placementReady = true;
  const stale = await request(applyProduction, {});
  assert.equal(stale.status, 409);
  assert.match(await stale.text(), /Staging no longer runs/);
  assert.deepEqual((await app.store.getMarketplaceReleasePin(instanceId, 'production'))?.release, original.release);
  promotionDrift = false;
  const started = new Promise<void>((resolve) => { startPromotion = resolve; });
  let complete: () => void = () => {};
  finishPromotion = new Promise<void>((resolve) => { complete = resolve; });
  const running = request(applyProduction, {});
  await started;
  try {
    assert.equal((await request(applyProduction, {})).status, 409);
    assert.equal((await request(path + '/' + operation.id + '/cancel-promotion', {})).status, 409);
  } finally { complete(); }
  const promoted = await running;
  assert.equal(promoted.status, 200, await promoted.clone().text());
  const deployed = await promoted.json() as SuccessOf<'applyProductionMarketplaceRelease'>;
  assert.equal(deployed.operation.state, 'verified');
  assert.equal(deployed.active?.services[0]?.digest, result.active?.services[0]?.digest);
  assert.equal(deployed.active?.services[0]?.deploymentId, 'switch-production');
  assert.deepEqual(await (await request(applyProduction, {})).json(), deployed);
  assert.equal(promotionCalls, 2);
  const opening = await request(path + '/rollback', { release: original.release, expectedRelease: next.release, idempotencyKey: randomUUID() });
  assert.equal(opening.status, 202, await opening.clone().text());
  const rollback = await opening.json() as SuccessOf<'rollbackStagingMarketplaceRelease'>;
  assert.equal(rollback.action, 'restore');
  assert.equal(rollback.checkpointId, undefined);
  const rolledBack = await request(path + '/' + rollback.id + '/apply', {});
  assert.equal(rolledBack.status, 200, await rolledBack.clone().text());
  assert.deepEqual((await rolledBack.json() as SuccessOf<'applyStagingMarketplaceRelease'>).active?.release, original.release);
  assert.deepEqual((await app.store.getMarketplaceReleasePin(instanceId, 'production'))?.release, next.release);
  const restore = await request(path + '/restore', {
    release: next.release, expectedRelease: original.release, environment: 'staging', checkpointId: randomUUID(), idempotencyKey: randomUUID(),
  });
  assert.equal(restore.status, 409, await restore.clone().text());

  const databasesBefore = (await readState(instanceId)).services.filter(({ name }) => name === 'app-db');
  assert.ok(databasesBefore.length > 0);
  assert.equal((await request(instance + '/redeploy', { environment: 'staging' })).status, 202);
  const pinned = await app.store.getMarketplaceInstall(teamId, 'portal');
  assert.deepEqual(pinned?.receipt, original.receipt);
  const afterRedeploy = (await readState(instanceId)).services;
  const workloads = afterRedeploy.filter(({ name }) => name === 'api');
  assert.equal(workloads.length, original.plan.environments.length);
  assert.ok(workloads.every(({ image }) => image === original.receipt.release.images[0]));
  assert.deepEqual(afterRedeploy.filter(({ name }) => name === 'app-db'), databasesBefore);

  async function stage(release: typeof original.release, expectedRelease: typeof original.release) {
    return request(path + '/stage', { release, expectedRelease, idempotencyKey: randomUUID() });
  }
  const seeded = await stage(baseline.release, original.release);
  assert.equal(seeded.status, 202, await seeded.clone().text());
  const seededId = (await seeded.json() as SuccessOf<'stageMarketplaceRelease'>).id;
  const seededApply = await request(path + '/' + seededId + '/apply', {});
  assert.equal(seededApply.status, 200, await seededApply.clone().text());
  const gated = await stage(successor.release, baseline.release);
  assert.equal(gated.status, 409);
  assert.match(await gated.text(), /Rehearse a restore/);
  recoveryBackup.id = 'backup-schema-one';
  recoveryBackup.createdAt = new Date().toISOString();
  const baselineInventory = await (await request(recovery)).json() as SuccessOf<'readStagingRecoveryCheckpoints'>;
  const capture = await request(recovery, { backupId: recoveryBackup.id, expectedPin: baselineInventory.pin, writeCutoff: baselineInventory.pin.verifiedAt });
  assert.equal(capture.status, 200, await capture.clone().text());
  const baselineCheckpoint = await capture.json() as SuccessOf<'recordStagingRecoveryCheckpoint'>;
  assert.deepEqual(baselineCheckpoint.data, probeData);
  const prepare = (expectedRelease: typeof original.release) => request(path + '/restore', {
    release: baseline.release, expectedRelease, environment: 'staging', checkpointId: baselineCheckpoint.id, idempotencyKey: randomUUID(),
  });
  const rehearsing = await prepare(baseline.release);
  assert.equal(rehearsing.status, 202, await rehearsing.clone().text());
  const rehearsalPath = path + '/' + (await rehearsing.json() as SuccessOf<'restoreMarketplaceRelease'>).id + '/apply-restore';
  assert.equal((await request(rehearsalPath, {}, 'member')).status, 403);
  assert.equal((await request(rehearsalPath, {})).status, 409);
  restoredVolume = 'restore-first-volume';
  const rehearsed = await request(rehearsalPath, {});
  assert.equal(rehearsed.status, 200, await rehearsed.clone().text());
  const rehearsedEvidence = await rehearsed.json() as SuccessOf<'applyMarketplaceRecoveryRestore'>;
  assert.equal(rehearsedEvidence.active?.recovery?.volumeInstanceId, restoredVolume);
  const migrated = await stage(successor.release, baseline.release);
  assert.equal(migrated.status, 202, await migrated.clone().text());
  const migratedId = (await migrated.json() as SuccessOf<'stageMarketplaceRelease'>).id;
  const migration = await request(path + '/' + migratedId + '/apply', {});
  assert.equal(migration.status, 200, await migration.clone().text());
  assert.equal((await request(path + '/promote', { expectedRelease: next.release, stagingOperationId: migratedId, idempotencyKey: randomUUID() })).status, 409);
  assert.equal((await request(path + '/rollback', { release: baseline.release, expectedRelease: successor.release, idempotencyKey: randomUUID() })).status, 409);
  offline = true;
  const recovering = await prepare(successor.release);
  assert.equal(recovering.status, 202, await recovering.clone().text());
  const recoveryPath = path + '/' + (await recovering.json() as SuccessOf<'restoreMarketplaceRelease'>).id + '/apply-restore';
  restoredVolume = 'restore-offline-volume';
  const offlineResult = await request(recoveryPath, {});
  assert.equal(offlineResult.status, 200, await offlineResult.clone().text());
  const evidenceOffline = await offlineResult.json() as SuccessOf<'applyMarketplaceRecoveryRestore'>;
  assert.deepEqual(evidenceOffline.active?.release, baseline.release);
  const lastRestoreCalls = restoreCalls;
  assert.deepEqual(await (await request(recoveryPath, {})).json(), evidenceOffline);
  assert.equal(restoreCalls, lastRestoreCalls);
});
