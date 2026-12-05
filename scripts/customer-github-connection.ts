import { createHash } from 'node:crypto';
import { z } from 'zod';
import { githubConnectionName, type GithubConnectionOwner, type GithubConnectionStatusSchema,
  type GithubDisconnectSchema, type GithubDisconnectTargetSchema, type GithubRegistrationSchema } from '../packages/contracts/src/github-connection.ts';
import { createAppJwt, createInstallationAccessToken, exchangeManifestCode, revokeInstallationAccessToken } from '../packages/contracts/src/scm-github.ts';

type GithubAppGrant = GithubConnectionOwner & { appId: number; slug: string; privateKeyPem: string };
export type GithubGrantRecord = GithubAppGrant | { disconnectedBy: string };
type Vault = {
  readGithubGrant(): Promise<{ version: number; grant: GithubGrantRecord | undefined }>;
  writeGithubGrant(grant: GithubGrantRecord, version: number): Promise<void>;
};
type Status = z.infer<typeof GithubConnectionStatusSchema>;
type DisconnectTarget = z.infer<typeof GithubDisconnectTargetSchema>;

const account = z.object({ login: z.string(), type: z.enum(['User', 'Organization']) });
const app = z.object({ id: z.number().int().positive(), slug: z.string(), name: z.string(), owner: account,
  external_url: z.string().url(), public: z.literal(false) });
const installation = z.object({ id: z.number().int().positive(), account, app_id: z.number().int().positive(),
  repository_selection: z.enum(['all', 'selected']), suspended_at: z.string().nullable(), updated_at: z.string() });
const scope = z.object({ total_count: z.number().int().nonnegative(), repositories: z.array(z.object({
  full_name: z.string().regex(/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/).max(256),
})).max(100) });

function sameOwner(expected: GithubConnectionOwner, actual: z.infer<typeof account>) {
  return actual.type === (expected.kind === 'organization' ? 'Organization' : 'User') &&
    actual.login.toLowerCase() === expected.account;
}

function validResource(grant: GithubAppGrant) {
  return grant.account + '/' + grant.slug;
}

