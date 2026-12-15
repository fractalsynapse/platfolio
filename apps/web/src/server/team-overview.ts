import type { components } from '@platfolio/api-contract/product-types';
import { environmentRemovalEvidence } from '../features/deployment/app-overview.ts';
import { readCriticalNotifications } from './notification-inbox.ts';
import type { productClient } from './product.ts';

type Client = ReturnType<typeof productClient>;
type App = components['schemas']['App'];
type Environment = components['schemas']['Environment'];
type Deployment = components['schemas']['Deployment'];
type Notification = components['schemas']['Notification'];

export interface SpokeTeamOverview {
  apps: { app: App; environment?: Environment }[] | undefined;
  alerts: Notification[] | undefined;
  latest: { app: App; deployment: Deployment } | undefined;
  historyAvailable: boolean;
}

export async function readSpokeTeamOverview(client: Client, teamId: string): Promise<SpokeTeamOverview> {
  const path = { teamId };
  const [apps, alerts, history] = await Promise.all([
    client.GET('/teams/{teamId}/apps', { params: { path, query: { limit: 5 } } }).catch(() => undefined),
    readCriticalNotifications(client),
    client.GET('/teams/{teamId}/deployments', { params: { path, query: { state: 'succeeded', limit: 10 } } }).catch(() => undefined),
  ]);
  const appsWithHealth = apps?.data && Promise.all(apps.data.items.map(async (app) => {
    const name = app.environments.includes('production') ? 'production' : app.environments[0];
    if (!name || app.state === 'archived') return { app };
    const response = await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}',
      { params: { path: { teamId, appId: app.id, environment: name } } }).catch(() => undefined);
    const environment = response?.data;
    return { app, ...(environment && !environmentRemovalEvidence(environment) ? { environment } : {}) };
  }));
  const latest = history?.data?.items.find(({ scope, applied, summary }) =>
    scope.appId && scope.environment && applied && summary?.change !== 'build_source' &&
    summary?.change !== 'stop_keep_data' && summary?.change !== 'remove');
  let latestApp = apps?.data?.items.find(({ id }) => id === latest?.scope.appId);
  if (!latestApp && latest?.scope.appId) {
    latestApp = (await client.GET('/teams/{teamId}/apps/{appId}', {
      params: { path: { teamId, appId: latest.scope.appId } },
    }).catch(() => undefined))?.data;
  }
  return {
    apps: await appsWithHealth,
    alerts: alerts?.filter(({ event }) => event.target.teamId === teamId),
    latest: latest && latestApp ? { app: latestApp, deployment: latest } : undefined,
    historyAvailable: Boolean(history?.data),
  };
}
