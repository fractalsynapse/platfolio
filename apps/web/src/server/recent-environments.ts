import type { RecentEnvironment } from '@platfolio/web-session/protocol';
import type { components } from '@platfolio/api-contract/product-types';
import { appRoutes, environmentName, environmentRemovalEvidence } from '../features/deployment/app-overview.ts';
import type { productClient } from './product.ts';

export async function readRecentEnvironments(client: ReturnType<typeof productClient>,
  teams: components['schemas']['Team'][], destinations: RecentEnvironment[]) {
  const entries = await Promise.all(destinations.map(async ({ teamId, appId, environment }) => {
    const team = teams.find(({ id }) => id === teamId);
    if (!team) return;
    const [app, current] = await Promise.all([
      client.GET('/teams/{teamId}/apps/{appId}', { params: { path: { teamId, appId } } }),
      client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}', { params: { path: { teamId, appId, environment } } }),
    ]).catch(() => []);
    if (!app?.data || app.data.state === 'archived' || !current?.data || environmentRemovalEvidence(current.data)) return;
    return { name: app.data.displayName, team: team.displayName, environment: environmentName(current.data.name),
      href: appRoutes(team.slug, app.data.slug).environment(current.data.name) };
  }));
  return entries.filter((entry) => entry !== undefined);
}
