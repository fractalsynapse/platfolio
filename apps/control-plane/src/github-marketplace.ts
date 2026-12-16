import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { MarketplaceArtifactVersionSchema, MarketplaceBundlePublicationSchema, MarketplacePlatformCreationSchema } from '@platfolio/contracts';
import type { ExtensionDescriptor, RouteDefinition } from '@platfolio/kernel';
import type { scoped } from './capabilities.ts';
import { artifactNamespace, issueArtifactGrant, type ArtifactConfig } from '@platfolio/deployments/artifacts/marketplace-artifacts';
import { publishArtifactBundle } from './platform-catalog.ts';
import { badRequest, bearerToken, notFound, send } from './respond.ts';
import { githubActionsIdentity, matchesGithubWorkflow } from './github-actions-identity.ts';
import type { IntegrationState } from '../../../packages/contracts/src/integration-state.ts';
import type { runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';

const githubRuntimes = new WeakMap<IntegrationState, ReturnType<typeof runtimeIntegrations>>();
export function bindGithubMarketplaceRuntime(state: IntegrationState, runtime: ReturnType<typeof runtimeIntegrations>) {
  githubRuntimes.set(state, runtime);
  return () => { if (githubRuntimes.get(state) === runtime) githubRuntimes.delete(state); };
}

const workflow = 'marketplace-release.yml';
const githubIdentity = githubActionsIdentity();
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
  githubBinding?: { scope: { kind: 'team'; teamId: string }; revision: number; bundleDigest: string };
};

export function matchesPublishingWorkflow(claims: Record<string, unknown>, intent: Pick<Intent, 'repositoryId' | 'repo' | 'ref' | 'commit'>) {
  return matchesGithubWorkflow(claims, { ...intent, workflow });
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
        const audience = 'platfolio-marketplace:' + intentId;
        const runtime = githubRuntimes.get(store.runtimeIntegrations);
        if (runtime) {
          const scope = { kind: 'team' as const, teamId: intent.teamId };
          const verified = await runtime.use(scope, '@platfolio/github', 'api', 'workload-identity', async (binding, pin) => {
            const adapter = binding as { verifier?: typeof githubActionsIdentity; matchesWorkflow?: typeof matchesGithubWorkflow };
            if (!adapter.verifier || !adapter.matchesWorkflow) return false;
            const claims = await adapter.verifier().verify(token, audience);
            if (!claims || !adapter.matchesWorkflow(claims, { ...intent, workflow })) return false;
            intent.githubBinding ??= { scope, revision: pin.revision, bundleDigest: pin.bundleDigest };
            return true;
          }, intent.githubBinding).catch(() => false);
          if (!verified) return absent();
        } else {
          const claims = await githubIdentity.verify(token, audience);
          if (!claims || !matchesPublishingWorkflow(claims, intent)) return absent();
        }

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
          const runtime = githubRuntimes.get(store.runtimeIntegrations);
          if (runtime && !await runtime.use({ kind: 'team', teamId }, '@platfolio/github', 'api', 'workload-identity',
            async binding => 'verifier' in binding && 'matchesWorkflow' in binding).catch(() => false)) {
            return send('prepareSpokeMarketplaceRelease', 503, { error: 'github-publishing-unavailable',
              message: 'Enable GitHub for this team before requesting release approval.' });
          }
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
