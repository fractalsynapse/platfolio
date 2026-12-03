import { randomUUID } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { MarketplaceArtifactVersionSchema, MarketplaceBundlePublicationSchema, MarketplacePlatformCreationSchema } from '@platfolio/contracts';
import type { ExtensionDescriptor, RouteDefinition } from '@platfolio/kernel';
import type { scoped } from './capabilities.ts';
import { artifactNamespace, issueArtifactGrant, type ArtifactConfig } from './marketplace-artifacts.ts';
import { publishArtifactBundle } from './platform-catalog.ts';
import { badRequest, bearerToken, notFound, send } from './respond.ts';

const workflow = 'marketplace-release.yml';
const issuer = 'https://token.actions.githubusercontent.com';
const keys = createRemoteJWKSet(new URL('/.well-known/jwks', issuer));
const lifetime = 45 * 60_000;
const releaseInput = MarketplaceArtifactVersionSchema.extend({
  repositoryId: z.string().regex(/^[1-9][0-9]{0,19}$/),
  repository: z.string().max(200).regex(/^[A-Za-z0-9_-][A-Za-z0-9_.-]*\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/),
  branch: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_./-]{0,127}$/),
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  platform: MarketplacePlatformCreationSchema.extend({ variant: z.enum(['shared-service', 'hosted-application']) }),
  offer: z.enum(['free', 'maintenance']),
  spokeDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
}).strict();

type Intent = {
  personId: string; teamId: string; platformId: string; repositoryId: string; repo: string; ref: string;
  commit: string; version: string; offer: 'free' | 'maintenance'; spokeDigest: string; expires: number;
};

export function matchesPublishingWorkflow(claims: Record<string, unknown>, intent: Pick<Intent, 'repositoryId' | 'repo' | 'ref' | 'commit'>) {
  return claims.repository_id === intent.repositoryId && claims.repository === intent.repo &&
    claims.ref === intent.ref && claims.sha === intent.commit && claims.workflow_sha === intent.commit &&
    claims.workflow_ref === `${intent.repo}/.github/workflows/${workflow}@${intent.ref}` &&
    claims.event_name === 'workflow_dispatch';
}

