import type { GithubStarterDestination, GithubStarterPreview, GithubStarterPublish, GithubStarterSource }
  from '../packages/contracts/src/github-connection.ts';
import { revokeInstallationAccessToken, type InstallationTokenRequest } from '../packages/contracts/src/scm-github.ts';
import { verifyPublicSourceRepository } from '../packages/deployments/src/github-source-release.ts';
import { createStarterGit } from '../packages/deployments/src/starter-git.ts';

type Selected = { id: number; fullName: string; app: Pick<InstallationTokenRequest, 'appId' | 'installationId' | 'privateKeyPem'> };
type StarterGit = ReturnType<typeof createStarterGit>;

export function customerGithubStarters(select: (repository: string) => Promise<Selected | undefined>,
  mint: (request: InstallationTokenRequest) => Promise<{ token: string }>, request: typeof fetch, git: StarterGit = createStarterGit()) {
  const remote = (repository: string) => 'https://github.com/' + repository + '.git';
  const source = ({ sourceRepository, commit, composeDigest, reviewedAt, materials }: GithubStarterSource) =>
    ({ source: remote(sourceRepository), commit, composeDigest, reviewedAt, composePath: materials?.compose.path ?? 'compose.yaml',
      ...(materials ? { materials } : {}) });

  async function available(input: GithubStarterSource) {
    return !input.materials || await verifyPublicSourceRepository(input.sourceRepository, input.materials.repositoryId, request);
  }

  async function destination(repository: string, selected: Selected, token: string): Promise<GithubStarterDestination | undefined> {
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
    use: (target: GithubStarterDestination, token: string) => Promise<T>) {
    const selected = await select(repository);
    if (!selected) return;
    const { token } = await mint({ ...selected.app, repositoryIds: [selected.id],
      permissions: write ? { contents: 'write', workflows: 'write' } : { contents: 'read' }, fetch: request });
    try {
      const target = await destination(repository, selected, token);
      return target && await use(target, token);
    } finally { await revokeInstallationAccessToken({ token, fetch: request }).catch(() => undefined); }
  }

  return {
    async inspect(input: GithubStarterSource): Promise<GithubStarterPreview | undefined> {
      if (input.repository.toLowerCase() === input.sourceRepository.toLowerCase() || !await available(input)) return;
      return authorized(input.repository, false, async (target) => {
        const snapshot = await git.inspect(source(input));
        if (snapshot.workflows.length > 50) return;
        return { destination: target, ...snapshot };
      });
    },
    async publish(input: GithubStarterPublish) {
      if (input.source.repository.toLowerCase() === input.source.sourceRepository.toLowerCase() || !await available(input.source)) return;
      return authorized(input.source.repository, true, async (target, token) => {
        const { destination: expected } = input.expected;
        if (target.repository !== expected.repository || target.repositoryId !== expected.repositoryId || target.branch !== expected.branch) return;
        return git.publish(source(input.source), input.expected, { url: remote(target.repository), branch: target.branch, token });
      });
    },
  };
}
