import assert from 'node:assert/strict';
import { test } from 'node:test';
import { samplePlan } from '@platfolio/contracts';
import { fixtureOciAcquisition } from './fixtures/oci-acquisition.ts';
import { memoryAppCheckpoints } from '../../../packages/contracts/src/app-checkpoint-journal.ts';
import type { AppDraft } from '../../../packages/contracts/src/app-draft.ts';
import type { AppDeploymentRecord } from '../../../packages/contracts/src/app-deployment.ts';
import { acquiredDeployment } from '../../../packages/deployments/src/acquired-release.ts';
import type { DeploymentReview } from '../../../packages/deployments/src/deployment-reviews.ts';
import { prepareAppHandover } from '../../../packages/deployments/src/handover-subject.ts';

test('preparation binds an acquired package to the verified release, registry, owner, and recipient', async () => {
  const acquired = fixtureOciAcquisition({ staging: true });
  const pin = acquiredDeployment(acquired)?.source;
  assert.ok(pin?.recipeDigest && pin.kind === 'release');
  const [published] = acquired.acquisition.release.images;
  assert.ok(published);
  const [image, digest] = published.split('@');
  assert.ok(image && digest);
  const teamId = acquired.receipt.teamId;
  const appId = 'ae72f9be-b9c1-4537-919a-c6d05e48d4b9';
  const deploymentId = 'ee9e6b7c-8f81-4b0e-964f-8a5eb87694cc';
  const environment = 'staging';
  const at = '2026-11-25T15:06:30Z';
  const address = { teamId, appId, environment, personId: 'fixture-owner' };
  const app: AppDraft = { id: appId, teamId, authorId: address.personId, slug: 'starter-web-oci',
    operationId: deploymentId, displayName: 'Starter Web', kind: 'hosted_application', requestDigest: pin.digest, inputDigest: pin.digest,
    createdAt: at, acquisition: { receiptId: acquired.receipt.id, releaseId: acquired.receipt.releaseId, recipeDigest: pin.recipeDigest } };
  const applied: AppDeploymentRecord = { id: deploymentId, teamId, actorId: address.personId, appId,
    environment, action: 'deploy', state: 'succeeded', createdAt: at, updatedAt: at, revision: 2, attempts: 1,
    projectId: 'fixture-project', observed: [{ service: 'web', digest, deploymentId: 'fixture-runtime-deployment' }] };
  const plan = samplePlan({ teamId, instanceId: appId, provider: 'railway', planHash: 'b'.repeat(64) });
  const place = plan.environments.find(({ name }) => name === environment)!;
  place.databases = [];
  place.services = [{ ...place.services[0]!, name: 'web', image, digest, env: [], secrets: [] }];
  plan.environments = [place];
  const review: DeploymentReview = { kind: 'deployment', providerPlan: plan, providerTarget: 'fixture-workspace', mappingRevision: 'original',
    plan: { id: deploymentId, scope: { teamId, installationId: 'fixture-installation', appId, environment }, action: 'deploy',
      approval: 'human', digest: pin.digest, expiresAt: at, proposed: pin, targetConnection: 'railway', blockers: [], changes: [] } };
  const roles = new Map([['fixture-owner', 'owner'], ['fixture-recipient', 'member']] as const);
  const store: Parameters<typeof prepareAppHandover>[0] = {
    async getTeamMember(_team, personId) {
      const role = roles.get(personId as 'fixture-owner' | 'fixture-recipient');
      return role ? { ok: true, value: { teamId, personId, role, addedAt: at } }
        : { ok: false, code: 'not-found', what: 'member', id: personId };
    },
    async latestAppDeployment() { return current; },
    async readAppDeploymentEvidence({ id }) { if (id === current.id) return { record: current, review }; },
    async findAppDraft() { return app; },
    async readSpokeAcquisition() { return acquired; },
    async readAppBuild() { return undefined; },
    appCheckpoints: memoryAppCheckpoints(),
  };
  let verified = false;
  let current = applied;
  let connected = true;
  let duringVerification: (() => void) | undefined;
  const alias = 'registry.fixture.test/retained/starter-web:0.1.0';
  const prepare = prepareAppHandover(store, {
    connection: async () => connected ? { id: 'railway', integrationId: 'railway', teamId, status: 'verified', allowedResources: ['fixture-workspace'] } : undefined,
    domains: async () => [],
    images: async (subject) => {
      assert.equal(subject.target.artifact?.receiptId, acquired.receipt.id);
      assert.equal(subject.pin.services[0]?.digest, digest);
      duringVerification?.();
      return verified ? { web: alias + '@' + digest } : undefined;
    },
  });
  const selection = { destination: 'compose-rehearsal', recipientId: 'fixture-recipient', expectedAppliedDigest: pin.digest };
  assert.equal((await prepare({ ...address, personId: 'different-team' }, selection)).status, 404);
  assert.equal((await prepare({ ...address, personId: 'fixture-recipient' }, selection)).status, 403);
  assert.equal((await prepare(address, { ...selection, recipientId: 'unrelated-account' })).status, 422);
  assert.equal((await prepare(address, { ...selection, expectedAppliedDigest: 'changed' })).status, 409);
  assert.equal((await prepare(address, selection)).status, 422);
  verified = true;
  const ready = await prepare(address, selection);
  assert.equal(ready.status, 200, JSON.stringify(ready));
  if (ready.status !== 200) assert.fail('Expected the reviewed package');
  assert.deepEqual(ready.pin, pin);
  assert.equal(ready.deploymentId, deploymentId);
  assert.ok(ready.bundle.files.includes('publisher-hosting.yaml'));
  assert.match(ready.bundle.digest, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual((await prepare(address, selection)), ready);

  duringVerification = () => { current = { ...applied, id: 'ccfa9485-f867-40d5-ad94-57c21d15228e' }; };
  assert.deepEqual(await prepare(address, selection), {
    status: 409, reason: 'Open the current applied deployment and review the handover again.',
  });
  duringVerification = () => { current = { ...applied, revision: applied.revision + 1 }; };
  current = applied;
  assert.deepEqual(await prepare(address, selection), {
    status: 409, reason: 'Open the current applied deployment and review the handover again.',
  });
  duringVerification = () => { connected = false; };
  current = applied;
  current = applied;
  assert.deepEqual(await prepare(address, selection), {
    status: 422, reason: 'Reconnect the original hosting workspace before preparing the handover.',
  });
  duringVerification = () => { roles.delete('fixture-recipient'); };
  connected = true;
  assert.deepEqual(await prepare(address, selection), {
    status: 422, reason: 'Choose a current member of this team as the next operator.',
  });
  duringVerification = () => { roles.delete('fixture-owner'); };
  roles.set('fixture-recipient', 'member');
  assert.deepEqual(await prepare(address, selection), { status: 404 });
});
