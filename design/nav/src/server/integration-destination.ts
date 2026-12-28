import type { AstroGlobal } from 'astro';
import { current } from '../../../fixtures/runtime/session.ts';
import { productClient } from '../../../fixtures/operations/product.ts';

export async function selectionInputs(Astro: Pick<AstroGlobal, 'url' | 'request' | 'redirect'>) {
  const { state } = current();
  const integrationId = Astro.url.searchParams.get('id')!;
  const { data: integration } = await productClient().GET('/integrations/{integrationId}', {
    params: { path: { integrationId } },
  });
  if (!integration) return new Response(null, { status: 404 });
  const teams = state.teams.filter((t) => t.id === state.store.teamId && t.role === 'owner');
  const view = { selection: { integration, teams, installation: state.installation } };
  return view;
}
