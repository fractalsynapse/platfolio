import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadSpec, validateResponse } from '@platfolio/api-contract';
import { MemoryStore } from '@platfolio/contracts';
import type { IntegrationRevision, IntegrationSubmission, IntegrationSwitch } from '../../../packages/contracts/src/integration-state.ts';
import type { components } from '@platfolio/api-contract/product-types';
import { stagingDeliveryJournal, stagingDeliveryOperationId, stagingDeliveryReconciler } from '../src/staging-delivery.ts';

type Model = components['schemas'];
type Options = Parameters<typeof stagingDeliveryReconciler>[0];
const api = loadSpec(readFileSync(new URL('../../../design/openapi.yaml', import.meta.url), 'utf8'));
const packageName = '@platfolio/server';
const commit = 'a'.repeat(40);
const digest = 'sha256:' + 'b'.repeat(64);
const build = { receiptId: 'server-42-1', runId: '42', attempt: 1, commit };

async function fixture() {
  const backing = new MemoryStore();
  const team = await backing.createTeam({ name: 'rehearsal-fixture' });
  assert(team.ok);
  const target = { teamId: team.value.id, fleetId: 'fleet-1', spokeId: 'spoke-1', workspaceSite: 'https://rehearsal.example.test' };
  const scope = { kind: 'team', teamId: target.teamId } as const;
  const candidate = {
    id: 'submission-1', status: 'in_review',
    release: { id: 'signed-release', candidate: { manifestDigest: digest } },
  } as IntegrationSubmission;
  const pin = { kind: 'release', releaseId: 'workspace-release', digest, recipeDigest: digest, sourceCommit: commit } as const;
  const selection = { predecessor: 'prior-placement', installer: { pin,
    packageReleaseId: pin.releaseId, artifact: 'https://artifacts.example.test/workspace.json', installerDigest: digest,
    profileDigest: digest } };
  let current: IntegrationRevision = { id: 'prior', releaseId: 'stable-release', scope, package: packageName, revision: 7,
    changeId: 'prior-change', state: 'enabled', installationRole: 'hub', actorId: 'prior-owner', changedAt: new Date(0).toISOString() };
  let applied: IntegrationSwitch | undefined;
  let now = 1_000;
  let workspaceJob: Model['Operation'] | undefined;
  const controls = { currentHead: true, workspaceRequired: true, fleetVerified: false,
    nativeBlocker: false, available: true, ready: true, changePlacement: false,
    handoffReady: true, installed: false, movePlacement: false, calls: [] as string[] };
  const source: Options['source'] = {
    target, latest: async () => build, current: async () => controls.currentHead,
    workspaceRequired: async () => controls.workspaceRequired,
    async workspace() { controls.calls.push('verify installer'); },
    async intake() { throw new Error('Intake is exercised by the staging candidate tests'); },
  };
  const journal = stagingDeliveryJournal(backing.serverRunners, 'staging-hub', source, () => now);
  const options: Options = {
    source, journal, installationId: 'staging-hub', site: 'https://hub.example.test', clock: () => now,
    store: { getTeam: backing.getTeam.bind(backing),
      getTeamMember: async (teamId, personId) => teamId === target.teamId && ['staging-owner', 'staging-member'].includes(personId)
        ? { ok: true, value: { teamId, personId, role: personId === 'staging-owner' ? 'owner' : 'member', addedAt: new Date(now).toISOString() } }
        : backing.getTeamMember(teamId, personId),
      runtimeIntegrations: {
      ...backing.runtimeIntegrations,
      async current() { return current; },
      async applied(change) { return applied?.changeId === change.changeId ? current : undefined; },
      async release(id) { return id === candidate.release.id ? candidate.release : undefined; },
    } },
    admission: {
      async prepare() { controls.calls.push('verify candidate'); return candidate; },
      async admit() { controls.calls.push('admit'); return true; },
    },
    runtime: {
      async available() { return controls.available; },
      async change(change, fence) {
        if (!await fence?.()) return { kind: 'stale' };
        controls.calls.push('activate');
        applied = change;
        current = { ...current, releaseId: change.releaseId, changeId: change.changeId, revision: current.revision + 1 };
        return { kind: 'changed', revision: current };
      },
    },
    fleet: {
      async reviewStagingRollout(_team, _release, fleets) {
        assert.deepEqual(fleets, [target.fleetId]);
        return { digest: 'fleet-review-digest',
          descriptions: ['Review 1 enrolled runners at fleet revision 1.', 'Target native descriptor fixture.', 'Target proxy fixture.'] };
      },
      async activated(_revision, _team, actor, fence) {
        assert.equal(actor, undefined);
        assert.deepEqual(fence, { fleetId: target.fleetId, digest: 'fleet-review-digest' });
        controls.calls.push('assign');
        return true;
      },
      async observeStagingRollout() {
        if (!controls.calls.includes('assign')) return;
        return { id: 'fleet-rollout-1', complete: controls.fleetVerified,
          firstBlocker: controls.nativeBlocker ? { code: 'service_unreachable', message: 'Host failed.' } : undefined };
      },
    },
    workspace: {
      async ready() { return controls.ready; },
      async select() {
        if (!controls.ready) return;
        return { ...selection, placementId: controls.movePlacement ? 'different-placement' : 'staging-placement', predecessor: controls.changePlacement ? 'new-placement' : selection.predecessor,
          ...(controls.installed ? { verifiedOperationId: 'owner-reviewed-operation' } : {}) };
      },
      async enqueue(_target, operationId, activation, approved, fence) {
        assert.equal(activation, stagingDeliveryOperationId(build.receiptId));
        assert.deepEqual(approved, { ...selection, placementId: 'staging-placement' });
        if (!controls.handoffReady || !await fence()) return;
        controls.calls.push('update workspace');
        workspaceJob = { id: operationId, planId: operationId, scope: { installationId: options.installationId },
          action: 'update_private_workspace', state: 'applying', createdAt: new Date(0).toISOString(),
          updatedAt: new Date(0).toISOString(), blockers: [], evidence: [],
          link: { rel: 'operation', href: options.site + '/dashboard/operations/' + operationId } };
        return { status: 202, body: workspaceJob, location: workspaceJob.link.href };
      },
      async observe(_target, operationId) {
        const observed = workspaceJob?.id === operationId ? workspaceJob :
          controls.installed && operationId === 'owner-reviewed-operation' ? {
            id: operationId, planId: operationId, scope: { installationId: options.installationId },
            action: 'update_private_workspace', state: 'succeeded' as const, createdAt: new Date(0).toISOString(),
            updatedAt: new Date(0).toISOString(), observed: pin, blockers: [], evidence: [],
            link: { rel: 'operation', href: options.site + '/dashboard/operations/' + operationId },
          } : undefined;
        if (observed) return { status: 202, body: observed, location: observed.link.href };
      },
    },
  };
  return { target, controls, options, status: () => journal.status(target.teamId, build.receiptId),
    advanceTime: () => { now += 200_000; },
    verifyWorkspace: () => { workspaceJob = { ...workspaceJob!, state: 'succeeded', observed: pin }; } };
}

