import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MemoryStore } from '@platfolio/contracts';
import type { AppDeploymentRecord } from '../../contracts/src/app-deployment.ts';
import type { ServiceDraft } from '../../contracts/src/service-drafts.ts';
import { SHARED_IDENTITY_RELEASE } from '../../manifest/src/index.ts';
import { brandedSharedIdentityImage } from '../../manifest/src/shared-identity-release.ts';
import { identityProviderTarget } from '../src/identity-provider-target.ts';

test('a verified hosted Keycloak app can configure its published workspace-only identity offer', async () => {
  const address = { installationId: 'fixture-spoke', teamId: 'fixture-team', appId: 'fixture-app',
    environment: 'production', personId: 'fixture-owner' };
  const { teamId, appId, environment } = address;
  const time = '2026-12-26T12:00:00Z';
  const digest = 'sha256:' + 'a'.repeat(64);
  let keycloak = { name: 'keycloak', digest, secrets: [{ name: 'KC_BOOTSTRAP_ADMIN_PASSWORD' }],
    env: [{ name: 'KC_BOOTSTRAP_ADMIN_USERNAME', literal: 'admin' }] };
  let record: AppDeploymentRecord = {
    id: 'deployment', actorId: address.personId, teamId, appId, environment, action: 'deploy', state: 'succeeded',
    attempts: 1, revision: 1, createdAt: time, updatedAt: time, projectId: 'fixture-project',
    providerHostname: 'fixture.up.railway.app',
    observed: [{ service: 'keycloak', digest, deploymentId: 'keycloak-deployment' }],
  };
  const identity: ServiceDraft = {
    ...address, id: 'identity', input: {
      name: 'Workspace identity', capability: 'identity', version: '1.0.0', audience: 'workspace', availability: 'connect_running',
    },
  };
  const published = { ...identity, publication: { planId: 'publication', publishedAt: time } };
  let offers = [identity];
  const store: Parameters<typeof identityProviderTarget>[0] = {
    findAppDraft: async () => ({ id: appId, teamId, authorId: address.personId, operationId: 'prepare',
      displayName: 'Keycloak', slug: 'keycloak', kind: 'hosted_application', createdAt: time, requestDigest: digest, inputDigest: digest }),
    listAppEnvironments: async () => [{ teamId, appId, name: environment, revision: 'environment',
      mappings: { services: [], definitionDigest: digest } }],
    hasAppRemovalFence: async () => false,
    latestAppDeployment: async () => record,
    readAppDeploymentEvidence: async () => ({ record, review: { kind: 'deployment', plan: {}, providerPlan: {
      provider: 'railway', teamId, instanceId: appId, environments: [
        { name: environment, services: [keycloak], domains: [{ service: 'keycloak', host: record.providerHostname }] },
      ],
    } } }),
    readSpokeAcquisition: async () => undefined,
    readAppBuild: async () => undefined,
    serviceDrafts: { ...new MemoryStore().serviceDrafts, list: async () => offers },
  };

  assert.deepEqual(await identityProviderTarget(store, address), { status: 404 });
  offers = [{ ...published, input: { ...published.input, audience: 'public' } }];
  assert.deepEqual(await identityProviderTarget(store, address), { status: 404 });
  offers = [{ ...published, input: { ...published.input, capability: 'storage' } }];
  assert.deepEqual(await identityProviderTarget(store, address), { status: 404 });
  offers = [{ ...published, retirement: { planId: 'retire', startedAt: time } }];
  assert.deepEqual(await identityProviderTarget(store, address), { status: 404 });
  offers = [published];
  assert.deepEqual(await identityProviderTarget(store, address), {
    status: 200,
    target: { teamId, appId, environment, deploymentId: record.id, origin: 'https://fixture.up.railway.app' },
  });
  keycloak = { ...keycloak, digest: SHARED_IDENTITY_RELEASE.image.split('@')[1]! };
  record = { ...record, observed: [{ service: 'keycloak', digest: keycloak.digest, deploymentId: 'keycloak-deployment' }] };
  const provisioning = await identityProviderTarget(store, address);
  assert.ok('target' in provisioning && provisioning.bootstrapUser === 'admin' && !provisioning.branded);
  keycloak = { ...keycloak, digest: brandedSharedIdentityImage.split('@')[1]! };
  record = { ...record, observed: [{ service: 'keycloak', digest: keycloak.digest, deploymentId: 'keycloak-deployment' }] };
  const branded = await identityProviderTarget(store, address);
  assert.ok('target' in branded && branded.bootstrapUser === 'admin' && branded.branded);
  keycloak = { ...keycloak, secrets: [] };
  const unmanaged = await identityProviderTarget(store, address);
  assert.ok('target' in unmanaged && !unmanaged.bootstrapUser);
  record = { ...record, observed: [{ service: 'keycloak', digest: 'sha256:' + 'b'.repeat(64), deploymentId: 'changed' }] };
  assert.deepEqual(await identityProviderTarget(store, address), { status: 200, state: 'needs_deployment' });
});
