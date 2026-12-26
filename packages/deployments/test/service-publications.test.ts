import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MemoryStore } from '@platfolio/contracts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import type { ServiceDraft } from '../../contracts/src/service-drafts.ts';
import { servicePublications } from '../src/service-publications.ts';

test('a same-spoke running service can be offered from an exact reviewed Compose image', async () => {
  const store = new MemoryStore();
  const owner = await store.resolvePerson({ issuer: 'https://identity.example.test', subject: 'owner' });
  assert.ok(owner.ok);
  const personId = owner.value.person.id;
  const address = { personId, installationId: 'fixture-spoke', teamId: 'fixture-team', appId: randomUUID(), environment: 'production' };
  assert.ok((await store.seedInstallationTeam({ id: address.teamId, personId, name: 'fixture-team', displayName: 'Fixture team' })).ok);
  const time = new Date().toISOString();
  const imageDigest = 'sha256:' + 'a'.repeat(64);
  let record: AppDeploymentRecord = {
    id: randomUUID(), actorId: personId, teamId: address.teamId, appId: address.appId, environment: address.environment,
    action: 'deploy', state: 'succeeded', attempts: 1, revision: 1, createdAt: time, updatedAt: time,
    projectId: 'fixture-project', providerHostname: 'fixture-provider.example.test',
    observed: [{ service: 'tree', digest: imageDigest, deploymentId: 'fixture-deployment' }],
  };
  let draft: ServiceDraft = {
    id: randomUUID(), installationId: address.installationId, teamId: address.teamId, appId: address.appId, environment: address.environment,
    input: { name: 'Shared storage', capability: 'storage', version: '1.0.0', audience: 'workspace', availability: 'connect_running' },
  };
  store.latestAppDeployment = async () => record;
  store.readAppDeploymentEvidence = async () => ({
    record,
    review: { kind: 'deployment', plan: {}, providerPlan: {
      teamId: address.teamId, instanceId: address.appId, environments: [{ name: address.environment, services: [{ name: 'tree', digest: imageDigest }] }],
    } },
  });
  store.serviceDrafts.list = async () => [draft];

  const publications = servicePublications(store, address.installationId, 'https://spoke.example.test');
  const input = { serviceId: draft.id, contractVersion: draft.input.version };
  const planned = await publications.plan(address, input, randomUUID());
  assert.equal(planned.status, 201);
  assert.deepEqual(planned.body.blockers, []);

  const localDraft = draft;
  draft = { ...localDraft, input: { ...localDraft.input, audience: 'allowed_teams', allowedHubTeamIds: ['other-team'] } };
  const external = await publications.plan(address, input, randomUUID());
  assert.equal(external.status, 201);
  assert.ok(external.body.blockers.some(({ code }) => code === 'precondition_failed'));

  draft = { ...localDraft, input: { ...localDraft.input, availability: 'deploy_release' } };
  const release = await publications.plan(address, input, randomUUID());
  assert.equal(release.status, 201);
  assert.deepEqual(release.body.blockers.map(({ code }) => code), ['precondition_failed']);

  draft = localDraft;
  record = { ...record, observed: [{ service: 'tree', digest: 'sha256:' + 'b'.repeat(64), deploymentId: 'changed-image' }] };
  const drifted = await publications.plan(address, input, randomUUID());
  assert.equal(drifted.status, 201);
  assert.deepEqual(drifted.body.blockers.map(({ code }) => code), ['precondition_failed']);
});