test('a verified staging build waits for the fleet and resumes one workspace update after restart', async () => {
  const f = await fixture();
  await stagingDeliveryReconciler(f.options).tick();
  assert.equal((await f.status())?.state, 'updating_runners');
  assert.deepEqual(f.controls.calls, ['verify candidate', 'verify installer', 'admit', 'activate', 'assign']);
  f.controls.fleetVerified = true;
  const afterRestart = stagingDeliveryReconciler(f.options);
  await afterRestart.tick();
  assert.equal((await f.status())?.state, 'updating_workspace');
  await afterRestart.tick();
  for (const operationId of [stagingDeliveryOperationId(build.receiptId), 'staging-delivery-workspace-' + build.receiptId]) {
    const reply = await afterRestart.operation('staging-owner', operationId);
    assert(reply);
    assert.deepEqual(validateResponse(api, 'getOperation', reply.status, reply.body), { ok: true, errors: [] });
    assert.equal(reply.location, reply.body.link.href);
  }
  assert(await afterRestart.operation('staging-member', stagingDeliveryOperationId(build.receiptId)));
  assert.equal(await afterRestart.operation('staging-member', 'staging-delivery-workspace-' + build.receiptId), undefined);
  f.verifyWorkspace();
  await afterRestart.tick();
  assert.equal((await f.status())?.state, 'verified');
  f.advanceTime();
  await afterRestart.tick();
  assert.equal(f.controls.calls.filter(call => call === 'update workspace').length, 1);
  assert.equal(await f.options.journal.status('other-team', build.receiptId), undefined);
  assert.equal(await afterRestart.operation('outside-account', stagingDeliveryOperationId(build.receiptId)), undefined);
});

