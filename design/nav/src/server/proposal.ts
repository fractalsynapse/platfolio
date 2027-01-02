import type { PageInputs } from '../../../../apps/web/src/server/page-inputs.d.ts';
import type { AstroGlobal } from 'astro';
import { current } from '../../../fixtures/runtime/session.ts';
import { alerts } from '../../../fixtures/entities/priorities.ts';
import { productClient } from '../../../fixtures/operations/product.ts';

export async function proposalInputs(Astro: Pick<AstroGlobal, 'params' | 'url' | 'request' | 'redirect'>) {
  if (Astro.request.method !== 'GET') return new Response(null, {status:405, headers:{Allow:'GET'}});
  const { state } = current();
  const { commerce, priorities } = state;
  const client = productClient();
  const proposalId = Astro.params.proposalId!;
  const params = Astro.url.searchParams;
  const revisionId = params.get('revisionId');
  const path = { proposalId };
  const { data: proposal } = await client.GET('/proposals/{proposalId}', {
    params: { path, ...(revisionId && { query: { revisionId } }) },
  });
  if (!proposal) return new Response(null, { status: 404 });
  const { teamId, budget } = commerce;
  const account = state.teams.find((t) => t.id === teamId && t.role === 'owner');
  const teamPath = '/dashboard/teams/' + teamId + '/projects/platfolio/priorities';
  const mode = params.get('ballot') ?? '';
  const show = account && state.scenario.startsWith('priorities-') && mode && proposal.votingOpen;
  const ballotPath = { teamId, projectId: 'platfolio' };
  const ballot = show
    ? await client.GET('/teams/{teamId}/projects/{projectId}/ballot', { params: { path: ballotPath } })
    : null;
  const revision = ballot?.response.headers.get('etag') ?? '';
  const source = mode.startsWith('personal-') ? 'personal' : 'team';
  const stage = ['stale', 'outdated'].includes(mode) ? 'stale'
    : mode.endsWith('review') ? 'review'
    : mode.endsWith('saved') || mode === 'reallocated' ? 'saved' : 'edit';
  const rows = (source === 'personal' ? [proposalId] : [proposalId, alerts]).map((id) => {
    const current = source === 'personal' ? priorities.personal : (priorities.allocations.get(id) ?? 0);
    const next = source === 'personal' ? 1 : stage === 'review' || mode === 'reallocate'
      ? id === alerts ? 2 : 7 : current;
    return { id, title: priorities.proposals.find((p) => p.id === id)!.title, current, next };
  });
  const allocation: PageInputs['allocation'] =
    show && ballot?.data && account
      ? {
          team: account.displayName,
          available: budget.usable,
          personal: priorities.personal,
          stage,
          revision,
          rows,
          source,
          error: undefined,
          priorities: teamPath,
        }
      : undefined;
  return { allocation };
}
