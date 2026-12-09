import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { Store } from '@platfolio/contracts';
import type { ServiceEnvironment as Scope } from '../../../../packages/contracts/src/service-drafts.ts';
import { buildImageName } from '../../../../packages/contracts/src/spoke-registry-key.ts';
import { verifiedBuildPin } from '../../../../packages/deployments/src/verified-build.ts';
import { fixtureCallback } from './service-binding-provider-acceptance.ts';

const digest = 'sha256:' + 'c'.repeat(64);
export const consumerSource = { repository: 'platfolio-fixtures/starter-web', commit: 'd'.repeat(40), composePath: 'compose.yaml' };

export async function seedConsumerDeployment(store: Pick<Store, 'reserveWorkspaceReview' | 'approveWorkspaceReview' | 'reserveAppDeployment' |
  'writeAppDeployment' | 'reserveAppBuild' | 'writeAppBuild' | 'listAppEnvironments' | 'findAppDraft'>, scope: Scope, owner: string,
  identityService?: string) {
  const id = randomUUID();
  const approvalId = randomUUID();
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(createdAt) + 60_000).toISOString();
  const { repository, commit } = consumerSource;
  const { teamId, appId, environment } = scope;
  const mappingRevision = (await store.listAppEnvironments(teamId, appId)).find(({ name }) => name === environment)?.revision;
  assert.ok(mappingRevision);
  const composeDigest = (await store.findAppDraft(teamId, { id: appId }))?.compose?.digest;
  assert.ok(composeDigest);
  const requestKey = createHash('sha256').update(id).digest('hex');
  const build = await store.reserveAppBuild({ teamId, appId, environment, id: randomUUID(), actorId: owner, createdAt, requestKey,
    composeDigest, definitionCommit: commit, pinDigest: digest,
    source: { repository, commit, workflow: 'build.yaml' } });
  assert.ok(build);
  const service = identityService ?? 'web';
  const artifact = { service, repository: 'registry.fixture.test/consumer/starter-web', digest,
    mediaType: 'application/vnd.oci.image.manifest.v1+json' };
  const verified = await store.writeAppBuild({ ...build, revision: 1, state: 'succeeded',
    verifiedArtifacts: { verifiedAt: createdAt, artifacts: [artifact] } });
  const pin = verifiedBuildPin(verified);
  assert.ok(pin);
  const providerPlan = { provider: 'railway', planHash: 'e'.repeat(64), teamId: scope.teamId, instanceId: scope.appId, environments: [{ name: scope.environment,
    services: [{ name: service, digest, image: buildImageName(artifact), healthPath: '/healthz', ...(identityService ? { sharedIdentity: true, env: [], secrets: [] } : {
      env: ['OIDC_ISSUER', 'OIDC_JWKS_URI', 'OIDC_CLIENT_ID', 'OIDC_REDIRECT_URI'].map((name) => ({ name })),
      secrets: ['OIDC_CLIENT_SECRET', 'OIDC_APP_ACCOUNTS', 'OIDC_SUCCESSOR_CLIENT', 'OIDC_SUCCESSOR_CHECK'].map((name) => ({ name, source: 'customer-held' })),
    }) }], domains: [{ service, port: 8080 }],
  }] };
  const { images: _images, ...ref } = pin;
  const document = { kind: 'deployment', mappingRevision, providerPlan, providerTarget: 'fixture-workspace', buildId: build.id,
    plan: { scope, action: 'deploy', proposed: ref, targetConnection: 'railway' } };
  assert.ok(await store.reserveWorkspaceReview({ id, teamId: scope.teamId, actorId: owner, digest, requestKey: id, intentDigest: digest, expiresAt, document }));
  assert.ok(await store.approveWorkspaceReview(id, owner, digest, approvalId, createdAt));
  const reserved = await store.reserveAppDeployment({ ...scope, id, approvalId, actorId: owner, mappingRevision, action: 'deploy', createdAt });
  assert.ok(reserved);
  assert.ok(await store.writeAppDeployment({ ...reserved, revision: 1, state: 'succeeded', projectId: 'consumer-project',
    observed: [{ service, digest, deploymentId: 'fixture-web' }], providerHostname: new URL(fixtureCallback).hostname }));
  return { id, pin: ref };
}
