import { z } from 'zod';
import { githubConnectionName, type GithubConnectionOwner, type GithubConnectionStatusSchema,
  type GithubRegistrationSchema } from '../packages/contracts/src/github-connection.ts';
import { createAppJwt, createInstallationAccessToken, exchangeManifestCode, revokeInstallationAccessToken } from '../packages/contracts/src/scm-github.ts';

export type GithubAppGrant = GithubConnectionOwner & { appId: number; slug: string; privateKeyPem: string };

type Vault = {
  readGithubGrant(): Promise<{ version: number; grant: GithubAppGrant | undefined }>;
  writeGithubGrant(grant: GithubAppGrant, version: number): Promise<void>;
};
type Status = z.infer<typeof GithubConnectionStatusSchema>;
const account = z.object({ login: z.string(), type: z.enum(['User', 'Organization']) });
const app = z.object({ id: z.number().int().positive(), slug: z.string(), name: z.string(), owner: account,
  external_url: z.string().url(), public: z.literal(false) });
const installation = z.object({ id: z.number().int().positive(), account, app_id: z.number().int().positive(),
  repository_selection: z.enum(['all', 'selected']), suspended_at: z.string().nullable() });
const scope = z.object({ total_count: z.number().int().nonnegative(), repositories: z.array(z.object({
  full_name: z.string().regex(/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/).max(256),
})).max(100) });

function sameOwner(expected: GithubConnectionOwner, actual: z.infer<typeof account>) {
  return actual.type === (expected.kind === 'organization' ? 'Organization' : 'User') &&
    actual.login.toLowerCase() === expected.account;
}

/** The spoke owns its App private key. Every repository read uses a short-lived installation token. */
export function customerGithubConnection(vault: Vault, request: typeof fetch = fetch) {
  const github: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== 'https://api.github.com' || url.username || url.password) throw new Error('Invalid GitHub endpoint');
    return request(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(5000) });
  };

  const get = (path: string, credential: string) => github('https://api.github.com' + path, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'platfolio', authorization: 'Bearer ' + credential },
  });

  let registering = false;
  async function register(input: z.infer<typeof GithubRegistrationSchema>): Promise<boolean> {
    if (registering) return false;
    registering = true;
    try {
      const saved = await vault.readGithubGrant();
      if (saved.grant) return false;
      const { appId, slug, privateKeyPem } = await exchangeManifestCode(input.code, github);
      if (!Number.isSafeInteger(appId) || appId < 1 || !/^[a-z0-9-]{1,39}$/.test(slug)) return false;
      const response = await get('/app', createAppJwt({ appId, privateKeyPem }));
      if (!response.ok) return false;
      const parsed = app.safeParse(await response.json());
      if (!parsed.success || parsed.data.id !== appId || parsed.data.slug !== slug || !sameOwner(input, parsed.data.owner) ||
          new URL(parsed.data.external_url).href !== new URL(input.siteOrigin).href ||
          parsed.data.name !== githubConnectionName(input.siteOrigin, input.state)) return false;
      await vault.writeGithubGrant({ appId, slug, privateKeyPem, account: input.account, kind: input.kind }, saved.version);
      return true;
    } catch { return false; }
    finally { registering = false; }
  }

  async function status(): Promise<Status> {
    let slug: string | undefined;
    try {
      const { grant } = await vault.readGithubGrant();
      if (!grant) return { status: 'pending' };
      slug = grant.slug;
      const response = await get('/app/installations?per_page=100', createAppJwt(grant));
      if (response.status === 401) return { status: 'expired', slug };
      if (!response.ok) return { status: 'failed', slug };
      const installs = z.array(installation).parse(await response.json());
      const [selected, ...others] = installs.filter((item) => item.app_id === grant.appId && sameOwner(grant, item.account));
      if (!selected) return { status: 'pending', slug };
      if (others.length || selected.repository_selection !== 'selected') return { status: 'failed', slug };
      if (selected.suspended_at) return { status: 'expired', slug };
      const { token, repositorySelection } = await createInstallationAccessToken({ ...grant, installationId: selected.id,
        permissions: { metadata: 'read' }, fetch: github });
      try {
        const repos = await get('/installation/repositories?per_page=100', token);
        if (!repos.ok || repositorySelection === 'all') return { status: 'failed', slug };
        const { repositories, total_count } = scope.parse(await repos.json());
        const names = Array.from(new Set(repositories.map((repo) => repo.full_name))).sort();
        if (names.length !== total_count || names.some((name) => !name.toLowerCase().startsWith(grant.account + '/'))) {
          return { status: 'failed', slug };
        }
        return names.length ? { status: 'verified', slug, repositories: names } : { status: 'pending', slug };
      } finally {
        await revokeInstallationAccessToken({ token, fetch: github });
      }
    } catch { return { status: 'failed', ...(slug ? { slug } : {}) }; }
  }

  return { register, status };
}
