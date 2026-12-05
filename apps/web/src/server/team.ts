import type { APIContext } from 'astro';
import { productClient } from './product.ts';
import { safeDestination } from './session.ts';

export function resumeTeamTask(candidate: string | null, slug: string): string {
  const team = '/dashboard/teams/' + encodeURIComponent(slug);
  const destination = safeDestination(candidate, team);
  const path = destination.split('?')[0]!;
  if (path.startsWith('/dashboard/teams/') && path !== team && !path.startsWith(team + '/')) return team;
  return destination;
}

export async function readTeamPage({ locals, request, params }: Pick<APIContext, 'locals' | 'request' | 'params'>) {
  if (locals.identity.state !== 'authenticated') return { state: 'unavailable' as const };
  const client = productClient(request, locals.identity.access);
  const response = await client.GET('/team-addresses/{teamSlug}', { params: { path: { teamSlug: params.teamSlug! } } }).catch(() => null);
  if (response?.response.status === 404) return { state: 'hidden' as const };
  if (!response?.data) return { state: 'unavailable' as const };
  const teams = (await client.GET('/teams').catch(() => null))?.data?.items ?? [];
  return { state: 'ready' as const, team: response.data, client, teams };
}
