import { readPublicSourceRelease } from '../github-source-release.ts';
import { customerGithubStarters } from './customer-github-starters.ts';
import { customerGithubBuilds } from './customer-github-builds.ts';
import { createHash } from 'node:crypto';
import { publishedGithubImage } from './customer-github-release-image.ts';
import { githubTagCommit } from '../../../contracts/src/github-tags.ts';
import { githubConnectionName, GithubAppIdentitySchema, GithubAppInstallationsSchema, GithubInstallationRepositoriesSchema, GithubComposePathSchema, GithubComposeReadSchema, GithubTagNameSchema, type GithubComposeFilesRequestSchema, type GithubTagRequestSchema,
  type GithubAccount, type GithubAppInstallation, type GithubConnectionOwner, type GithubConnectionStatus, type GithubComposeRead, type GithubComposeFile,
  type GithubPublicSourceRelease, type GithubDisconnect, type GithubDisconnectTarget, type GithubRegistration, type GithubStarterPublish, type GithubStarterSource } from '../../../contracts/src/github-connection.ts';
import { createAppJwt, createInstallationAccessToken, exchangeManifestCode, readRepositoryFile, RepositoryReadError, revokeInstallationAccessToken } from '../../../contracts/src/scm-github.ts';

type GithubAppGrant = GithubConnectionOwner & { appId: number; slug: string; privateKeyPem: string };
export type GithubGrantRecord = GithubAppGrant | { disconnectedBy: string };
type Vault = {
  readGithubGrant(): Promise<{ version: number; grant: GithubGrantRecord | undefined }>;
  writeGithubGrant(grant: GithubGrantRecord, version: number): Promise<void>;
};
function sameOwner(expected: GithubConnectionOwner, actual: GithubAccount) {
  return actual.type === (expected.kind === 'organization' ? 'Organization' : 'User') &&
    actual.login.toLowerCase() === expected.account;
}

function validResource(grant: GithubAppGrant) {
  return grant.account + '/' + grant.slug;
}

