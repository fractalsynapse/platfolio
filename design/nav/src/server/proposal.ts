import type { AstroGlobal } from 'astro';
import { current } from '../../../fixtures/runtime/session.ts';
import { alerts } from '../../../fixtures/entities/priorities.ts';
import { productClient } from '../../../fixtures/operations/product.ts';

export async function proposalInputs(Astro: Pick<AstroGlobal, 'params' | 'url' | 'request' | 'redirect'>) {
  const { state } = current();
  const { commerce, priorities } = state;
  const client = productClient();
  const proposalId = Astro.params.proposalId!;
  const params = Astro.url.searchParams;
  const revisionId = params.get('revisionId');
  const path = { proposalId };
  const updateLink = (changes: Record<string, string | undefined>) => {
    const url = new URL(Astro.url);
    for (const [key, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    return url.pathname + url.search;
  };
  const { data: proposal } = await client.GET('/proposals/{proposalId}', {
    params: { path, ...(revisionId && { query: { revisionId } }) },
  });
  if (!proposal) return new Response(null, { status: 404 });
  const { data: editions } = await client.GET('/proposals/{proposalId}/revisions', { params: { path } });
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
  const form = Astro.request.method === 'POST' ? await Astro.request.formData() : null;
  const action = form?.get('action');
  const source: 'personal' | 'team' =
    form?.get('source') === 'personal' || (!form && mode.startsWith('personal-')) ? 'personal' : 'team';
  let stage: 'edit' | 'saved' | 'stale' | 'review' =
    action === 'edit'
      ? 'edit'
      : action === 'review'
        ? 'review'
        : ['stale', 'outdated'].includes(mode)
          ? 'stale'
          : mode.endsWith('review')
            ? 'review'
            : mode.endsWith('saved') || mode === 'reallocated'
              ? 'saved'
              : 'edit';
  const rows = (source === 'personal' ? [proposalId] : [proposalId, alerts]).map((id) => {
    const current = source === 'personal' ? priorities.personal : (priorities.allocations.get(id) ?? 0);
    const next =
      source === 'personal'
        ? 1
        : form?.has(id) && action !== 'edit'
          ? Number(form.get(id))
          : stage === 'review' || (mode === 'reallocate' && !action)
            ? id === alerts
              ? 2
              : 7
            : current;
    return { id, title: priorities.proposals.find((p) => p.id === id)!.title, current, next };
  });
  let error: string | undefined;
  if (action === 'save' && show && ballot?.data) {
    if (revision !== form?.get('revision')) stage = 'stale';
    else if (source === 'personal') {
      // This historic proposal predates team-only budgets and has no public write operation.
      if (!priorities.personal) {
        priorities.personal = 1;
        priorities.proposals.find((p) => p.id === proposalId)!.totalCredits!++;
        state.revision++;
      }
      return Astro.redirect(updateLink({ ballot: 'personal-saved' }), 303);
    } else {
      const values = new Map(priorities.allocations);
      for (const row of rows) values.set(row.id, row.next);
      const result = await client.PUT('/teams/{teamId}/projects/{projectId}/ballot', {
        params: {
          path: ballotPath,
          header: { 'If-Match': revision, 'Idempotency-Key': crypto.randomUUID() },
        },
        body: {
          periodId: budget.periodId,
          allocations: [...values]
            .filter(([, n]) => n !== 0)
            .map(([proposalId, credits]) => ({ proposalId, credits })),
        },
      });
      if (result.data) return Astro.redirect(updateLink({ ballot: 'saved' }), 303);
      error = result.error?.title;
      stage = 'edit';
    }
  }
  const allocation =
    show && ballot?.data && account
      ? {
          team: account.displayName,
          available: budget.usable,
          personal: priorities.personal,
          stage,
          revision,
          rows,
          source,
          error,
          priorities: teamPath,
        }
      : undefined;
  return { proposal, editions, params, updateLink, allocation };
}
