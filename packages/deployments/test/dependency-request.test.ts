import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { SpokeServiceRequest } from '../../contracts/src/spoke-service-requests.ts';
import { samplePlan, type Store } from '@platfolio/contracts';
import { incomingServiceRequestId } from '../../contracts/src/service-binding-peer.ts';
import { queuedAppDeployment, type AppDeploymentIntent, type AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import { MemoryStore } from '../../contracts/src/memory-store.ts';
import type { ServiceDraft } from '../../contracts/src/service-drafts.ts';
import { applyLocalDependencyReview, approvedDependencyRequest, previewLocalDependencyReview } from '../src/dependency-request.ts';
import { deploymentExecution } from '../src/deployment-execution.ts';
import type { DeploymentReview, ReadConnection } from '../src/deployment-reviews.ts';

test('a shared dependency uses only the exact approved request for the app environment', async () => {
  const scope = { installationId: 'spoke', teamId: 'team', appId: 'app', environment: 'production' };
  const startedAt = '2026-12-23T00:00:00.000Z';
  const approved: SpokeServiceRequest = {
    id: 'request', requestId: 'request', key: 'fixture', direction: 'outgoing', scope, consumer: scope,
    serviceId: 'shared-storage', contractVersion: '1.0.0', peerId: 'storage-spoke', appName: 'Consumer', teamName: 'Team',
    startedAt, receipt: { id: 'relay', acceptedAt: startedAt },
    decision: { choice: 'approve', messageId: 'approval', at: startedAt },
  };
  let saved = approved;
  const requests = { async get(input: { installationId: string; id: string }) {
    return input.installationId === scope.installationId && input.id === approved.id ? saved : undefined;
  } };
  const store = { serviceRequests: requests as Store['serviceRequests'] };
  assert.deepEqual(await approvedDependencyRequest(store, scope, 'request', 'storage@1'), {
    requestId: 'request', serviceId: 'shared-storage', contractVersion: '1.0.0', providerId: 'storage-spoke', approvalId: 'approval',
  });
  assert.equal(await approvedDependencyRequest(store, { ...scope, environment: 'staging' }, 'request', 'storage@1'), undefined);
  assert.equal(await approvedDependencyRequest(store, { ...scope, teamId: 'other-team' }, 'request', 'storage@1'), undefined);
  assert.equal(await approvedDependencyRequest(store, scope, 'other-request', 'storage@1'), undefined);
  saved = { ...approved, consumer: { ...scope, appId: 'another-app' } };
  assert.equal(await approvedDependencyRequest(store, scope, 'request', 'storage@1'), undefined);
  saved = { ...approved, placement: 'revoked' };
  assert.equal(await approvedDependencyRequest(store, scope, 'request', 'storage@1'), undefined);
  const { decision: _, ...pending } = approved;
  saved = pending;
  assert.equal(await approvedDependencyRequest(store, scope, 'request', 'storage@1'), undefined);
});


test('a same-spoke grant pins the team, publication and current provider deployment', async (t) => {
  const consumer = { installationId: 'spoke', teamId: 'team', appId: randomUUID(), environment: 'staging' };
  const provider = { ...consumer, appId: 'tree', environment: 'production' };
  const startedAt = '2026-12-23T00:00:00.000Z';
  let service: ServiceDraft = { ...provider, id: 'tree-provider', input: { capability: 'storage', version: '1.0.0',
    name: 'Shared storage', availability: 'connect_running', audience: 'workspace' },
    publication: { planId: 'publication', publishedAt: startedAt } };
  let deployment: AppDeploymentRecord = { ...provider, id: 'deployment', state: 'succeeded', action: 'deploy',
    actorId: 'owner', revision: 1, attempts: 1, createdAt: startedAt, updatedAt: startedAt,
    providerHostname: 'fixture.up.railway.app', observed: [{ service: 'tree', deploymentId: 'instance', digest: 'sha256:' + 'aa'.repeat(32) }] };
  let outgoing: SpokeServiceRequest = { direction: 'outgoing', id: 'request', requestId: 'request', key: 'request',
    scope: consumer, consumer, serviceId: service.id, contractVersion: service.input.version, peerId: provider.installationId,
    appName: 'Consumer', teamName: 'Workspace', startedAt,
    decision: { choice: 'approve', messageId: 'approval', at: startedAt, providerPublicationId: 'publication',
      providerDeployment: { id: deployment.id, revision: deployment.revision } } };
  let incoming: SpokeServiceRequest = { ...outgoing, direction: 'incoming', scope: provider,
    id: incomingServiceRequestId(provider.installationId, provider.installationId, outgoing.id) };
  const serviceRequests = { async get({ id }: { id: string }) {
    return id === outgoing.id ? outgoing : id === incoming.id ? incoming : undefined;
  }, async update({ id }, personId, change) {
    assert.equal(personId, 'owner');
    const saved = change(id === incoming.id ? incoming : outgoing);
    if (saved && id === incoming.id) incoming = saved;
    if (saved && id === outgoing.id) outgoing = saved;
    return saved;
  } } as Store['serviceRequests'];
  const serviceDrafts = { async publishedService() { return service; } } as unknown as Store['serviceDrafts'];
  const store = { serviceRequests, serviceDrafts, async latestAppDeployment() { return deployment; },
    async hasAppRemovalFence() { return false; } };
  const grant = () => approvedDependencyRequest(store, consumer, outgoing.id, 'storage@1');
  const installed = await grant();
  assert.ok(installed);
  const retain = () => approvedDependencyRequest(store, consumer, outgoing.id, 'storage@1', installed);
  deployment = { ...deployment, providerIssuesCredentials: true, providerService: 'tree' };
  const credentialApproval = () => approvedDependencyRequest(store, consumer, outgoing.id, 'storage@1', undefined, true);
  assert.deepEqual((await credentialApproval())?.local?.credentialProvider,
    { appId: provider.appId, environment: provider.environment, service: 'tree' });
  assert.deepEqual(installed.local, {
    publicationId: 'publication', deploymentId: 'deployment', origin: 'https://fixture.up.railway.app',
  });
  assert.equal(await approvedDependencyRequest(store, consumer, outgoing.id, 'oidc@1'), undefined);
  const providerDeployment = deployment;
  deployment = { ...providerDeployment, id: 'replacement-deployment' };
  assert.equal(await credentialApproval(), undefined);
  deployment = providerDeployment;
  const original = service;
  service = { ...original, input: { ...original.input, capability: 'identity' } };
  assert.deepEqual((await approvedDependencyRequest(store, consumer, outgoing.id, 'oidc@1'))?.local?.identityProvider,
    { appId: provider.appId, environment: provider.environment });
  service = { ...original, teamId: 'other' };
  assert.equal(await grant(), undefined);
  service = { ...original, publication: { planId: 'replacement', publishedAt: startedAt } };
  assert.equal(await grant(), undefined);
  service = original;
  const beforeUpdate = deployment;
  deployment = { ...deployment, id: 'replacement-deployment', revision: 2 };
  assert.equal(await grant(), undefined);
  assert.deepEqual(await retain(), installed);
  deployment = { ...deployment, providerHostname: 'changed.up.railway.app' };
  assert.equal(await retain(), undefined);
  deployment = beforeUpdate;
  incoming = { ...incoming, placement: 'revoked' };
  assert.equal(await grant(), undefined);
  assert.equal(await retain(), undefined);

  delete outgoing.decision;
  incoming = { ...outgoing, direction: 'incoming', scope: provider, id: incoming.id };
  const reviewStore = { ...store,
    async getTeamMember(teamId: string, personId: string) {
      return { ok: true as const, value: { teamId, personId, addedAt: startedAt,
        role: personId === 'owner' ? 'owner' as const : 'member' as const } };
    },
    async withAppDeploymentExecution<T>(appId: string, run: () => Promise<T>) {
      assert.equal(appId, provider.appId);
      return run();
    },
  };
  assert.equal(await previewLocalDependencyReview(reviewStore, consumer, 'member', outgoing.id, 'storage@1', 'combined'), undefined);
  const combined = await previewLocalDependencyReview(reviewStore, consumer, 'owner', outgoing.id, 'storage@1', 'combined');
  assert.ok(combined);
  assert.equal(await grant(), undefined);
  deployment = { ...deployment, revision: 2 };
  assert.equal(await applyLocalDependencyReview(reviewStore, consumer, 'owner', combined), false);
  assert.equal(incoming.decision, undefined);
  deployment = { ...deployment, revision: 1 };
  assert.equal(await applyLocalDependencyReview(reviewStore, consumer, 'owner', combined), true);
  assert.equal(await applyLocalDependencyReview(reviewStore, consumer, 'owner', combined), true);
  assert.deepEqual(await grant(), combined.approval);

  delete outgoing.decision;
  incoming = { ...outgoing, direction: 'incoming', scope: provider, id: incoming.id };
  service = { ...original, input: { ...original.input, capability: 'identity' } };
  const identity = await previewLocalDependencyReview(reviewStore, consumer, 'owner', outgoing.id, 'oidc@1', 'identity-review');
  assert.ok(identity);
  assert.equal(await applyLocalDependencyReview(reviewStore, consumer, 'owner', identity, async () => false), false);
  assert.equal(incoming.decision, undefined);
  assert.equal(await applyLocalDependencyReview(reviewStore, consumer, 'owner', identity, async (scope, id) => {
    assert.deepEqual(scope, { ...provider, personId: 'owner' });
    assert.equal(id, deployment.id);
    return true;
  }), true);

  service = original;
  delete outgoing.decision;
  incoming = { ...outgoing, direction: 'incoming', scope: provider, id: incoming.id };
  const managed = await previewLocalDependencyReview(reviewStore, consumer, 'owner', outgoing.id, 'storage@1', 'credential-review', true);
  assert.ok(managed?.approval.local?.credentialProvider);
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const id = randomUUID();
  const digest = 'sha256:' + 'ac'.repeat(32);
  const plan = samplePlan({ instanceId: consumer.appId, teamId: consumer.teamId, provider: 'railway' });
  plan.environments = [{ ...plan.environments[0]!, name: consumer.environment }];
  const review: DeploymentReview = { kind: 'deployment', mappingRevision: 'current', providerTarget: 'fixture-workspace', providerPlan: plan,
    plan: { id, digest, expiresAt, action: 'deploy', approval: 'human', blockers: [], changes: [], evidence: [],
      targetConnection: 'railway', scope: consumer, review: { rel: 'review', href: 'https://workspace.example/review' } },
    localDependencyReviews: [managed], dependencyPlacements: [{ id: 'data', capability: 'storage@1', adapterDigest: digest,
      placement: { mode: 'shared', ...managed.approval }, credentialOutputs: { token: 'secret' },
      inputs: [{ service: plan.environments[0]!.services[0]!.name, input: 'STORAGE_TOKEN', output: 'token' }] }] };
  const saved = { id, teamId: consumer.teamId, actorId: 'owner', requestKey: id, intentDigest: digest, digest, expiresAt, document: review };
  let queued: AppDeploymentRecord | undefined;
  const executionStore = Object.assign(new MemoryStore(), reviewStore, {
    async findAppDraft() { return { id: consumer.appId, slug: 'consumer', kind: 'hosted_application' as const }; },
    async listAppEnvironments() { return [{ name: consumer.environment, revision: 'current', mappings: {} }]; },
    async latestAppDeployment({ appId }: { appId: string }) { return appId === provider.appId ? deployment : undefined; },
    async withAppDeploymentExecution<T>(_appId: string, run: () => Promise<T>) { return run(); },
    async readWorkspaceReview() { return saved; },
    async readAppDeployment() { return queued; },
    async reserveAppDeployment(intent: AppDeploymentIntent) { return queued = queuedAppDeployment(intent); },
    async pendingAppDeployments() { return queued?.state === 'queued' ? [queued] : []; },
    async writeAppDeployment(next: AppDeploymentRecord) { return queued = next; },
  });
  const readConnection: ReadConnection = async () => ({ id: 'railway', integrationId: 'railway', status: 'verified',
    allowedResources: ['fixture-workspace'] } as Awaited<ReturnType<ReadConnection>>);
  let dispatched = false;
  const unused = async () => assert.fail('Expected only the reviewed installation worker apply');
  const execution = deploymentExecution(executionStore, 'https://workspace.example', consumer.teamId, readConnection, {
    checkVolumes: unused, restore: unused, stage: unused, stageBuild: unused, promote: unused,
    redeploy: unused, rollback: unused, observe: unused,
    async apply(_target, _plan, placements) {
      assert.deepEqual(placements, review.dependencyPlacements);
      assert.deepEqual(await credentialApproval(), managed.approval);
      dispatched = true;
      return undefined;
    },
  });
  t.after(execution.close);
  assert.equal((await execution.apply(review, saved, 'approved-deployment')).status, 202);
  for (let attempt = 0; attempt < 20 && !dispatched && queued?.state !== 'failed'; attempt++) await delay(10);
  assert.equal(dispatched, true, queued?.reason);
});
