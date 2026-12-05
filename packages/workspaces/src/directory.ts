import { paginateById } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { Store } from '@platfolio/contracts';
import type { InstallationJournal } from '../../contracts/src/installation-journal.ts';

type Spoke = components['schemas']['Spoke'];

export function presentSpoke(row: InstallationJournal): Spoke {
  const production = row.environments.find(({ name }) => name === 'production');
  const state = row.state === 'ready' ? 'succeeded' : row.state === 'failed' ? 'failed'
    : Date.parse(row.leaseUntil) <= Date.now() ? 'uncertain' : 'applying';
  return {
    id: row.id, name: row.name, packageReleaseId: row.packageReleaseId!, state, launchOperationId: row.id,
    ...(production ? { site: production.origin } : {}),
    evidence: row.events.map(({ at, step, state }) => ({ source: 'provider', freshness: 'current', observedAt: at,
      result: state === 'READY' ? 'verified' : state === 'FAILED' ? 'failed' : 'pending', reference: step })),
  };
}

export function spokeDirectory(store: Pick<Store, 'readTeamSpokeJournals' | 'readWorkspaceReview'>, siteOrigin: string) {
  return {
    async list(personId: string, teamId: string, query: Record<string, unknown>) {
      const records = await store.readTeamSpokeJournals(teamId, personId);
      if (!records) return;
      const items = records.map(presentSpoke).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      return paginateById(items, typeof query.limit === 'number' ? query.limit : 30,
        typeof query.cursor === 'string' ? query.cursor : undefined, ['spoke-directory', teamId, personId]);
    },
    async get(personId: string, teamId: string, id: string) {
      const row = (await store.readTeamSpokeJournals(teamId, personId))?.find((candidate) => candidate.id === id);
      if (!row) return;
      const spoke = presentSpoke(row);
      if (!row.updateOperationId || !(await store.readWorkspaceReview(row.updateOperationId, personId))?.operation) return spoke;
      return { ...spoke, evidence: [...(spoke.evidence ?? []).slice(-99), {
        source: 'platfolio' as const, freshness: 'current' as const, reference: 'Workspace update',
        link: { rel: 'workspace-update', label: 'Update progress', href: new URL('/dashboard/operations/' + row.updateOperationId, siteOrigin).href },
      }] };
    },
  };
}
