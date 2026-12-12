import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { signToken, type Store } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import { marketplaceCredentialDigest, marketplaceEnrollmentPlacement, spokeMarketplaceEnrollment } from '@platfolio/workspaces/marketplace-enrollment';
import { createWorkspaceReview } from '@platfolio/workspaces/plan-review';

export const fixtureSpokeOrigin = 'https://fixture-spoke.up.railway.app';

export function marketplaceFixtureControls(options: {
  store: Store; hubOrigin: string; internalOrigin: string; workerConfig: string;
  identity: Parameters<typeof signToken>[0]; online(value: boolean): Promise<void>;
  publishNotificationRelease(): Promise<{ version: string }>;
}) {
  const { store, hubOrigin, internalOrigin, workerConfig, identity, online, publishNotificationRelease } = options;
  const enrollment = spokeMarketplaceEnrollment(workerConfig, hubOrigin);
  let reachable = true;

  async function retireListing(platformId: string) {
    const scope = { platformId, publisherTeamId: enrollment.hubTeamId, spokeId: enrollment.spokeId,
      registryDigest: marketplaceCredentialDigest(enrollment.credential) };
    const current = await store.readMarketplaceListingAvailability(scope);
    if (!current) return 404;
    const result = await store.changeMarketplaceListingAvailability({ ...scope, expectedRevision: current.revision,
      state: 'retired', operationId: randomUUID() });
    return result && result !== 'conflict' ? 204 : 409;
  }

  return (incoming: IncomingMessage, outgoing: ServerResponse) => {
    const path = incoming.url;
    const post = incoming.method === 'POST';
    const fail = () => outgoing.writeHead(503).end();
    if (post && (path === '/fixture/recovery-offline' || path === '/fixture/recovery-online')) {
      reachable = path.endsWith('-online');
      incoming.resume();
      void online(reachable).then(() => outgoing.writeHead(204).end()).catch(fail);
    } else if (!reachable) {
      incoming.resume();
      fail();
    } else if (post && path === '/fixture/publish-release-notification') {
      incoming.resume();
      void publishNotificationRelease().then(({ version }) => outgoing.writeHead(201, { 'content-type': 'application/json' })
        .end(JSON.stringify({ version }))).catch(fail);
    } else if (post && path === '/fixture/marketplace-reauthorization') {
      incoming.resume();
      const token = signToken(identity, { subject: 'launch-owner', scope: 'platfolio.user', extra: { azp: 'platfolio-web' } });
      void fetch(internalOrigin + '/api/v2/teams/' + enrollment.hubTeamId + '/connections', {
        method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json',
          'Idempotency-Key': 'fixture-reauthorize-marketplace' },
        body: JSON.stringify({ integrationId: 'marketplace', label: 'Platfolio marketplace',
          continuation: 'marketplace-setup', resource: enrollment.intentId }),
      }).then(async (result) => {
        outgoing.writeHead(result.status, { 'content-type': 'application/json' }).end(await result.text());
      }).catch(fail);
    } else {
      const listingId = post && /^\/fixture\/marketplace-listings\/([a-z0-9-]+)\/retire$/.exec(path ?? '')?.[1];
      if (!listingId) return false;
      incoming.resume();
      void retireListing(listingId).then((code) => outgoing.writeHead(code).end()).catch(fail);
    }
    return true;
  };
}

export async function seedMarketplaceLaunch(store: KernelContext['store'], issuer: string, origin: string, secret: string) {
  const owner = await store.resolvePerson({ issuer, subject: 'launch-owner' });
  assert.ok(owner.ok);
  const actorId = owner.value.person.id;
  const hubTeamId = 'team-' + randomUUID();
  const team = await store.seedInstallationTeam({ id: hubTeamId, personId: actorId, name: 'fixture-team', displayName: 'Fixture team' });
  assert.ok(team.ok);
  const now = new Date().toISOString();
  const intentId = randomUUID();
  const spokeId = randomUUID();
  const commit = 'b'.repeat(40);
  const digest = 'sha256:' + randomBytes(32).toString('hex');
  const release = { id: 'fixture-package', version: 'Fixture', pin: { kind: 'release' as const,
    digest, recipeDigest: digest, sourceCommit: commit, releaseId: 'fixture-package' } };
  const review = createWorkspaceReview({ id: intentId, teamId: hubTeamId, actorId, installationId: 'fixture-hub',
    intent: { action: 'launch', name: 'fixture-spoke', packageReleaseId: release.id, providerWorkspace: 'fixture-workspace',
      hostingConnectionId: 'fixture-connection' }, workspaceName: 'Fixture workspace', release,
    ownerAddressFingerprint: digest, createdAt: now });
  assert.ok(await store.reserveWorkspaceReview({ id: intentId, teamId: hubTeamId, actorId, requestKey: 'fixture-launch-review',
    intentDigest: review.digest, digest: review.digest, expiresAt: review.expiresAt, document: review }));
  assert.ok(await store.approveWorkspaceReview(intentId, actorId, review.digest, randomUUID(), now));
  assert.ok(await store.saveInstallationJournal({ id: intentId, teamId: hubTeamId, personId: actorId, provider: 'railway',
    workspaceId: 'fixture-workspace', projectId: spokeId, name: 'fixture-spoke', state: 'ready', revision: commit,
    packageReleaseId: release.id, requested: ['production'], submitted: ['production'],
    environments: [{ name: 'production', origin: fixtureSpokeOrigin, revision: commit }],
    events: [], version: 0, leaseUntil: review.expiresAt }));
  const placement = { intentId, spokeId, hubTeamId, actorId, hub: origin };
  return { placement, workerConfig: marketplaceEnrollmentPlacement(secret, { ...placement, teamLabel: 'Fixture team' }) };
}
