import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MemoryStore, samplePlan } from '@platfolio/contracts';
import { registryHandover } from '@platfolio/deployments/registry-handover';
import { fixtureOciAcquisition } from './fixtures/oci-acquisition.ts';
import { memoryAppCheckpoints } from '../../../packages/contracts/src/app-checkpoint-journal.ts';
import type { AppDraft } from '../../../packages/contracts/src/app-draft.ts';
import type { AppDeploymentRecord } from '../../../packages/contracts/src/app-deployment.ts';
import { HandoverSelectionSchema } from '../../../packages/contracts/src/handover-evidence.ts';
import { memoryRegistryHandovers } from '../../../packages/contracts/src/registry-handover-store.ts';
import { acquiredDeployment } from '../../../packages/deployments/src/acquired-release.ts';
import type { DeploymentReview } from '../../../packages/deployments/src/deployment-reviews.ts';
import { prepareHandoverSubject } from '../../../packages/deployments/src/handover-subject.ts';

test('preparation binds a registry handover to the verified release, owner, and named recipient', async () => {
  const acquired = fixtureOciAcquisition({ staging: true });
  const pin = acquiredDeployment(acquired)?.source;
  assert.ok(pin?.recipeDigest && pin.kind === 'release');
  const [published] = acquired.acquisition.release.images;
  assert.ok(published);
  const [image, digest] = published.split('@');
  assert.ok(image && digest);
  const appId = 'ae72f9be-b9c1-4537-919a-c6d05e48d4b9';
  const deploymentId = 'ee9e6b7c-8f81-4b0e-964f-8a5eb87694cc';
  const environment = 'staging';
  const at = '2026-11-25T15:06:30Z';
  let time = Date.parse(at);
  const clock = () => new Date(time).toISOString();
  const journal = new MemoryStore({ now: clock });
  const team = await journal.createTeam({ name: 'handover-workspace' });
  assert.ok(team.ok);
  const teamId = team.value.id;
  async function member(subject: string, role: 'owner' | 'member') {
    const result = await journal.resolvePerson({ issuer: 'https://identity.fixture.test', subject });
    assert.ok(result.ok);
    const personId = result.value.person.id;
    assert.ok((await journal.putTeamMember({ teamId, personId, role })).ok);
    return personId;
  }
  const [owner, recipient, teammate] = await Promise.all([member('owner', 'owner'), member('recipient', 'member'), member('teammate', 'member')]);
  const address = { teamId, appId, environment, personId: owner };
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
  const store: Parameters<typeof prepareHandoverSubject>[0] = {
    getTeamMember: journal.getTeamMember.bind(journal),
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
  let duringVerification: (() => void | Promise<unknown>) | undefined;
  const alias = 'registry.fixture.test/retained/starter-web:0.1.0';
  const prepare = prepareHandoverSubject(store, {
    connection: async () => connected ? { id: 'railway', integrationId: 'railway', teamId, status: 'verified', allowedResources: ['fixture-workspace'] } : undefined,
    domains: async () => [],
    images: async (subject) => {
      assert.equal(subject.target.artifact?.receiptId, acquired.receipt.id);
      assert.equal(subject.pin.services[0]?.digest, digest);
      await duringVerification?.();
      return verified ? { web: alias + '@' + digest } : undefined;
    },
  }, () => time);
  const selection = { destination: 'compose-rehearsal', recipientId: recipient, expectedAppliedDigest: pin.digest };
  assert.equal((await prepare({ ...address, personId: 'different-team' }, selection)).status, 404);
  assert.equal((await prepare({ ...address, personId: recipient }, selection)).status, 403);
  assert.equal((await prepare(address, { ...selection, recipientId: 'unrelated-account' })).status, 422);
  assert.equal((await prepare(address, { ...selection, expectedAppliedDigest: 'changed' })).status, 409);
  assert.equal((await prepare(address, selection)).status, 422);
  verified = true;
  const ready = await prepare(address, selection);
  assert.equal(ready.status, 200, JSON.stringify(ready));
  if (ready.status !== 200) assert.fail('Expected the reviewed package');
  assert.deepEqual(ready.pin, pin);
  assert.equal(ready.deploymentId, deploymentId);
  assert.ok(ready.contents.files['publisher-hosting.yaml']);
  assert.deepEqual(await prepare(address, selection), ready);
  const readWorkspaceReview = journal.readWorkspaceReview.bind(journal);
  const registryHandovers = memoryRegistryHandovers({ readWorkspaceReview, ...store }, clock);
  const installationId = 'fixture-installation';
  const handover = registryHandover({ getTeamMember: store.getTeamMember,
    reserveWorkspaceReview: journal.reserveWorkspaceReview.bind(journal),
    findWorkspaceReviewByRequest: journal.findWorkspaceReviewByRequest.bind(journal), registryHandovers },
  prepare, installationId, 'https://spoke.fixture.test', () => time);
  const requestKey = 'handover-first-preview';
  const [preview, repeated] = await Promise.all([handover.plan(address, selection, requestKey), handover.plan(address, selection, requestKey)]);
  assert.equal(preview.status, 201);
  assert.deepEqual(repeated, preview);
  const { id, digest: planDigest, handover: details } = preview.body;
  assert.deepEqual(details?.source, { kind: 'release', releaseId: pin.releaseId, platformId: acquired.acquisition.release.platformId, version: '0.1.0' });
  assert.deepEqual(details?.images, [{ service: 'web', digest }]);
  assert.equal((await handover.plan(address, { ...selection, destination: 'different-destination' }, requestKey)).status, 409);
  const saved = await readWorkspaceReview(id, owner);
  assert.ok(saved);
  const reviewed = HandoverSelectionSchema.parse(saved.document);
  const approvalId = randomUUID();
  const accessing = { ...address, id, installationId, personId: recipient };
  assert.equal((await handover.apply(reviewed, saved, approvalId)).status, 409);
  const approved = await journal.approveWorkspaceReview(id, owner, planDigest, approvalId, clock());
  assert.ok(approved);
  const report = { digest: planDigest, destination: selection.destination,
    checks: { images: [{ service: 'web', digest }], data: 'not_applicable', identity: 'not_applicable',
      dependencies: 'not_applicable', health: true } } as const;
  const confirmation = { ...report, checks: { ...report.checks, images: [...report.checks.images] } };
  assert.equal((await handover.confirm(accessing, confirmation)).status, 404);
  assert.equal((await handover.read(accessing)).status, 404);
  const result = await handover.apply(reviewed, approved, approvalId);
  assert.equal(result.status, 202);
  const opened = await handover.read(accessing);
  assert.equal(opened.status, 200);
  assert.equal(opened.body.canRecordVerification, true);
  assert.ok(opened.body.documents.some(({ name }) => name === 'compose.yaml'));
  assert.equal((await handover.read({ ...accessing, personId: teammate })).status, 404);
  assert.equal((await handover.read({ ...accessing, installationId: 'another-spoke' })).status, 404);
  assert.equal((await handover.confirm({ ...accessing, personId: owner }, confirmation)).status, 404);
  assert.equal((await handover.confirm(accessing, { ...confirmation, destination: 'different-destination' })).status, 409);
  const confirmed = await handover.confirm(accessing, confirmation);
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.recipientId, recipient);
  assert.equal(confirmed.body.recordedAt, clock());
  assert.deepEqual(await handover.confirm(accessing, confirmation), confirmed);
  assert.equal(current, applied);

  const expiring = await handover.plan(address, selection, 'handover-expiring-preview');
  assert.equal(expiring.status, 201);
  const expiringId = expiring.body.id;
  const expiringApproval = randomUUID();
  const scheduled = await journal.approveWorkspaceReview(expiringId, owner, expiring.body.digest, expiringApproval, clock());
  assert.ok(scheduled);
  connected = false;
  time += 60 * 60_000;
  const replayed = await handover.apply(reviewed, approved, approvalId);
  assert.equal(replayed.status, 202);
  assert.equal(replayed.body.id, result.body.id);
  assert.equal((await handover.apply(HandoverSelectionSchema.parse(scheduled.document), scheduled, expiringApproval)).status, 409);
  assert.equal((await handover.read({ ...accessing, id: expiringId })).status, 404);
  connected = true;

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
  assert.deepEqual(await prepare(address, selection), {
    status: 422, reason: 'Reconnect the original hosting workspace before preparing the handover.',
  });
  duringVerification = () => journal.changeTeamMember(teamId, owner, recipient, null);
  connected = true;
  assert.deepEqual(await prepare(address, selection), {
    status: 422, reason: 'Choose a current member of this team as the next operator.',
  });
  assert.equal((await handover.read(accessing)).status, 404);
  assert.equal((await handover.confirm(accessing, confirmation)).status, 404);
  const ownerView = await handover.read({ ...accessing, personId: owner });
  assert.equal(ownerView.status, 200);
  assert.deepEqual(ownerView.body.verification, confirmed.body);
  assert.ok((await journal.putTeamMember({ teamId, personId: recipient, role: 'member' })).ok);
  assert.ok((await journal.putTeamMember({ teamId, personId: teammate, role: 'owner' })).ok);
  duringVerification = () => journal.changeTeamMember(teamId, teammate, owner, null);
  assert.deepEqual(await prepare(address, selection), { status: 404 });
});