const githubAppIdentity = GithubAppIdentitySchema.omit({ public: true });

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
    const installs = GithubAppInstallationsSchema.parse(await response.json());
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
      const { repositories, total_count } = GithubInstallationRepositoriesSchema.parse(await repos.json());
      const names = Array.from(new Set(repositories.map((repo) => repo.full_name))).sort();
      if (names.length !== total_count || names.some((name) => !name.toLowerCase().startsWith(grant.account + '/'))) {
        throw new Error('The returned repositories do not match the selected scope');
      }
      return repositories.sort((a, b) => a.full_name.localeCompare(b.full_name));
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

  function register(input: GithubRegistration): Promise<boolean> {
    return exclusive(async () => {
      const saved = await vault.readGithubGrant();
      if (saved.grant && 'appId' in saved.grant) return false;
      const { appId, slug, privateKeyPem } = await exchangeManifestCode(input.code, github);
      if (!Number.isSafeInteger(appId) || appId < 1 || !/^[a-z0-9-]{1,39}$/.test(slug)) return false;
      const response = await githubApi('/app', createAppJwt({ appId, privateKeyPem }));
      if (!response.ok) return false;
      const parsed = githubAppIdentity.safeParse(await response.json());
      if (!parsed.success || parsed.data.id !== appId || parsed.data.slug !== slug || !sameOwner(input, parsed.data.owner) ||
          new URL(parsed.data.external_url).href !== new URL(input.siteOrigin).href ||
          parsed.data.name !== githubConnectionName(input.siteOrigin, input.state)) return false;
      // GitHub's authenticated App response omits visibility. An anonymous client can only see public Apps.
      const anonymous = await github('https://api.github.com/apps/' + slug,
        { headers: { accept: 'application/vnd.github+json', 'user-agent': 'platfolio' } });
      if (anonymous.status !== 404) return false;
      await vault.writeGithubGrant({ appId, slug, privateKeyPem, account: input.account, kind: input.kind }, saved.version);
      return true;
    }, false);
  }

  function starterOrganization(grant: GithubAppGrant, installation: GithubAppInstallation | undefined) {
    const account = installation?.account;
    if (grant.kind !== 'organization' || !account?.id || !installation ||
      installation.repository_selection !== 'selected' || installation.suspended_at) return;
    return { id: account.id, login: account.login, repositoryCreation: installation.permissions?.repository_creation === 'write' };
  }

  async function status(): Promise<GithubConnectionStatus> {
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
      const repositories = (await listRepositories(grant, result.selected.id)).map((item) => item.full_name);
      const organization = starterOrganization(grant, result.selected);
      return { status: repositories.length || organization?.repositoryCreation ? 'verified' : 'pending', slug,
        ...(repositories.length ? { repositories } : {}), ...(organization ? { organization } : {}) };
    } catch { return { status: 'failed', ...(slug ? { slug } : {}) }; }
  }

  async function selectedRepository(name: string) {
    const { grant, version } = await vault.readGithubGrant();
    if (!grant || 'disconnectedBy' in grant) return;
    const result = await inspect(grant);
    if (result.state !== 'available' || !result.selected || result.selected.suspended_at ||
      result.selected.repository_selection !== 'selected') return;
    const repository = (await listRepositories(grant, result.selected.id))
      .find(({ full_name }) => full_name.toLowerCase() === name.toLowerCase());
    if (repository) return { id: repository.id, fullName: repository.full_name, version,
      appId: grant.appId, installationId: result.selected.id, privateKeyPem: grant.privateKeyPem };
  }
  const starters = customerGithubStarters(async (name) => {
    const selected = await selectedRepository(name);
    if (selected) return { id: selected.id, fullName: selected.fullName, app: selected };
  }, createInstallationAccessToken, github, undefined, async () => {
    const { grant } = await vault.readGithubGrant();
    if (!grant || 'disconnectedBy' in grant) return;
    const installation = await inspect(grant);
    if (installation.state !== 'available' || !installation.selected) return;
    const organization = starterOrganization(grant, installation.selected);
    if (organization?.repositoryCreation) return { ...organization,
      app: { appId: grant.appId, installationId: installation.selected.id, privateKeyPem: grant.privateKeyPem } };
  });
  const buildProvider = customerGithubBuilds(selectedRepository, github);
  const builds = { observe: buildProvider.observe, dispatch: (input: Parameters<typeof buildProvider.dispatch>[0]) =>
    exclusive(() => buildProvider.dispatch(input), { state: 'blocked', reason: 'connection' }) };
  const inspectStarter = (input: GithubStarterSource) => starters.inspect(input).catch(() => undefined);
  const publishStarter = (input: GithubStarterPublish) => exclusive(() => starters.publish(input), undefined);

  async function readScopedRepository<T>(name: string, read: (selected: NonNullable<Awaited<ReturnType<typeof selectedRepository>>>,
    api: (path: string) => Promise<Response>) => Promise<T>) {
    const repository = await selectedRepository(name);
    if (!repository) return;
    const { token } = await createInstallationAccessToken({ ...repository, repositoryIds: [repository.id],
      permissions: { contents: 'read' }, fetch: github });
    try {
      const result = await read(repository, (path) => githubApi('/repos/' + repository.fullName + path, token));
      const current = await vault.readGithubGrant();
      if (current.version === repository.version && current.grant && !('disconnectedBy' in current.grant)) return result;
    } finally { await revokeInstallationAccessToken({ token, fetch: github }); }
  }

  async function listTags({ repository, page, limit }: ReturnType<typeof GithubTagRequestSchema.parse>) {
    return readScopedRepository(repository, async (_selected, api) => {
      const response = await api('/tags?' + new URLSearchParams({ per_page: String(limit), page: String(page) }).toString());
      if (!response.ok) throw new Error('GitHub tags could not be read');
      const tags: unknown = await response.json();
      if (!Array.isArray(tags) || tags.length > limit) throw new Error('Unexpected GitHub tag response');
      const items = tags.flatMap((entry) => {
        const name = GithubTagNameSchema.safeParse(entry?.name);
        return name.success ? [name.data] : [];
      });
      return { items, hasNext: page < 1000 && (response.headers.get('link') ?? '').includes('rel="next"') };
    });
  }

  async function readCompose(input: GithubComposeRead): Promise<GithubComposeFile | undefined> {
    const source = GithubComposeReadSchema.safeParse(input);
    if (!source.success) return;
    const { repository, tag, composePath } = source.data;
    const defaultsPath = 'hostingDefaultsPath' in source.data ? source.data.hostingDefaultsPath : undefined;
    const expectedCommit = 'commit' in source.data ? source.data.commit : undefined;
    try {
      return await readScopedRepository(repository, async (selected, api) => {
        const commit = tag ? await githubTagCommit(tag, api) : expectedCommit;
        if (!commit || expectedCommit && commit !== expectedCommit) return;
        const readFile = (path: string) => readRepositoryFile({ ...selected, repo: selected.fullName,
          ref: commit, path, verifiedRepositoryId: selected.id, fetch: github });
        const file = await readFile(composePath);
        const hostingDefaults = defaultsPath && await readFile(defaultsPath).then(
          ({ content }) => Buffer.byteLength(content) <= 131072
            ? { state: 'read' as const, filename: defaultsPath, text: content }
            : { state: 'unreadable' as const, filename: defaultsPath },
          (error: unknown) => ({ filename: defaultsPath, state: error instanceof RepositoryReadError &&
            error.failure.kind === 'not-found' ? 'missing' as const : 'unreadable' as const }),
        );
        return { repository: file.repo, commit: file.ref, composePath: file.path, text: file.content,
          ...(tag ? { tag } : {}), ...(hostingDefaults ? { hostingDefaults } : {}) };
      });
    } catch { return undefined; }
  }

  async function listComposeFiles(input: ReturnType<typeof GithubComposeFilesRequestSchema.parse>) {
    return readScopedRepository(input.repository, async (_repository, api) => {
      const commit = await githubTagCommit(input.tag, api);
      if (!commit) return;
      if (input.commit && input.commit !== commit) return 'changed' as const;
      const result = await api('/git/trees/' + commit + '?recursive=1');
      if (!result.ok) throw new Error('GitHub did not return the tagged tree');
      const tree = await result.json() as { truncated?: boolean; tree?: { path?: unknown; mode?: unknown }[] };
      if (!Array.isArray(tree.tree)) throw new Error('GitHub returned an invalid tree');
      const paths = tree.tree.flatMap(({ path, mode }) => {
        const value = GithubComposePathSchema.safeParse(path);
        return value.success && (mode === '100644' || mode === '100755') &&
          /(?:^|\/)(?:docker-)?compose(?:[._-][^/]+)?\.ya?ml$/i.test(value.data) ? [value.data] : [];
      }).sort((a, b) => (a === 'compose.yaml' ? -1 : b === 'compose.yaml' ? 1 : a.localeCompare(b)));
      const end = input.offset + input.limit;
      return { commit, items: paths.slice(input.offset, end), complete: tree.truncated === false && paths.length <= 10000,
        hasNext: end < Math.min(paths.length, 10000) };
    });
  }
  function releaseImage(source: { repository: string; tag: string; commit: string }, service: string, singleBuild: boolean) {
    return readScopedRepository(source.repository, (selected, api) =>
      publishedGithubImage({ ...source, repository: selected.fullName }, selected.id, service, singleBuild, api, request));
  }

  async function publicTag(source: GithubPublicSourceRelease) {
    return readScopedRepository(source.repository, async (selected, scoped) => {
      if (await githubTagCommit(source.tag, scoped) !== source.commit) return;
      return readPublicSourceRelease({ ...source, repository: selected.fullName, repositoryId: selected.id }, request);
    });
  }

  async function impact(grant: GithubAppGrant, selected: GithubAppInstallation | undefined) {
    const repositories = selected?.repository_selection === 'selected' && !selected.suspended_at
      ? (await listRepositories(grant, selected.id)).map((item) => item.full_name) : [];
    const fingerprint = createHash('sha256').update(JSON.stringify([selected ?? null, repositories])).digest('hex');
    return { repositories, fingerprint };
  }

  async function disconnectTarget(): Promise<GithubDisconnectTarget | undefined> {
    const { grant, version } = await vault.readGithubGrant();
    if (!grant || 'disconnectedBy' in grant) return;
    const result = await inspect(grant);
    if (result.state === 'expired') return;
    return { revision: version, resource: validResource(grant), installationId: result.selected?.id ?? null,
      ...await impact(grant, result.selected) };
  }

  function disconnect(input: GithubDisconnect): Promise<'revoked' | 'stale' | 'unavailable'> {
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

  return { register, status, disconnectTarget, disconnect, readCompose, listTags, listComposeFiles, releaseImage, publicTag, inspectStarter, publishStarter, builds };
}
