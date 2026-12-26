import type { components } from '@platfolio/api-contract/product-types';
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
