import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { MarketplaceArtifactVersionSchema, MarketplaceBundlePublicationSchema, MarketplacePlatformCreationSchema } from '@platfolio/contracts';
import type { ExtensionDescriptor, RouteDefinition } from '@platfolio/kernel';
import type { scoped } from './capabilities.ts';
import { artifactNamespace, issueArtifactGrant, type ArtifactConfig } from './marketplace-artifacts.ts';
import { publishArtifactBundle } from './platform-catalog.ts';
import { badRequest, bearerToken, notFound, send } from './respond.ts';
import { workspacePaths } from '../../../packages/ui/src/workspace/routes.ts';

export const githubMarketplaceCallback = '/api/v1/marketplace/github/callback';
const workflow = 'marketplace-release.yml';
const issuer = 'https://token.actions.githubusercontent.com';
const keys = createRemoteJWKSet(new URL('/.well-known/jwks', issuer));
const platformInput = MarketplacePlatformCreationSchema.extend({ variant: z.enum(['shared-service', 'hosted-application']) });
const releaseInput = MarketplaceArtifactVersionSchema.extend({
  repositoryId: z.string().regex(/^\d{1,20}$/), platform: platformInput, offer: z.enum(['free', 'maintenance']),
  spokeDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/).optional(),
}).strict();
const repoSchema = z.object({
  id: z.number().int().positive(),
  full_name: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
  default_branch: z.string().min(1),
  permissions: z.object({ push: z.boolean() }),
});

export function githubMarketplaceConfig(env: NodeJS.ProcessEnv, siteOrigin: string | undefined) {
  const clientId = env.PLATFOLIO_MARKETPLACE_GITHUB_CLIENT_ID;
  const clientSecret = env.PLATFOLIO_MARKETPLACE_GITHUB_CLIENT_SECRET;
  const appSlug = env.PLATFOLIO_MARKETPLACE_GITHUB_APP;
  const callback = env.PLATFOLIO_MARKETPLACE_GITHUB_CALLBACK;
  if (!clientId && !clientSecret && !appSlug && !callback) return;
  if (!clientId || !clientSecret || !appSlug || !/^[a-z0-9-]+$/.test(appSlug) || !siteOrigin || !callback) {
    throw new Error('Configure the marketplace GitHub App, credentials and callback together.');
  }
  const url = new URL(callback);
  if (url.protocol !== 'https:' || url.pathname !== githubMarketplaceCallback || url.search || url.hash || url.username || url.password) {
    throw new Error('Configure the exact HTTPS GitHub App callback.');
  }
  return { clientId, clientSecret, appSlug, callback, siteOrigin };
}

type Config = NonNullable<ReturnType<typeof githubMarketplaceConfig>>;
type Session = { token: string; expires: number; repoList?: { checked: number; repos: Awaited<ReturnType<typeof repositories>> } };
type Intent = {
  personId: string; teamId: string; platformId: string; repositoryId: string; repo: string; ref: string;
  commit: string; version: string; offer: 'free' | 'maintenance'; spokeDigest?: string; expires: number;
};
type Consent = { verifier: string; scope: string; returnTo: string; expires: number };

function boundedEntry<T extends { expires: number }>(map: Map<string, T>, key: string, value: T) {
  for (const [id, row] of map) if (row.expires < Date.now()) map.delete(id);
  if (map.size >= 512 && !map.has(key)) throw new Error('The connection service is busy');
  map.set(key, value);
}

function github(token: string, path: string, options?: { body: object }) {
  return fetch('https://api.github.com' + path, {
    method: options ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(12_000),
    headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json', 'user-agent': 'Platfolio',
      ...(options ? { 'content-type': 'application/json' } : {}) },
    ...(options ? { body: JSON.stringify(options.body) } : {}),
  });
}

async function githubPage<T>(token: string, path: string, field: string, item: z.ZodType<T>): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= 10; page++) {
    const response = await github(token, path + '?per_page=100&page=' + page);
    if (!response.ok) throw new Error('GitHub authorization is unavailable');
    const data = await response.json() as Record<string, unknown>;
    const batch = z.array(item).parse(data[field]);
    items.push(...batch);
    if (batch.length < 100) break;
  }
  return items;
}

async function repositories(token: string) {
  const installs = await githubPage(token, '/user/installations', 'installations',
    z.object({ id: z.number().int().positive(), suspended_at: z.string().nullable().optional() }));
  const repos = new Map<number, z.infer<typeof repoSchema>>();
  for (const install of installs) {
    if (install.suspended_at) continue;
    for (const repo of await githubPage(token, '/user/installations/' + install.id + '/repositories', 'repositories', repoSchema)) {
      if (repo.permissions.push) repos.set(repo.id, repo);
    }
  }
  return [...repos.values()].sort((a, b) => a.full_name.localeCompare(b.full_name));
}

