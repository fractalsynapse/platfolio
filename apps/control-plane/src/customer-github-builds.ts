import { parse } from 'yaml';
import { GithubBuildDispatchSchema, GithubBuildHeadSchema, GithubBuildRepositorySchema, GithubBuildRunListSchema,
  GithubBuildRunSchema, GithubBuildWorkflowSchema, type GithubBuildObservation, type GithubBuildRequest,
  type GithubBuildResult, type GithubBuildRun } from '../../../packages/contracts/src/github-build.ts';
import { createInstallationAccessToken, readRepositoryFile, revokeInstallationAccessToken } from '../../../packages/contracts/src/scm-github.ts';

export type BuildRepository = { id: number; fullName: string; appId: number; installationId: number; privateKeyPem: string };
const apiVersion = '2026-03-10';
const unconfirmed = { state: 'unconfirmed' } as const;
const connection = { state: 'blocked', reason: 'connection' } as const;

function correlation({ buildId, attempt }: GithubBuildRequest) {
  return buildId + '-' + attempt;
}

function observed(value: GithubBuildRun, input: GithubBuildRequest, repositoryId: number): GithubBuildResult | undefined {
  if (value.event !== 'workflow_dispatch' || value.head_sha !== input.commit || value.run_attempt !== 1 ||
    value.path.split('@')[0] !== '.github/workflows/' + input.workflow ||
    value.display_title !== 'Platfolio build ' + correlation(input) ||
    value.repository.id !== repositoryId || value.head_repository.id !== repositoryId) return;
  return { state: value.status === 'completed' ? value.conclusion === 'success' ? 'built' : 'failed' : 'running', runId: value.id, repositoryId };
}

export function customerGithubBuilds(select: (repo: string) => Promise<BuildRepository | undefined>, github: typeof fetch) {
  async function withToken(input: GithubBuildRequest, scope: 'read' | 'write',
    execute: (repository: BuildRepository, request: (path: string, body?: object) => Promise<Response>) => Promise<GithubBuildResult>) {
    const repository = await select(input.repository).catch(() => undefined);
    if (!repository) return connection;
    const token = await createInstallationAccessToken({ ...repository, repositoryIds: [repository.id],
      permissions: { actions: scope, contents: 'read' }, fetch: github }).catch(() => undefined);
    if (!token) return connection;
    const api = (path: string, body?: object) => github('https://api.github.com/repos/' + repository.fullName + path, {
      headers: { authorization: 'Bearer ' + token.token, 'x-github-api-version': apiVersion, 'user-agent': 'platfolio',
        accept: 'application/vnd.github+json', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    });
    try { return await execute(repository, api); }
    finally { await revokeInstallationAccessToken({ token: token.token, fetch: github }).catch(() => undefined); }
  }

  return {
    async dispatch(input: GithubBuildRequest): Promise<GithubBuildResult> {
      return withToken(input, 'write', async (repository, api) => {
        const branch = await (async () => {
          const result = await api('');
          if (!result.ok) return;
          const { id, default_branch } = GithubBuildRepositorySchema.parse(await result.json());
          if (id !== repository.id) return;
          return default_branch;
        })().catch(() => undefined);
        if (!branch) return connection;
        try {
          const file = await readRepositoryFile({ ...repository, repo: repository.fullName, ref: input.commit,
            path: '.github/workflows/' + input.workflow, verifiedRepositoryId: repository.id, fetch: github });
          if (!GithubBuildWorkflowSchema.safeParse(parse(file.content)).success) return { state: 'blocked', reason: 'workflow' };
        } catch { return { state: 'blocked', reason: 'workflow' }; }
        const head = await api('/commits/' + encodeURIComponent(branch)).then(async (result) =>
          result.ok ? GithubBuildHeadSchema.parse(await result.json()).sha : undefined).catch(() => undefined);
        if (head !== input.commit) return { state: 'blocked', reason: 'source' };
        try {
          const reply = await api('/actions/workflows/' + encodeURIComponent(input.workflow) + '/dispatches',
            { ref: branch, inputs: { source_commit: input.commit, build_id: correlation(input) } });
          if (reply.status === 401 || reply.status === 403) return connection;
          if (reply.status === 404 || reply.status === 422) return { state: 'blocked', reason: 'workflow' };
          if (reply.status !== 200) return unconfirmed;
          const accepted = GithubBuildDispatchSchema.safeParse(await reply.json());
          return accepted.success ? { state: 'running', runId: accepted.data.workflow_run_id, repositoryId: repository.id } : unconfirmed;
        } catch { return unconfirmed; }
      });
    },
    async observe(input: GithubBuildObservation): Promise<GithubBuildResult> {
      return withToken(input, 'read', async (repository, api) => {
        try {
          if (input.runId) {
            const reply = await api('/actions/runs/' + input.runId);
            if (!reply.ok) return unconfirmed;
            const record = GithubBuildRunSchema.parse(await reply.json());
            return record.id === input.runId ? observed(record, input, repository.id) ?? { state: 'blocked', reason: 'source' } : unconfirmed;
          }
          const query = new URLSearchParams({ event: 'workflow_dispatch', head_sha: input.commit, per_page: '100' });
          const reply = await api('/actions/workflows/' + encodeURIComponent(input.workflow) + '/runs?' + query);
          if (!reply.ok) return unconfirmed;
          const { total_count, workflow_runs } = GithubBuildRunListSchema.parse(await reply.json());
          if (total_count > workflow_runs.length) return unconfirmed;
          const matches = workflow_runs.map((value) => observed(value, input, repository.id)).filter(Boolean);
          return matches.length === 1 ? matches[0]! : unconfirmed;
        } catch { return unconfirmed; }
      });
    },
  };
}
