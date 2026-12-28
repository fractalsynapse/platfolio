import {orderedTeams} from '../../../../apps/web/src/server/team.ts';
import type { AstroGlobal } from 'astro';
import { current } from '../../../fixtures/runtime/session.ts';
import type { Model } from './contracts.ts';
import { productClient } from '../../../fixtures/operations/product.ts';

export async function agentInputs(Astro: Pick<AstroGlobal, 'url' | 'request' | 'redirect'>) {
  const { state } = current();
  const teamId = 'product-engineering';
  const team = state.teams.find((t) => t.id === teamId && t.role === 'owner');
  if (!team) return new Response(null, { status: 404 });
  const client = productClient();
  const back = '/dashboard/teams/' + teamId + '/settings';
  const view = Astro.url.searchParams.get('agent')!;
  let error: string | undefined;
  let issued: Model['AgentApiKeyIssued'] | undefined;
  const grantUrl = '/teams/{teamId}/agent-grants/{agentGrantId}/keys';
  const expiresAt = '2027-01-25T15:24:00Z';
  if (Astro.request.method === 'POST') {
    const form = await Astro.request.formData();
    const value = (key: string) => String(form.get(key) ?? '');
    const action = value('action');
    const agentGrantId = value('grant');
    const header = { 'Idempotency-Key': value('key') || crypto.randomUUID() };
    const path = { teamId, agentGrantId };
    if (action === 'issue') {
      const response = await client.POST(grantUrl, {
        params: { path, header },
        body: {
          label: value('label') || 'Staging review',
          audience: value('audience') === 'rest' ? 'rest' : 'mcp',
          expiresAt,
        },
      });
      if (response.data && 'credential' in response.data) issued = response.data;
      else error = 'This key could not be issued.';
      state.admin.visited.add(view);
    } else if (action === 'remove') {
      const result = await client.DELETE('/teams/{teamId}/agent-grants/{agentGrantId}/keys/{agentApiKeyId}', {
        params: { path: { ...path, agentApiKeyId: value('id') } },
      });
      if (result.response.ok) return Astro.redirect(back + '?agent=access', 303);
      error = 'This key could not be revoked.';
    } else {
      const response = await client.POST('/teams/{teamId}/agent-grant-plans', {
        params: { path: { teamId }, header },
        body:
          action === 'revoke'
            ? { action, grantId: agentGrantId, authentication: 'api_key' }
            : {
                action: 'authorize',
                clientName: value('name'),
                authentication: 'api_key',
                appId: teamId + '-studio-web',
                environment: 'staging',
                capabilities: ['listDeployments', 'getOperation'],
                expiresAt,
              },
      });
      if (response.data) return Astro.redirect('/dashboard/changes/' + response.data.id, 303);
      error = 'Review the requested grant scope.';
    }
  }
  const grants =
    (await client.GET('/teams/{teamId}/agent-grants', { params: { path: { teamId } } })).data?.items ?? [];
  const keys = (
    await Promise.all(
      grants.map(
        async (grant) =>
          (await client.GET(grantUrl, { params: { path: { teamId, agentGrantId: grant.id } } })).data
            ?.items ?? [],
      ),
    )
  ).flat();
  const settingsPage = {
    team: team,
    teams: orderedTeams(state.teams),
    agents: { back, grants, keys, view: view === 'key-issued' && !state.admin.visited.has(view) ? 'issue' : view, issued, error },
  };
  return settingsPage;
}
