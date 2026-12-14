import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCiInstallationSnapshot, runCiSpokeOperation, type CiInstallationSnapshot } from '../../../scripts/ci-spoke-operation.ts';
import { githubInstallationJournal, readCiSpokeInputs } from '../../../scripts/github-installation-journal.ts';
import type { InstallationAuthorization } from '../../contracts/src/installation-provider.ts';

const workspaceId = '11c11111-1111-4111-8111-111111111111';
const projectId = '22c22222-2222-4222-8222-222222222222';
const commit = '1'.repeat(40);
const review = { workspaceId, name: 'platfolio-spoke', team: 'team', tag: '1.2.3', workflowRevision: '6'.repeat(40),
  githubEnvironment: 'platfolio-spoke', recipeDigest: '2'.repeat(64), templateId: 'installer', images: [], mounts: [] };
const inventoryDigest = 'sha256:' + '3'.repeat(64);
const placementDigest = 'sha256:' + '4'.repeat(64);
const providerOrigin = (service: string) => 'https://' + service + '.up.railway.app';
const origins = { api: providerOrigin('api'), site: providerOrigin('site'),
  identity: providerOrigin('auth'), registry: providerOrigin('registry') };
const verifier = { verifier: 'fixture', salt: 'fixture' };

function fixture() {
  const snapshots: CiInstallationSnapshot[] = [];
  const f = {
    projectCreates: 0, placements: 0, upgrades: 0,
    interrupt: 'none' as 'none' | 'create' | 'place', inventoryDigest, placementDigest,
    async dispatch(command: 'plan' | 'apply' | 'resume', expectedReview?: string,
      change: Partial<typeof review> = {}, source = commit) {
      return runCiSpokeOperation({ command, ...(expectedReview ? { expectedReview } : {}), commit: source,
        review: { ...review, ...change }, authorization,
        journal: {
          async latest() {
            const payload = snapshots.at(-1);
            return payload && { sha: commit, payload };
          },
          async save(row) {
            readCiInstallationSnapshot(row);
            snapshots.push(structuredClone(row));
            return snapshots.length;
          },
        },
        async launchCredentials() { return { ...verifier, ownerEmail: 'example@example.test', identityAdministrator: verifier }; },
        async step() {},
        async verifyProjectAbsent() { assert.equal(f.projectCreates, 0); },
      });
    },
  };
  const authorization: InstallationAuthorization = {
    expires: Infinity, workspaces: [{ id: workspaceId, name: 'Workspace' }],
    async launch() { assert.fail('CI must always reconcile the journaled launch'); },
    async recover(input, observer, prior) {
      assert.deepEqual(input.environments, ['production']);
      if (!prior.projectCreateSubmitted) {
        assert.equal(f.projectCreates, 0);
        await prior.beforeProjectCreate?.();
        f.projectCreates++;
        if (f.interrupt === 'create') throw new Error('lost create response');
      }
      assert.equal(f.projectCreates, 1);
      await observer.project(projectId);
      if (!prior.submitted.length) {
        assert.equal(f.placements, 0);
        await prior.beforeWrite('production');
        f.placements++;
        if (f.interrupt === 'place') throw new Error('lost placement response');
      }
      assert.equal(f.placements, 1);
      await observer.addresses?.('production', origins);
    },
    async inspectRemoval(target) {
      assert.equal(target.projectId, projectId);
      return { digest: f.inventoryDigest, placementDigest: f.placementDigest, services: [], volumes: [], domains: [] };
    },
    async maintain(target, action, observer) {
      assert.equal(target.projectId, projectId);
      assert.deepEqual(action, { action: 'update', environment: 'production' });
      f.upgrades++;
      await observer.addresses?.('production', origins);
    },
  };
  return f;
}

for (const interrupt of ['create', 'place'] as const) {
  test('resumes after a lost ' + interrupt + ' response without duplicating Railway resources', async () => {
    const f = fixture();
    const plan = await f.dispatch('plan');
    assert.equal(f.projectCreates, 0);
    f.interrupt = interrupt;
    await assert.rejects(f.dispatch('apply', plan.reviewId), /lost .* response/);
    await assert.rejects(f.dispatch('plan'), /Resume the submitted review/);
    await assert.rejects(f.dispatch('apply', plan.reviewId), /already submitted/);
    f.interrupt = 'none';
    const deployed = await f.dispatch('resume', plan.reviewId);
    assert.equal(deployed.projectId, projectId);
    assert.deepEqual(deployed.origins, origins);
    assert.equal(f.projectCreates, 1);
    assert.equal(f.placements, 1);
  });
}

test('rejects a changed release, checkout, target or approval before a provider write', async () => {
  const f = fixture();
  const plan = await f.dispatch('plan');
  await assert.rejects(f.dispatch('apply', 'wrong-review'), /exact review ID/);
  await assert.rejects(f.dispatch('apply', plan.reviewId, { tag: '2.0.0' }), /exact review ID/);
  await assert.rejects(f.dispatch('apply', plan.reviewId, { name: 'different' }), /exact review ID/);
  await assert.rejects(f.dispatch('apply', plan.reviewId, {}, '9'.repeat(40)), /exact review ID/);
  assert.equal(f.projectCreates, 0);
});

test('checks the original project and storage throughout an upgrade', async () => {
  const f = fixture();
  const initial = await f.dispatch('plan');
  await f.dispatch('apply', initial.reviewId);
  const tag = { tag: '1.2.4' };
  const upgrade = await f.dispatch('plan', undefined, tag);
  assert.equal(upgrade.projectId, projectId);
  f.placementDigest = 'sha256:' + '9'.repeat(64);
  await assert.rejects(f.dispatch('apply', upgrade.reviewId, tag), /installed resources changed/);
  assert.equal(f.upgrades, 0);
  f.placementDigest = placementDigest;
  assert.equal((await f.dispatch('apply', upgrade.reviewId, tag)).state, 'ready');
  assert.equal(f.projectCreates, 1);
  assert.equal(f.placements, 1);
  assert.equal(f.upgrades, 1);
});

test('saves and reads a scoped GitHub Deployments checkpoint', async () => {
  let record: Record<string, unknown> | undefined;
  const journal = githubInstallationJournal({
    repository: 'platfolio-fixtures/operator', commit, token: 'fixture', target: workspaceId + '/platfolio',
    validate: readCiInstallationSnapshot,
    async request(url, init) {
      assert.equal(new URL(String(url)).hostname, 'api.github.com');
      if (!init?.body) return Response.json(record ? [record] : []);
      const body = JSON.parse(String(init.body));
      assert.equal(body.ref, commit);
      assert.equal(body.auto_merge, false);
      record = { sha: commit, id: 123, task: body.task, environment: body.environment, payload: body.payload };
      return Response.json(record, { status: 201 });
    },
  });
  assert.equal(await journal.latest(), undefined);
  const row = await fixture().dispatch('plan');
  assert.equal(await journal.save(row), 123);
  assert.deepEqual((await journal.latest())?.payload, row);
  assert.ok(!JSON.stringify(record).includes('email'));
});

test('rejects credentials and unknown properties in committed spoke settings', () => {
  const settings = 'version: 1\nworkspaceId: ' + workspaceId + '\nteam: team\nname: platfolio\n';
  assert.equal(readCiSpokeInputs(settings).name, 'platfolio');
  assert.throws(() => readCiSpokeInputs(settings + 'token: prohibited\n'), /spoke configuration/);
});
