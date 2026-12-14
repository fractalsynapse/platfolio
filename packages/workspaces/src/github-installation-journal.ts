import { createHash } from 'node:crypto';

export function installationReviewDigest(value: unknown) {
  const canonical = JSON.stringify(value, (_key, row: unknown) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
    return Object.fromEntries(Object.entries(row).sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1));
  });
  return createHash('sha256').update(canonical).digest('hex');
}

type GitHubDeployment<Snapshot> = { id: number; sha: string; payload: Snapshot };
const journalTask = 'platfolio.installation.v1';

export function githubInstallationJournal<Snapshot>(options: {
  repository: string; commit: string; token: string; target: string; request?: typeof fetch;
  validate(value: unknown): Snapshot;
}) {
  const { repository, commit, token, target, request = fetch } = options;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !/^[a-f0-9]{40}$/.test(commit) || !token) {
    throw new Error('Run installation planning from a trusted GitHub Actions checkout.');
  }
  const environment = 'platfolio-journal-' + installationReviewDigest(target).slice(0, 32);
  const endpoint = 'https://api.github.com/repos/' + repository + '/deployments';
  async function github(url: string, body?: object): Promise<unknown> {
    const response = await request(url, {
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error('GitHub could not access the installation journal (HTTP ' + response.status + ').');
    return response.json();
  }
  function snapshot(input: unknown): GitHubDeployment<Snapshot> {
    const row = input as Partial<GitHubDeployment<unknown>> & { task?: string; environment?: string };
    if (!row || !Number.isSafeInteger(row.id) || !/^[a-f0-9]{40}$/.test(row.sha ?? '') ||
        row.task !== journalTask || row.environment !== environment) {
      throw new Error('GitHub returned an unexpected installation journal record.');
    }
    // GitHub can return either an object or its serialized string representation.
    return { id: row.id!, sha: row.sha!, payload: options.validate(
      typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload) };
  }
  return {
    async latest() {
      const query = new URLSearchParams({ task: journalTask, environment, per_page: '1' });
      const result = await github(endpoint + '?' + query);
      if (!Array.isArray(result)) throw new Error('GitHub did not return deployment history.');
      return result.length ? snapshot(result[0]) : undefined;
    },
    async save(payload: Snapshot) {
      const saved = snapshot(await github(endpoint, {
        ref: commit, task: journalTask, environment, auto_merge: false, required_contexts: [],
        production_environment: false, description: 'Platfolio installation journal', payload,
      }));
      if (saved.sha !== commit || installationReviewDigest(saved.payload) !== installationReviewDigest(payload)) {
        throw new Error('GitHub did not persist the exact installation checkpoint.');
      }
      return saved.id;
    },
  };
}

export function readCiSpokeInputs(env: NodeJS.ProcessEnv) {
  const { RAILWAY_WORKSPACE_ID: workspaceId, PLATFOLIO_SPOKE_NAME: name,
    PLATFOLIO_SPOKE_TEAM: team, PLATFOLIO_SPOKE_HUB_API: api,
    PLATFOLIO_SPOKE_HUB_REGISTRY: registry, PLATFOLIO_SPOKE_HUB_SITE: site } = env;
  if (!name || !/^[a-z][a-z0-9-]{1,62}$/.test(name) ||
      !team || !/^[a-z][a-z0-9-]{0,62}$/.test(team) ||
      !workspaceId || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(workspaceId)) {
    throw new Error('Set RAILWAY_WORKSPACE_ID, PLATFOLIO_SPOKE_TEAM and PLATFOLIO_SPOKE_NAME in the GitHub environment.');
  }
  const https = (origin: unknown): origin is string => typeof origin === 'string' && origin.startsWith('https://') &&
    URL.canParse(origin) && new URL(origin).origin === origin;
  if (!api && !registry && !site) return { name, workspaceId, team };
  if (!https(api) || !https(registry) || !https(site)) {
    throw new Error('Supply all three exact HTTPS marketplace origins or leave them empty for an isolated spoke.');
  }
  return { name, workspaceId, team, marketplace: { api, registry, site } };
}