test('a stale branch, changed placement and failed fleet all stop further staging work', async () => {
  const stale = await fixture();
  stale.controls.currentHead = false;
  await stagingDeliveryReconciler(stale.options).tick();
  assert.deepEqual(stale.controls.calls, []);
  for (const blocker of ['placement', 'move', 'host', 'superseded'] as const) {
    const f = await fixture();
    const work = stagingDeliveryReconciler(f.options);
    await work.tick();
    f.controls.fleetVerified = true;
    f.controls.changePlacement = blocker === 'placement' || blocker === 'move';
    f.controls.movePlacement = f.controls.installed = blocker === 'move';
    f.controls.nativeBlocker = blocker === 'host';
    f.controls.currentHead = blocker !== 'superseded';
    await work.tick();
    const status = await f.status();
    assert.equal(status?.state, 'blocked');
    assert.match(status?.firstBlocker?.message ?? '', blocker === 'host' ? /Host failed/ :
      blocker === 'superseded' ? /superseded/ : /placement/);
    assert.equal(f.controls.calls.includes('update workspace'), false);
  }
});

test('a Server-only staging build verifies the fleet without queuing a workspace update', async () => {
  const f = await fixture();
  f.controls.workspaceRequired = false;
  f.controls.fleetVerified = true;
  await stagingDeliveryReconciler(f.options).tick();
  assert.equal((await f.status())?.state, 'verified');
  assert.equal(f.controls.calls.includes('verify installer'), false);
  assert.equal(f.controls.calls.includes('update workspace'), false);
});

test('temporary readiness and handoff gaps keep the same signed candidate pending until it can update', async () => {
  const f = await fixture();
  f.controls.ready = false;
  await stagingDeliveryReconciler(f.options).tick();
  assert.equal((await f.status())?.state, 'verifying');
  assert.match((await f.status())?.firstBlocker?.message ?? '', /retry/i);
  assert.deepEqual(f.controls.calls, []);

  f.controls.ready = true;
  f.advanceTime();
  await stagingDeliveryReconciler(f.options).tick();
  f.controls.fleetVerified = true;
  f.controls.ready = false;
  await stagingDeliveryReconciler(f.options).tick();
  assert.equal((await f.status())?.state, 'updating_workspace');

  f.controls.ready = true;
  f.controls.handoffReady = false;
  f.advanceTime();
  await stagingDeliveryReconciler(f.options).tick();
  assert.equal((await f.status())?.state, 'updating_workspace');
  assert.match((await f.status())?.firstBlocker?.message ?? '', /retry/i);

  f.controls.handoffReady = true;
  f.advanceTime();
  await stagingDeliveryReconciler(f.options).tick();
  f.verifyWorkspace();
  await stagingDeliveryReconciler(f.options).tick();
  assert.equal((await f.status())?.state, 'verified');
  assert.equal(f.controls.calls.filter(call => call === 'update workspace').length, 1);
});

test('the same signed workspace already verified on the reviewed placement is reused', async () => {
  const f = await fixture();
  const work = stagingDeliveryReconciler(f.options);
  await work.tick();
  f.controls.fleetVerified = true;
  f.controls.changePlacement = true;
  f.controls.installed = true;
  await work.tick();
  assert.equal((await f.status())?.state, 'verified');
  assert.equal(f.controls.calls.includes('update workspace'), false);
  const operation = await work.operation('staging-owner', stagingDeliveryOperationId(build.receiptId));
  assert(operation?.body.evidence.some(event => event.link?.href.endsWith('/owner-reviewed-operation')));
});

test('a persistently unavailable workspace stops at the rollout deadline', async () => {
  const f = await fixture();
  f.controls.ready = false;
  const work = stagingDeliveryReconciler(f.options);
  await work.tick();
  for (let i = 0; i < 8; i++) f.advanceTime();
  await work.tick();
  assert.equal((await f.status())?.state, 'blocked');
  assert.match((await f.status())?.firstBlocker?.message ?? '', /deadline/i);
  assert.deepEqual(f.controls.calls, []);
});
