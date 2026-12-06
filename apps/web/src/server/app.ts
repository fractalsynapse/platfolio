import type { APIContext } from 'astro';
import { installationRole } from './installation.ts';
import { readTeamPage } from './team.ts';

export async function readAppPage(context: Pick<APIContext, 'locals' | 'request' | 'params'>) {
  const { appSlug } = context.params;
  if (installationRole() !== 'spoke' || !appSlug) return { state: 'hidden' as const };
  const scope = await readTeamPage(context);
  if (scope.state !== 'ready') return scope;
  const result = await scope.client.GET('/teams/{teamId}/app-addresses/{appSlug}', {
    params: { path: { teamId: scope.team.id, appSlug } },
  }).catch(() => null);
  if (result?.response.status === 404) return { state: 'hidden' as const };
  if (!result?.data) return { state: 'unavailable' as const };
  return { ...scope, app: result.data };
}