export function githubMarketplace(scopedRoute: typeof scoped, artifacts: ArtifactConfig | undefined, toolsCommit: string): ExtensionDescriptor {
  const intents = new Map<string, Intent>();
  const requesting = new Set<string>();
  const absent = () => notFound('Publishing approval', '');

  function approval(intentId: string, intent: Intent) {
    const { repo, expires, teamId, platformId, version, offer, spokeDigest } = intent;
    return { ...send('prepareSpokeMarketplaceRelease', 201, {
      actionsUrl: 'https://github.com/' + repo + '/actions/workflows/' + workflow,
      expiresAt: new Date(expires).toISOString(),
      release: { intentId, teamId, platformId, version, offer, spokeDigest, toolsCommit },
    }), headers: { 'cache-control': 'no-store' } };
  }

  function ciRoute(suffix: string, operationId: string): RouteDefinition {
    return {
      method: 'POST', path: '/api/v1/marketplace/github/releases/{intentId}/' + suffix, operationId,
      async handle(request, { intentId }, { store }) {
        if (!artifacts || !intentId) return absent();
        const intent = intents.get(intentId);
        const token = bearerToken(request.headers.authorization);
        if (!intent || intent.expires < Date.now() || !token || token.length > 12_000) return absent();
        try {
          const verified = await jwtVerify(token, keys, {
            issuer, audience: `platfolio-marketplace:${intentId}`, algorithms: ['RS256'], requiredClaims: ['exp', 'iat'],
            maxTokenAge: '10m',
          });
          if (!matchesPublishingWorkflow(verified.payload, intent)) return absent();
        } catch { return absent(); }

        const member = await store.getTeamMember(intent.teamId, intent.personId);
        const platform = await store.getMarketplacePublisherPlatform(intent.teamId, intent.platformId);
        if (!member.ok || member.value.role !== 'owner' || !platform || platform.variant === 'starter-template') return absent();
        if (suffix === 'uploads') {
          const input = MarketplaceArtifactVersionSchema.safeParse(request.body);
          if (request.bodyError || !input.success || input.data.version !== intent.version) return badRequest('Use the approved release version.');
          return { ...send(operationId, 200, issueArtifactGrant(artifacts, artifactNamespace(intent.platformId, intent.version))),
            headers: { 'cache-control': 'no-store' } };
        }
        const input = MarketplaceBundlePublicationSchema.safeParse(request.body);
        if (request.bodyError || !input.success || input.data.version !== intent.version || input.data.bundle.offer !== intent.offer) {
          return badRequest('Use the approved version, offer, recipe, and image pins.');
        }
        if (input.data.images.length !== 1 || !input.data.images[0]?.endsWith('@' + intent.spokeDigest)) {
          return badRequest('Publish only the exact spoke image digest selected for this release.');
        }
        return publishArtifactBundle(operationId, store, platform, intent.teamId, intent.personId, artifacts, input.data);
      },
    };
  }

  return {
    id: 'github-marketplace',
    requires: ['store', 'identity'],
    routes: [
      scopedRoute('POST', '/api/v1/teams/{teamId}/marketplace/ci/releases', 'prepareSpokeMarketplaceRelease',
        'marketplace.manage', async ({ teamId, personId, context: { store } }, request) => {
          if (!artifacts) return absent();
          const input = releaseInput.safeParse(request.body);
          if (request.bodyError || !input.success) return badRequest('Supply the repository ID, branch, commit and exact spoke image digest.');
          const { platform: listing, repositoryId, repository: repo, branch, commit, version, offer, spokeDigest } = input.data;
          const ref = 'refs/heads/' + branch;
          const requestKey = JSON.stringify([teamId, listing.slug, version]);
          const conflict = (message: string) => send('prepareSpokeMarketplaceRelease', 409, { error: 'publishing-conflict', message });
          if (requesting.has(requestKey)) return conflict('A request for this version is already being submitted.');
          requesting.add(requestKey);
          try {
            const now = Date.now();
            for (const [id, entry] of intents) if (entry.expires <= now) intents.delete(id);
            let platform = await store.getMarketplacePublisherPlatformBySlug(teamId, listing.slug);
            if (!platform) {
              const created = await store.createMarketplacePlatform(teamId, listing);
              platform = created.ok ? created.value : await store.getMarketplacePublisherPlatformBySlug(teamId, listing.slug);
            }
            if (!platform || platform.variant !== listing.variant || platform.title !== listing.title) {
              return conflict('Use the existing listing’s title and platform type, or choose a new slug.');
            }
            if (await store.getMarketplacePublisherRelease(teamId, platform.id, version)) {
              return conflict('This version is already published. Choose a new version.');
            }
            const active = [...intents].find(([, entry]) => entry.platformId === platform.id && entry.version === version && entry.expires > now);
            if (active) {
              const [id, entry] = active;
              if (entry.personId === personId && entry.repositoryId === repositoryId && entry.repo === repo &&
                  entry.ref === ref && entry.commit === commit && entry.offer === offer && entry.spokeDigest === spokeDigest) return approval(id, entry);
              return conflict('A different release approval is active for this version.');
            }
            if (intents.size >= 512) throw new Error('Publishing approvals are at capacity');
            const id = randomUUID();
            const intent = { personId, teamId, platformId: platform.id, repositoryId, repo, ref, commit, version, offer, spokeDigest, expires: now + lifetime };
            intents.set(id, intent);
            return approval(id, intent);
          } catch {
            return send('prepareSpokeMarketplaceRelease', 503, { error: 'github-publishing-unavailable',
              message: 'The hub could not approve the release. Retry the same request shortly.' });
          } finally { requesting.delete(requestKey); }
        }, true),
      ciRoute('uploads', 'issueGitHubMarketplaceUpload'),
      ciRoute('bundles', 'publishGitHubMarketplaceBundle'),
    ],
  };
}
