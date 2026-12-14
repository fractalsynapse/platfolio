import { paginateById, scopedCursor } from '@platfolio/api-contract';
import type { components, operations } from '@platfolio/api-contract/product-types';
import type { Store, TeamDirectoryEntry } from '@platfolio/contracts';
import { articles } from './help.ts';
import { integrationCatalog } from './integrations.ts';

type Hit = components['schemas']['SearchHit'];
type Page = components['schemas']['SearchHitPage'];
type Query = operations['search']['parameters']['query'];
type ListingPage = components['schemas']['ListingPage'];
type SearchStore = Pick<Store, 'readTeamDirectory' | 'listAppDrafts' | 'listAppEnvironments' | 'listAppWork'>;
type Options = {
  installationId: string;
  siteOrigin: string;
  includeApps: boolean;
  requireMarketplaceTeam: boolean;
  marketplaceTeamId?: string | undefined;
  marketplaceOrigin: () => Promise<string>;
  listPlatforms: (query: NonNullable<operations['listPlatforms']['parameters']['query']>) => Promise<ListingPage>;
};

const teamPath = ({ team }: TeamDirectoryEntry) => '/dashboard/teams/' + encodeURIComponent(team.name);
const includes = (query: string, ...values: (string | undefined)[]) => values.some((value) => value?.toLowerCase().includes(query));
const kindOrder: Hit['kind'][] = ['app', 'team', 'deployment', 'platform', 'shared_service', 'docs', 'integration'];

export function installationSearch(store: SearchStore, options: Options) {
  const link = (rel: Hit['kind'], path: string) => ({ rel, href: new URL(path, options.siteOrigin).href });

  async function teamHits(teams: TeamDirectoryEntry[], personId: string, q: string, scope: Hit['scope']) {
    const hits: Hit[] = [];
    for (const team of teams) {
      const { id: teamId, name } = team.team;
      const { displayName } = team.profile;
      const path = teamPath(team);
      if (includes(q, name, displayName)) hits.push({ kind: 'team', id: teamId, title: displayName,
        scope, teamId, link: link('team', path) });
      if (!options.includeApps) continue;
      for (const app of await store.listAppDrafts(teamId)) {
        const appPath = path + '/apps/' + encodeURIComponent(app.slug);
        const appMatches = includes(q, app.displayName, app.slug, app.id);
        if (appMatches) hits.push({ kind: 'app', id: app.id, title: app.displayName,
          scope, teamId, link: link('app', appPath) });
        for (const { name: environment } of await store.listAppEnvironments(teamId, app.id)) {
          const scopeName = environment.charAt(0).toUpperCase() + environment.slice(1);
          if (!appMatches && !includes(q, environment, app.displayName + ' · ' + scopeName)) continue;
          const [work] = await store.listAppWork({ personId, teamId, appId: app.id, environment, limit: 1 });
          if (work) hits.push({ kind: 'deployment', id: work.id, title: app.displayName + ' · ' + scopeName,
            scope, teamId, environment, link: link('deployment',
              appPath + '/environments/' + encodeURIComponent(environment) + '/deployments/' + encodeURIComponent(work.id)) });
        }
      }
    }
    return hits;
  }

  async function marketplace(q: string, limit: number, cursor: string | undefined, context: unknown): Promise<Page> {
    const pageCursor = scopedCursor(context);
    const catalogCursor = cursor ? pageCursor.decode(cursor) : undefined;
    const [origin, page] = await Promise.all([options.marketplaceOrigin(),
      options.listPlatforms({ q: q.slice(0, 140), limit, ...(catalogCursor ? { cursor: catalogCursor } : {}) })]);
    return {
      items: page.items.flatMap((item): Hit[] => {
        if (item.status !== 'published' || !includes(q, item.title, item.summary, item.publisher.displayName)) return [];
        const kind = item.kind === 'shared_service' ? 'shared_service' : 'platform';
        const href = new URL('/marketplace/' + encodeURIComponent(item.id), origin).href;
        return [{ kind, id: item.id, title: item.title, scope: 'marketplace', link: { rel: kind, href } }];
      }),
      ...(page.nextCursor ? { nextCursor: pageCursor.encode(page.nextCursor) } : {}),
    };
  }

  return async (personId: string, query: Query): Promise<{ status: 200; body: Page } | { status: 400 | 404; reason?: string }> => {
    const { scope, teamId, limit = 30, cursor } = query;
    const q = query.q.trim().toLowerCase();
    if (!q || (scope === 'team') !== Boolean(teamId)) return { status: 400, reason: 'Enter a search term and select the search scope' };
    const context = ['search', options.installationId, personId, scope, teamId, q];
    const teams = scope !== 'marketplace' || options.requireMarketplaceTeam ? await store.readTeamDirectory(personId) : [];
    if (scope === 'marketplace') {
      if (options.requireMarketplaceTeam && !teams.some(({ team }) => team.id === options.marketplaceTeamId)) return { status: 404 };
      return { status: 200, body: await marketplace(q, limit, cursor, context) };
    }
    const selected = teamId ? teams.filter(({ team }) => team.id === teamId) : teams;
    if (teamId && !selected.length) return { status: 404 };
    const hits = await teamHits(selected, personId, q, scope);
    if (scope === 'installation') {
      for (const [id, { title, summary }] of Object.entries(articles)) {
        if (includes(q, title, summary, id)) hits.push({ kind: 'docs', id, title, scope, link: link('docs', '/docs/' + id) });
      }
      for (const { id, name } of integrationCatalog.list({ q, limit: 100 }).items) {
        hits.push({ kind: 'integration', id, title: name, scope, link: link('integration', '/integrations/' + id) });
      }
    }
    hits.sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) ||
      a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
    const page = paginateById(hits.map((hit) => ({ id: hit.kind + ':' + hit.id, hit })), limit, cursor, context);
    return { status: 200, body: { ...page, items: page.items.map(({ hit }) => hit) } };
  };
}