export function matchesPublishingWorkflow(claims: Record<string, unknown>, intent: Pick<Intent, 'repositoryId' | 'repo' | 'ref' | 'commit'>) {
  return claims.repository_id === intent.repositoryId && claims.repository === intent.repo &&
    claims.ref === intent.ref && claims.sha === intent.commit && claims.workflow_sha === intent.commit &&
    claims.workflow_ref === `${intent.repo}/.github/workflows/${workflow}@${intent.ref}` &&
    claims.event_name === 'repository_dispatch';
}

export function githubMarketplace(scopedRoute: typeof scoped, config: Config | undefined,
  artifacts: ArtifactConfig | undefined, toolsCommit: string): ExtensionDescriptor {
  const path = '/api/v1/teams/{teamId}/marketplace/github';
  const intents = new Map<string, Intent>();
  const consents = new Map<string, Consent>();
  const sessions = new Map<string, Session>();
  const requesting = new Set<string>();
  const absent = () => notFound('GitHub publishing session', '');
  const unavailable = (operation: string, message = 'GitHub could not complete the request. Reconnect the GitHub App and try again.') =>
    send(operation, 503, { error: 'github-publishing-unavailable', message });

  function ciRoute(suffix: string, operationId: string): RouteDefinition {
    return {
      method: 'POST', path: '/api/v1/marketplace/github/releases/{intentId}/' + suffix, operationId,
      async handle(request, { intentId }, { store }) {
        if (!config || !artifacts || !intentId) return absent();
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
        if (intent.spokeDigest && (input.data.images.length !== 1 || !input.data.images[0]?.endsWith('@' + intent.spokeDigest))) {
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
      scopedRoute('GET', path, 'getGitHubPublishing', 'marketplace.manage', async ({ teamId, personId }) => {
        if (!config || !artifacts) return absent();
        const session = sessions.get(teamId + ':' + personId);
        try {
          let eligible: Awaited<ReturnType<typeof repositories>> = [];
          if (session && session.expires >= Date.now()) {
            if (!session.repoList || Date.now() - session.repoList.checked >= 60_000) {
              session.repoList = { checked: Date.now(), repos: await repositories(session.token) };
            }
            eligible = session.repoList.repos;
          }
          return { ...send('getGitHubPublishing', 200, {
            installUrl: `https://github.com/apps/${config.appSlug}/installations/new`,
            repositories: eligible.map((repo) => ({ id: String(repo.id), name: repo.full_name })),
          }), headers: { 'cache-control': 'no-store' } };
        } catch { return unavailable('getGitHubPublishing'); }
      }, true),
      scopedRoute('POST', path, 'beginGitHubPublishing', 'marketplace.manage', async ({ teamId, personId, context: { store } }) => {
        if (!config || !artifacts) return absent();
        const team = await store.getTeam(teamId);
        if (!team.ok) return absent();
        const state = randomBytes(32).toString('base64url');
        const verifier = randomBytes(32).toString('base64url');
        try {
          boundedEntry(consents, state, { verifier, scope: teamId + ':' + personId, expires: Date.now() + 10 * 60_000,
            returnTo: new URL(workspacePaths.teamConnections(team.value.name), config.siteOrigin).href });
          const url = new URL('https://github.com/login/oauth/authorize');
          url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: config.callback, state,
            code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }).toString();
          return send('beginGitHubPublishing', 200, { authorizationUrl: url.href });
        } catch { return unavailable('beginGitHubPublishing'); }
      }, true),
      {
        method: 'GET', path: githubMarketplaceCallback, operationId: 'completeGitHubPublishing',
        async handle({ query }) {
          const state = query.get('state') ?? '';
          const consent = consents.get(state);
          if (!config || !consent || consent.expires < Date.now()) return absent();
          consents.delete(state);
          const destination = new URL(consent.returnTo);
          const code = query.get('code');
          try {
            if (!code || code.length > 512) throw new Error('GitHub authorization declined');
            const response = await fetch('https://github.com/login/oauth/access_token', {
              method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12_000),
              headers: { accept: 'application/json' },
              body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, code,
                redirect_uri: config.callback, code_verifier: consent.verifier }),
            });
            if (!response.ok) throw new Error('GitHub authorization failed');
            const data = z.object({ access_token: z.string().regex(/^ghu_[A-Za-z0-9]+$/), expires_in: z.number().positive().optional() })
              .parse(await response.json());
            const duration = Math.min(data.expires_in ?? 900, 900) * 1000;
            const session = { token: data.access_token, expires: Date.now() + duration };
            boundedEntry(sessions, consent.scope, session);
            setTimeout(() => {
              if (sessions.get(consent.scope) === session) sessions.delete(consent.scope);
            }, duration).unref();
          } catch { destination.searchParams.set('github', 'retry'); }
          return { status: 303, headers: { location: destination.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }, body: undefined };
        },
      },
      scopedRoute('POST', path + '/releases', 'startGitHubMarketplaceRelease', 'marketplace.manage', async ({ teamId, personId, context: { store } }, request) => {
        const operation = 'startGitHubMarketplaceRelease';
        if (!config || !artifacts) return absent();
        const input = releaseInput.safeParse(request.body);
        if (request.bodyError || !input.success) return badRequest('Choose a connected repository, platform, offer and release version.');
        const session = sessions.get(teamId + ':' + personId);
        if (!session || session.expires < Date.now()) return unavailable(operation, 'Authorize the GitHub App again to publish.');
        const { platform: listing, repositoryId, version, offer, spokeDigest } = input.data;
        const requestKey = `${teamId}/${listing.slug}/${version}`;
        const conflict = (message: string) => send(operation, 409, { error: 'github-publishing-conflict', message });
        if (requesting.has(requestKey)) return conflict('A request for this version is already being submitted.');
        requesting.add(requestKey);
        let intentId: string | undefined;
        try {
          const repo = (await repositories(session.token)).find((candidate) => String(candidate.id) === repositoryId);
          if (!repo) return absent();
          const repoPath = '/repos/' + repo.full_name;
          const commitResponse = await github(session.token, repoPath + '/commits/' + encodeURIComponent(repo.default_branch));
          if (!commitResponse.ok) return unavailable(operation);
          const { sha: commit } = z.object({ sha: z.string().regex(/^[a-f0-9]{40}$/) }).parse(await commitResponse.json());
          const dispatchWorkflow = await github(session.token, repoPath + '/actions/workflows/' + workflow);
          if (dispatchWorkflow.status === 404) {
            await dispatchWorkflow.body?.cancel();
            return conflict('Add the Platfolio publishing workflow to the repository’s default branch, then try again.');
          }
          if (!dispatchWorkflow.ok) {
            await dispatchWorkflow.body?.cancel();
            return unavailable(operation);
          }
          const reviewed = z.object({ path: z.string(), state: z.string() }).parse(await dispatchWorkflow.json());
          if (reviewed.path !== '.github/workflows/' + workflow || reviewed.state !== 'active') {
            return conflict('Enable the Platfolio publishing workflow in this repository’s GitHub Actions settings.');
          }

          let platform = await store.getMarketplacePublisherPlatformBySlug(teamId, listing.slug);
          if (!platform) {
            const created = await store.createMarketplacePlatform(teamId, listing);
            platform = created.ok ? created.value : await store.getMarketplacePublisherPlatformBySlug(teamId, listing.slug);
          }
          if (!platform || platform.variant !== listing.variant || platform.title !== listing.title) {
            return conflict('Use the existing listing’s title and platform type, or choose a new slug.');
          }
          const actionsUrl = 'https://github.com/' + repo.full_name + '/actions/workflows/' + workflow;
          const active = [...intents.values()].find((row) => row.platformId === platform.id && row.version === version && row.expires > Date.now());
          if (active) {
            if (active.repositoryId === repositoryId && active.commit === commit && active.offer === offer && active.spokeDigest === spokeDigest) {
              return send(operation, 202, { actionsUrl, commit });
            }
            return conflict('A different release request already uses this version.');
          }
          intentId = randomUUID();
          boundedEntry(intents, intentId, { teamId, personId, platformId: platform.id, repositoryId,
            repo: repo.full_name, ref: 'refs/heads/' + repo.default_branch, commit, version, offer,
            ...(spokeDigest ? { spokeDigest } : {}), expires: Date.now() + 45 * 60_000 });
          const callbackOrigin = new URL(config.callback).origin;
          const dispatch = await github(session.token, repoPath + '/dispatches', {
            body: { event_type: 'platfolio_publish', client_payload: { intent_id: intentId, api: callbackOrigin, team_id: teamId,
              platform_id: platform.id, version, offer, tools_commit: toolsCommit,
              ...(spokeDigest ? { spoke_digest: spokeDigest } : {}) } },
          });
          await dispatch.body?.cancel();
          if (dispatch.status !== 204) {
            intents.delete(intentId);
            return unavailable(operation, 'GitHub refused the publishing request. Check the App has Contents write access to this repository.');
          }
          return send(operation, 202, { actionsUrl, commit });
        } catch {
          // If dispatch was sent and its answer was lost, keep the intent valid for the in-flight GitHub run.
          return unavailable(operation);
        } finally { requesting.delete(requestKey); }
      }, true),
      ciRoute('uploads', 'issueGitHubMarketplaceUpload'),
      ciRoute('bundles', 'publishGitHubMarketplaceBundle'),
    ],
  };
}
