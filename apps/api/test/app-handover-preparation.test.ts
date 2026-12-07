import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MemoryStore, samplePlan } from '@platfolio/contracts';
import { appHandoverReviews } from '@platfolio/deployments/handover';
import { fixtureOciAcquisition } from './fixtures/oci-acquisition.ts';
import { memoryAppCheckpoints } from '../../../packages/contracts/src/app-checkpoint-journal.ts';
import type { AppDraft } from '../../../packages/contracts/src/app-draft.ts';
import type { AppDeploymentRecord } from '../../../packages/contracts/src/app-deployment.ts';
import { memoryAppHandoverArchives } from '../../../packages/contracts/src/app-handover-archive.ts';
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
  const store: Parameters<typeof prepareAppHandover>[0] = {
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
  let alias = 'registry.fixture.test/retained/starter-web:0.1.0';
  const prepare = prepareAppHandover(store, {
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
  assert.ok(ready.bundle.files.includes('publisher-hosting.yaml'));
  assert.match(ready.bundle.digest, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual((await prepare(address, selection)), ready);

  const archives = memoryAppHandoverArchives({ readWorkspaceReview: journal.readWorkspaceReview.bind(journal), ...store }, clock);
  const handover = appHandoverReviews({ readWorkspaceReview: journal.readWorkspaceReview.bind(journal),
    reserveWorkspaceReview: journal.reserveWorkspaceReview.bind(journal), findWorkspaceReviewByRequest: journal.findWorkspaceReviewByRequest.bind(journal),
    appHandoverArchives: archives }, prepare, () => time);
  const [preview, repeated] = await Promise.all([handover.preview(address, selection, 'handover-first-preview'),
    handover.preview(address, selection, 'handover-first-preview')]);
  assert.equal(preview.status, 200);
  assert.deepEqual(repeated, preview);
  if (preview.status !== 200) assert.fail('Expected a saved review');
  const { id, digest: planDigest, selection: reviewed } = preview.review;
  assert.equal(reviewed.archiveDigest, ready.bundle.digest);
  assert.equal(reviewed.filename, ready.bundle.filename);
  assert.equal(reviewed.deploymentRevision, applied.revision);
  assert.deepEqual(reviewed.source, { kind: 'release', version: '0.1.0' });
  assert.deepEqual(reviewed.images, [{ service: 'web', digest }]);
  assert.ok(!('archive' in reviewed));
  assert.equal((await handover.preview(address, { ...selection, destination: 'different-destination' }, 'handover-first-preview')).status, 409);
  const approvalId = randomUUID();
  assert.equal((await handover.publish(address, id, approvalId)).status, 409);
  assert.ok(await journal.approveWorkspaceReview(id, owner, planDigest, approvalId, clock()));
  assert.equal((await handover.publish({ ...address, personId: recipient }, id, approvalId)).status, 404);
  assert.equal((await handover.publish({ ...address, environment: 'production' }, id, approvalId)).status, 404);
  const download = { ...address, id, personId: recipient, environment } as const;
  const previousAlias = alias;
  alias = 'registry.fixture.test/another-path/starter-web:0.1.0';
  assert.equal((await handover.publish(address, id, approvalId)).status, 409);
  assert.equal(await archives.read(download), undefined);
  alias = previousAlias;
  const result = await handover.publish(address, id, approvalId);
  assert.equal(result.status, 200);
  assert.deepEqual((await archives.read(download))?.archive, ready.bundle.archive);
  assert.deepEqual((await archives.read({ ...download, personId: owner }))?.archive, ready.bundle.archive);
  assert.equal(await archives.read({ ...download, personId: teammate }), undefined);
  const originalSummary = await archives.summarize(download);
  assert.deepEqual(originalSummary, { id, selection: reviewed, publishedAt: clock() });
  const confirmed = await archives.recordDestination(download, { archiveDigest: reviewed.archiveDigest, destination: reviewed.destination,
    checks: { checksums: true, data: 'not-applicable', identity: 'not-applicable', health: true } });
  assert.ok(confirmed);
  assert.equal(confirmed.recipientId, recipient);
  assert.equal(confirmed.recordedAt, clock());
  assert.equal(current, applied);
  const expiring = await handover.preview(address, selection, 'handover-expiring-preview');
  if (expiring.status !== 200) assert.fail('Expected a second review');
  const expiringApproval = randomUUID();
  assert.ok(await journal.approveWorkspaceReview(expiring.review.id, owner, expiring.review.digest, expiringApproval, clock()));
  connected = false;
  time += 60 * 60_000;
  assert.deepEqual(await handover.publish(address, id, approvalId), result);
  assert.deepEqual(await archives.summarize(download), { ...originalSummary, verification: confirmed });
  assert.equal((await handover.publish(address, expiring.review.id, expiringApproval)).status, 409);
  assert.equal(await archives.read({ ...download, id: expiring.review.id }), undefined);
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
  assert.equal(await archives.read(download), undefined);
  assert.equal(await archives.readDestination(download), undefined);
  assert.deepEqual(await archives.readDestination({ ...download, personId: owner }), confirmed);
  assert.ok((await journal.putTeamMember({ teamId, personId: recipient, role: 'member' })).ok);
  assert.ok((await journal.putTeamMember({ teamId, personId: teammate, role: 'owner' })).ok);
  duringVerification = () => journal.changeTeamMember(teamId, teammate, owner, null);
  assert.deepEqual(await prepare(address, selection), { status: 404 });
});
