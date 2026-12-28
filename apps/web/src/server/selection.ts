import type { APIContext } from 'astro';
import type { components } from '@platfolio/api-contract/product-types';
import { productClient } from './product.ts';
import { readWorkspaceTeams } from './team.ts';
import type { PageInputs } from './page-inputs.d.ts';

type Page = Pick<APIContext, 'request' | 'locals' | 'url'>;

// Resolve the last selected team from a server session. Its identifier is
// navigation context only. Check the current membership again for each view.
async function activeOwner({ request, locals }: Page) {
  const { identity } = locals;
  if (identity.state !== 'authenticated' || !identity.session.activeTeamId) return;
  const client = productClient(request, identity.access);
  const teams = await readWorkspaceTeams(client);
  const team = teams?.find((t) => t.id === identity.session.activeTeamId && t.role === 'owner');
  if (team) return { client, team, installationId: identity.session.installationId };
}

export async function integrationSelection(
  page: Page,
  integration: NonNullable<PageInputs['integration']>['selection']['integration'],
): Promise<PageInputs['integration']> {
  if (page.url.searchParams.get('choose') !== '1') return;
  const owner = await activeOwner(page);
  if (!owner) return;
  const { client, team, installationId } = owner;
  const installation = (await client.GET('/system').catch(() => null))?.data;
  if (installation?.id === installationId) return { selection: { integration, teams: [team], installation } };
}

export async function allocationReview(
  page: Page,
  proposal: components['schemas']['Proposal'],
): Promise<PageInputs['allocation']> {
  if (!page.url.searchParams.has('ballot') || !proposal.votingOpen) return;
  const owner = await activeOwner(page);
  if (!owner) return;
  const { client, team } = owner;
  const path = { teamId: team.id, projectId: proposal.projectId };
  const result = await client
    .GET('/teams/{teamId}/projects/{projectId}/ballot', { params: { path } })
    .catch(() => null);
  const ballot = result?.data;
  const draft = ballot?.draft;
  if (
    !ballot ||
    !draft ||
    draft.proposalId !== proposal.id ||
    !draft.allocations.some((a) => a.proposalId === proposal.id)
  )
    return;
  const rows = [];
  for (const { proposalId: id, credits: next } of draft.allocations) {
    const row =
      id === proposal.id
        ? proposal
        : (
            await client
              .GET('/proposals/{proposalId}', { params: { path: { proposalId: id } } })
              .catch(() => null)
          )?.data;
    if (!row || row.id !== id || row.projectId !== path.projectId) return;
    const current =
      draft.source === 'personal'
        ? draft.personalCredits
        : (ballot.allocations.find((a) => a.proposalId === id)?.credits ?? 0);
    rows.push({ id, title: row.title, current, next });
  }
  return {
    team: team.displayName,
    available: ballot.budget.usable,
    personal: draft.personalCredits,
    stage: draft.stage,
    revision: result?.response.headers.get('etag') ?? '',
    rows,
    source: draft.source,
    error: undefined,
    priorities:
      '/dashboard/teams/' +
      encodeURIComponent(team.slug) +
      '/projects/' +
      encodeURIComponent(path.projectId) +
      '/priorities',
  };
}
