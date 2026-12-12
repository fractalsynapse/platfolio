import { parse } from 'yaml';
import type { components } from '../packages/api-contract/src/generated/product.d.ts';
import { GithubBuildRequestSchema, GithubBuildWorkflowSchema } from '../packages/contracts/src/github-build.ts';
import { GithubComposeSourceSchema } from '../packages/contracts/src/github-connection.ts';
import { githubTagCommit } from '../packages/contracts/src/github-tags.ts';
import { createStarterGit } from '../packages/deployments/src/starter-git.ts';

type SourceMaterials = components['schemas']['SourceReleaseMaterials'];
export type SourceReleaseSelection = {
  repository: string;
  repositoryId: number;
  commit: string;
  tag: string;
  composePath: string;
  overrides: string[];
  profiles: string[];
  inventory?: string | undefined;
  publicationWorkflow?: string | undefined;
};

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function eligibleWorkflow({ path, bytes }: { path: string; bytes: Buffer }) {
  const workflow = path.slice('.github/workflows/'.length);
  if (!GithubBuildRequestSchema.shape.workflow.safeParse(workflow).success) return false;
  try {
    return GithubBuildWorkflowSchema.safeParse(parse(utf8.decode(bytes))).success;
  } catch {
    return false;
  }
}

async function publicSourceApi(repository: string, repositoryId: number, request: typeof fetch) {
  if (!GithubComposeSourceSchema.shape.repository.safeParse(repository).success ||
      !Number.isSafeInteger(repositoryId) || repositoryId < 1) return;
  const endpoint = 'https://api.github.com/repos/' + repository;
  const anonymous = (path: string) => request(endpoint + path, { redirect: 'error',
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'platfolio' },
    signal: AbortSignal.timeout(5000) });
  const response = await anonymous('');
  if (!response.ok) return;
  const details = await response.json() as { id?: unknown; full_name?: unknown; private?: unknown; visibility?: unknown };
  if (details.id === repositoryId && details.full_name === repository && details.private === false && details.visibility === 'public') {
    return anonymous;
  }
}

export async function verifyPublicSourceRepository(repository: string, repositoryId: number, request: typeof fetch) {
  return Boolean(await publicSourceApi(repository, repositoryId, request).catch(() => undefined));
}

/** Verify the reviewed tree using GitHub's public repository identity, ref, and immutable Git objects. */
export async function readPublicSourceRelease(selection: SourceReleaseSelection, request = fetch,
  git: Pick<ReturnType<typeof createStarterGit>, 'readMaterials'> = createStarterGit()): Promise<SourceMaterials | undefined> {
  const { repository, repositoryId, tag, commit, composePath, overrides, profiles, inventory, publicationWorkflow } = selection;
  if (!GithubComposeSourceSchema.safeParse({ repository, tag, commit, composePath }).success ||
      !/^[a-f0-9]{40}$/.test(commit) || !Number.isSafeInteger(repositoryId) || repositoryId < 1 ||
      profiles.length > 20 || new Set(profiles).size !== profiles.length ||
      profiles.some((profile) => !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(profile))) return;
  try {
    const anonymous = await publicSourceApi(repository, repositoryId, request);
    if (!anonymous || await githubTagCommit(tag, anonymous) !== commit) return;
    const pinned = await git.readMaterials({ source: 'https://github.com/' + repository + '.git', commit, composePath,
      overrides, ...(inventory ? { inventory } : {}) });
    const eligible = pinned.workflows.filter(eligibleWorkflow).map(({ path }) => path);
    const selected = publicationWorkflow ?? (eligible.length === 1 ? eligible[0] : undefined);
    if (!selected || !eligible.includes(selected)) return;
    const describe = ({ path, digest }: { path: string; digest: string }) => ({ path, digest });
    const [compose, ...selectedFiles] = pinned.inputs.map(describe);
    if (!compose) return;
    return { repository, repositoryId, commit, compose, overrides: selectedFiles.slice(0, overrides.length),
      profiles, ...(selectedFiles[overrides.length] ? { inventory: selectedFiles[overrides.length] } : {}),
      workflows: pinned.workflows.map(describe), publicationWorkflow: selected };
  } catch {
    return;
  }
}
