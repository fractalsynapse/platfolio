import type { GithubStarterDestination, GithubStarterPreview, GithubStarterPublish, GithubStarterSource }
  from '../../../contracts/src/github-connection.ts';
import { revokeInstallationAccessToken, type InstallationTokenRequest } from '../../../contracts/src/scm-github.ts';
import { verifyPublicSourceRepository } from '../github-source-release.ts';
import { createStarterGit } from '../starter-git.ts';

type Selected = { id: number; fullName: string; app: Pick<InstallationTokenRequest, 'appId' | 'installationId' | 'privateKeyPem'> };
type StarterGit = ReturnType<typeof createStarterGit>;
type StarterOrganization = { id: number; login: string; app: Selected['app'] };

export function customerGithubStarters(select: (repository: string) => Promise<Selected | undefined>,
  mint: (request: InstallationTokenRequest) => Promise<{ token: string }>, request: typeof fetch, git: StarterGit = createStarterGit(),
  selectOrganization?: () => Promise<StarterOrganization | undefined>) {
  const remote = (repository: string) => 'https://github.com/' + repository + '.git';
  const source = ({ sourceRepository, commit, composeDigest, reviewedAt, materials }: GithubStarterSource) =>
    ({ source: remote(sourceRepository), commit, composeDigest, reviewedAt, composePath: materials?.compose.path ?? 'compose.yaml',
      ...(materials ? { materials } : {}) });

  async function available(input: GithubStarterSource) {
    return !input.materials || await verifyPublicSourceRepository(input.sourceRepository, input.materials.repositoryId, request);
  }

  type ExistingDestination = Extract<GithubStarterDestination, { repositoryId: number }>;
  type NewDestination = Exclude<GithubStarterDestination, ExistingDestination>;

  async function destination(repository: string, selected: Selected, token: string): Promise<ExistingDestination | undefined> {
    const reply = await request('https://api.github.com/repos/' + selected.fullName, {
      headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json', 'user-agent': 'platfolio' },
    });
    if (!reply.ok) return;
    const details = await reply.json() as { id?: number; full_name?: string; default_branch?: string; archived?: boolean; disabled?: boolean };
    if (details.id !== selected.id || details.full_name?.toLowerCase() !== repository.toLowerCase() ||
      !details.default_branch || details.archived || details.disabled ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,159}$/.test(details.default_branch)) return;
    return { repository: selected.fullName, repositoryId: selected.id, branch: details.default_branch };
  }

  async function authorized<T>(repository: string, write: boolean,
    use: (target: ExistingDestination, token: string) => Promise<T>, installationId?: number) {
    const selected = await select(repository);
    if (!selected || installationId !== undefined && selected.app.installationId !== installationId) return;
    const { token } = await mint({ ...selected.app, repositoryIds: [selected.id],
      permissions: write ? { contents: 'write', workflows: 'write' } : { contents: 'read' }, fetch: request });
    try {
      const target = await destination(repository, selected, token);
      return target && await use(target, token);
    } finally { await revokeInstallationAccessToken({ token, fetch: request }).catch(() => undefined); }
  }

  function organizationName(repository: string, organization: StarterOrganization) {
    const [login, name, extra] = repository.split('/');
    if (extra === undefined && login?.toLowerCase() === organization.login.toLowerCase() &&
      name && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/.test(name) && !name.toLowerCase().endsWith('.git')) return name;
  }

  async function withCreationToken<T>(organization: StarterOrganization, use: (token: string) => Promise<T>) {
    const { token } = await mint({ ...organization.app, permissions: { repository_creation: 'write' }, fetch: request });
    try { return await use(token); }
    finally { await revokeInstallationAccessToken({ token, fetch: request }).catch(() => undefined); }
  }

  function githubRepository(repository: string, token: string) {
    return request('https://api.github.com/repos/' + repository, {
      headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json', 'user-agent': 'platfolio' },
    });
  }

  async function inspectNew(input: GithubStarterSource, visibility: NewDestination['visibility']) {
    const organization = await selectOrganization?.();
    const name = organization && organizationName(input.repository, organization);
    if (!organization || !name) return;
    const repository = organization.login + '/' + name;
    const free = await withCreationToken(organization, async (token) =>
      (await githubRepository(repository, token)).status === 404);
    if (!free) return;
    const snapshot = await git.inspect(source(input));
    if (snapshot.workflows.length > 50) return;
    const target: NewDestination = { repository, organization: { id: organization.id, login: organization.login },
      installationId: organization.app.installationId, visibility };
    return { destination: target, ...snapshot };
  }

  async function createOrReadRepository(organization: StarterOrganization, target: NewDestination, name: string,
    creationKey: string) {
    const description = 'Created with Platfolio · ' + creationKey;
    return withCreationToken(organization, async (token) => {
      const present = await githubRepository(target.repository, token);
      const response = present.status === 404
        ? await request('https://api.github.com/orgs/' + organization.login + '/repos', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + token, accept: 'application/vnd.github+json',
            'content-type': 'application/json', 'user-agent': 'platfolio' },
          body: JSON.stringify({ name, description, private: target.visibility === 'private', auto_init: false }),
        })
        : present;
      if (!response.ok) return;
      const details = await response.json() as { id?: number; full_name?: string; owner?: { id?: number };
        description?: string; visibility?: string; default_branch?: string };
      if (!Number.isSafeInteger(details.id) || details.id! < 1 || details.owner?.id !== organization.id ||
        details.full_name?.toLowerCase() !== target.repository.toLowerCase() || details.description !== description ||
        details.visibility !== target.visibility || !details.default_branch) return;
      return { repositoryId: details.id!, branch: details.default_branch };
    });
  }

  async function publishNew(input: GithubStarterPublish, target: NewDestination) {
    const organization = await selectOrganization?.();
    const name = organization && organizationName(target.repository, organization);
    const creationKey = input.creationKey;
    if (!organization || !name || !creationKey || organization.id !== target.organization.id ||
      organization.login.toLowerCase() !== target.organization.login.toLowerCase() ||
      organization.app.installationId !== target.installationId || input.source.createRepository?.visibility !== target.visibility ||
      input.source.repository.toLowerCase() !== target.repository.toLowerCase()) return;
    const approvedSource = source(input.source);
    const snapshot = await git.inspect(approvedSource);
    if (snapshot.commit !== input.expected.commit || snapshot.tree !== input.expected.tree || snapshot.workflows.length > 50) return;
    const created = await createOrReadRepository(organization, target, name, creationKey);
    if (!created) return;
    return authorized(target.repository, true, async (verified, token) => {
      if (verified.repositoryId !== created.repositoryId || verified.branch !== created.branch) return;
      return git.publish(approvedSource, input.expected, { url: remote(verified.repository), branch: verified.branch, token });
    }, target.installationId);
  }

  return {
    async inspect(input: GithubStarterSource): Promise<GithubStarterPreview | undefined> {
      if (input.repository.toLowerCase() === input.sourceRepository.toLowerCase() || !await available(input)) return;
      if (input.createRepository) return inspectNew(input, input.createRepository.visibility);
      return authorized(input.repository, false, async (target) => {
        const snapshot = await git.inspect(source(input));
        if (snapshot.workflows.length > 50) return;
        return { destination: target, ...snapshot };
      });
    },
    async publish(input: GithubStarterPublish) {
      if (input.source.repository.toLowerCase() === input.source.sourceRepository.toLowerCase() || !await available(input.source)) return;
      const expected = input.expected.destination;
      if ('organization' in expected) return publishNew(input, expected);
      if (input.creationKey || input.source.createRepository) return;
      return authorized(input.source.repository, true, async (target, token) => {
        if (target.repository !== expected.repository || target.repositoryId !== expected.repositoryId || target.branch !== expected.branch) return;
        return git.publish(source(input.source), input.expected, { url: remote(target.repository), branch: target.branch, token });
      });
    },
  };
}
