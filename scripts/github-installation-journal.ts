import { createHash } from 'node:crypto';
import { parse } from 'yaml';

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

export function readCiSpokeInputs(source: string) {
  const config = parse(source, { uniqueKeys: true }) as Record<string, unknown> | null;
  if (!config || typeof config !== 'object' || Array.isArray(config) ||
      Object.keys(config).some((key) => !['name', 'team', 'version', 'workspaceId', 'marketplace'].includes(key)) || config.version !== 1 ||
      typeof config.name !== 'string' || !/^[a-z][a-z0-9-]{1,62}$/.test(config.name) ||
      typeof config.team !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(config.team) ||
      typeof config.workspaceId !== 'string' || !/^[a-f0-9-]{36}$/.test(config.workspaceId)) {
    throw new Error('The spoke configuration needs version 1, a Railway workspaceId, and short team and name slugs.');
  }
  const origins = config.marketplace as Record<string, unknown> | undefined;
  const https = (origin: unknown): origin is string => typeof origin === 'string' && origin.startsWith('https://') &&
    URL.canParse(origin) && new URL(origin).origin === origin;
  if (origins !== undefined && (!origins || Object.keys(origins).sort().join(',') !== 'api,registry,site' ||
      !https(origins.api) || !https(origins.registry) || !https(origins.site))) {
    throw new Error('Supply exact HTTPS origins for the marketplace API, site, and registry.');
  }
  return { name: config.name, workspaceId: config.workspaceId, team: config.team,
    ...(origins ? { marketplace: origins as { api: string; registry: string; site: string } } : {}) };

}
