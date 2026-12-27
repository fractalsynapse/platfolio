import type { AstroGlobal } from 'astro';
import { sessionUnavailable } from './session.ts';
import { readTeamPage } from './team.ts';

export async function teamApps(Astro: AstroGlobal) {
  const scope = await readTeamPage(Astro);
  if (scope.state === 'hidden') return Astro.rewrite('/404');
  if (scope.state !== 'ready') return sessionUnavailable();
  const { team, teams, client } = scope;
  const cursor = Astro.url.searchParams.get('cursor') ?? undefined;
  const result = await client
    .GET('/teams/{teamId}/apps', {
      params: {
        path: { teamId: team.id },
        query: { limit: 30, ...(cursor ? { cursor } : {}) },
      },
    })
    .catch(() => null);
  if (!result?.data) return sessionUnavailable();
  const { items, nextCursor } = result.data;
  return { team, teams, items, nextCursor };
}