/** The spoke owns its App private key. Every repository read uses a short-lived installation token. */
export function customerGithubConnection(vault: Vault, request: typeof fetch = fetch) {
  const github: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== 'https://api.github.com' || url.username || url.password) throw new Error('Invalid GitHub endpoint');
    return request(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(5000) });
  };

  const githubApi = (path: string, credential: string, method = 'GET') => github('https://api.github.com' + path, {
    method, headers: { accept: 'application/vnd.github+json', 'user-agent': 'platfolio', authorization: 'Bearer ' + credential },
  });

  async function inspect(grant: GithubAppGrant) {
    const response = await githubApi('/app/installations?per_page=100', createAppJwt(grant));
    if (response.status === 401) return { state: 'expired' as const };
    if (!response.ok) throw new Error('GitHub did not confirm the installation');
    const installs = z.array(installation).parse(await response.json());
    const [selected, ...others] = installs.filter((item) => item.app_id === grant.appId && sameOwner(grant, item.account));
    if (others.length) throw new Error('More than one GitHub installation matches');
    return { state: 'available' as const, selected };
  }

  async function listRepositories(grant: GithubAppGrant, installationId: number) {
    const { token, repositorySelection } = await createInstallationAccessToken({ ...grant, installationId,
      permissions: { metadata: 'read' }, fetch: github });
    try {
      const repos = await githubApi('/installation/repositories?per_page=100', token);
      if (!repos.ok || repositorySelection === 'all') throw new Error('Repository access could not be scoped');
      const { repositories, total_count } = scope.parse(await repos.json());
      const names = Array.from(new Set(repositories.map((repo) => repo.full_name))).sort();
      if (names.length !== total_count || names.some((name) => !name.toLowerCase().startsWith(grant.account + '/'))) {
        throw new Error('The returned repositories do not match the selected scope');
      }
      return names;
    } finally { await revokeInstallationAccessToken({ token, fetch: github }); }
  }

  let changing = false;
  async function exclusive<T>(action: () => Promise<T>, unavailable: T): Promise<T> {
    if (changing) return unavailable;
    changing = true;
    try { return await action(); }
    catch { return unavailable; }
    finally { changing = false; }
  }

  function register(input: z.infer<typeof GithubRegistrationSchema>): Promise<boolean> {
    return exclusive(async () => {
      const saved = await vault.readGithubGrant();
      if (saved.grant && 'appId' in saved.grant) return false;
      const { appId, slug, privateKeyPem } = await exchangeManifestCode(input.code, github);
      if (!Number.isSafeInteger(appId) || appId < 1 || !/^[a-z0-9-]{1,39}$/.test(slug)) return false;
      const response = await githubApi('/app', createAppJwt({ appId, privateKeyPem }));
      if (!response.ok) return false;
      const parsed = app.safeParse(await response.json());
      if (!parsed.success || parsed.data.id !== appId || parsed.data.slug !== slug || !sameOwner(input, parsed.data.owner) ||
          new URL(parsed.data.external_url).href !== new URL(input.siteOrigin).href ||
          parsed.data.name !== githubConnectionName(input.siteOrigin, input.state)) return false;
      await vault.writeGithubGrant({ appId, slug, privateKeyPem, account: input.account, kind: input.kind }, saved.version);
      return true;
    }, false);
  }

  async function status(): Promise<Status> {
    let slug: string | undefined;
    try {
      const { grant } = await vault.readGithubGrant();
      if (!grant) return { status: 'pending' };
      if ('disconnectedBy' in grant) return { status: 'revoked' };
      slug = grant.slug;
      const result = await inspect(grant);
      if (result.state === 'expired' || result.selected?.suspended_at) return { status: 'expired', slug };
      if (!result.selected) return { status: 'pending', slug };
      if (result.selected.repository_selection !== 'selected') return { status: 'failed', slug };
      const repositories = await listRepositories(grant, result.selected.id);
      return repositories.length ? { status: 'verified', slug, repositories } : { status: 'pending', slug };
    } catch { return { status: 'failed', ...(slug ? { slug } : {}) }; }
  }

  async function impact(grant: GithubAppGrant, selected: z.infer<typeof installation> | undefined) {
    const repositories = selected?.repository_selection === 'selected' && !selected.suspended_at
      ? await listRepositories(grant, selected.id) : [];
    const fingerprint = createHash('sha256').update(JSON.stringify([selected ?? null, repositories])).digest('hex');
    return { repositories, fingerprint };
  }

  async function disconnectTarget(): Promise<DisconnectTarget | undefined> {
    const { grant, version } = await vault.readGithubGrant();
    if (!grant || 'disconnectedBy' in grant) return;
    const result = await inspect(grant);
    if (result.state === 'expired') return;
    return { revision: version, resource: validResource(grant), installationId: result.selected?.id ?? null,
      ...await impact(grant, result.selected) };
  }

  function disconnect(input: z.infer<typeof GithubDisconnectSchema>): Promise<'revoked' | 'stale' | 'unavailable'> {
    return exclusive(async () => {
      const { grant, version } = await vault.readGithubGrant();
      if (!grant) return 'stale';
      if ('disconnectedBy' in grant) return grant.disconnectedBy === input.planId && version === input.revision + 1 ? 'revoked' : 'stale';
      if (version !== input.revision || input.resource !== validResource(grant)) return 'stale';
      const present = await inspect(grant);
      if (present.state === 'expired') return 'unavailable';
      if (present.selected) {
        if (present.selected.id !== input.installationId || (await impact(grant, present.selected)).fingerprint !== input.fingerprint) return 'stale';
        const response = await githubApi('/app/installations/' + present.selected.id, createAppJwt(grant), 'DELETE');
        if (![202, 204, 404].includes(response.status)) return 'unavailable';
        const after = await inspect(grant);
        if (after.state === 'expired' || after.selected) return 'unavailable';
      }
      await vault.writeGithubGrant({ disconnectedBy: input.planId }, version);
      const observed = await vault.readGithubGrant();
      return observed.grant && 'disconnectedBy' in observed.grant && observed.grant.disconnectedBy === input.planId
        ? 'revoked' : 'unavailable';
    }, 'unavailable');
  }

  return { register, status, disconnectTarget, disconnect };
}
