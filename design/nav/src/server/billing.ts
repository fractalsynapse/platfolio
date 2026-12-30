import {orderedTeams} from '../../../../apps/web/src/server/team.ts';
import type { AstroGlobal } from 'astro';
import { current } from '../../../fixtures/runtime/session.ts';
import { productClient } from '../../../fixtures/operations/product.ts';

export async function invoiceInputs(Astro: Pick<AstroGlobal, 'url' | 'request' | 'redirect'>) {
  const { state } = current();
  const teamId = state.commerce.teamId;
  const team = state.teams.find((item) => item.id === teamId && item.role === 'owner');
  if (!team || state.installation.role !== 'hub') return new Response(null, { status: 404 });
  const client = productClient();
  const [history, credits] = await Promise.all([
    client.GET('/teams/{teamId}/orders/{orderId}/invoices', {
      params: { path: { teamId, orderId: 'development' } },
    }),
    client.GET('/teams/{teamId}/projects/{projectId}/credits', {
      params: { path: { teamId, projectId: state.commerce.budget.projectId } },
    }),
  ]);
  const invoices = history.data?.items;
  const id = Astro.url.searchParams.get('invoice');
  const selected = invoices?.find((row) => row.id === id);
  if (!invoices || !credits.data || (id !== 'all' && !selected)) return new Response(null, { status: 404 });
  const base = '/dashboard/teams/' + team.slug + '/development';
  const view = { teams: orderedTeams(state.teams), history: { team, invoices, selected, budget: credits.data, base } };
  return view;
}
