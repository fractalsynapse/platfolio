import { configuredInstallationRole } from '@platfolio/contracts/installation-runtime';
import { gatewayProfile } from '@platfolio/kernel/gateway-profile-node';
import type { GatewayPlugin } from '@platfolio/kernel/gateway-profile';
import { marketplaceDeploymentHref, type marketplaceSelection } from './marketplace-deployment.ts';

type MarketplaceSelection = NonNullable<ReturnType<typeof marketplaceSelection>>;

const team = '/dashboard/teams/[^/]+';
const teamPublishing = new RegExp('^' + team + '/publishing(?:/[^/]+)?/?$');
const routes: readonly [GatewayPlugin, RegExp][] = [
  ['notifications', /^\/dashboard\/(?:account\/)?notifications(?:\/|$)/],
  ['marketplace-hub', /^\/(marketplace|run-private)(\/|$)/],
  ['workspace-launch', new RegExp('^' + team + '/spokes(?:/|$)')],
  ['marketplace-hub', new RegExp('^' + team + '/marketplace-pairings(?:/|$)')],
  ['marketplace-spoke', new RegExp('^' + team + '/(?:publishing|marketplace)(?:/|$)')],
  ['app-hosting', new RegExp('^' + team + '/(?:apps|deployments)(?:/|$)')],
  ['local-connections', new RegExp('^' + team + '/connections/registry(?:/|$)')],
  ['workspace-setup', /^\/dashboard\/setup(?:\/|$)/],
  ['workspace-recovery', new RegExp('^(?:/dashboard/administration/recovery|' + team + '/backups)(?:/|$)')],
];

const browse = { label: 'Marketplace', href: '/marketplace' };
const launch = { label: 'Run private Platfolio', href: '/run-private' };

const installationPresentation = {
  hub: { home: 'public', name: 'Platfolio Hub', badge: 'Hub', accountScope: 'Hub account', teamScope: 'Hub team' },
  spoke: { home: 'sign-in', name: 'Private Platfolio', badge: undefined,
    accountScope: 'Private workspace account', teamScope: 'Private workspace team' },
} as const;

export function composeWebGateway(env: NodeJS.ProcessEnv = process.env) {
  const runtime = configuredInstallationRole(env);
  if (!runtime) throw new Error('Set PLATFOLIO_DEPLOY_PROFILE for the Platfolio Site');
  const { role, has } = gatewayProfile(runtime);
  const publicMarketplace = has('marketplace-hub');
  const launchWorkspaces = has('workspace-launch');
  const hostApps = has('app-hosting');
  const requireSetup = has('workspace-setup');
  const runtimeIntegrations = env.PLATFOLIO_INTEGRATION_MARKETPLACE === 'on';
  const integrationEntry = new RegExp('^' + team + '/marketplace$');
  return {
    role,
    runtimeIntegrations,
    stagingIntegrationCandidates: role === 'hub' && runtimeIntegrations && Boolean(env.PLATFOLIO_STAGING_INTEGRATION_POLICY),
    stagingCatalogCandidates: role === 'hub' && runtimeIntegrations && Boolean(env.PLATFOLIO_STAGING_CATALOG_POLICY),
    has,
    allows(path: string) {
      if (teamPublishing.test(path)) return publicMarketplace || has('marketplace-spoke');
      if (runtimeIntegrations && role === 'hub' && integrationEntry.test(path)) return true;
      return routes.every(([plugin, pattern]) => !pattern.test(path) || has(plugin));
    },
    ...installationPresentation[role],
    publicNavigation: publicMarketplace ? [
      browse, { label: 'Proposals', href: '/proposals' }, { label: 'How it works', href: '/#how-it-works' },
      { label: 'Hosting & privacy', href: '/#hosting' }, { label: 'For publishers', href: '/#publishing' },
    ] : [],
    workspaceNavigation: publicMarketplace ? [browse] : [],
    launchLink: launchWorkspaces ? launch : undefined,
    integrationAction: launchWorkspaces ? launch : { label: 'Open your workspace', href: '/dashboard' },
    teamCreation: launchWorkspaces ? 'Create a team to manage access and private workspaces.'
      : 'Create a team to manage access to your apps and shared services.',
    notificationScope: launchWorkspaces ? 'Platfolio Hub' : 'Private workspace',
    notificationDescription: launchWorkspaces ? 'Alerts about workspace launches and updates from platforms you follow.'
      : 'Alerts from your workspace and updates from platforms you follow.',
    connectionDescription: launchWorkspaces
      ? 'Review the provider grants this team uses to launch and manage private Platfolio.'
      : 'Manage integrations used by this team’s apps and deployments.',
    railwayDescription: launchWorkspaces ? 'Launch and update private workspaces' : 'Hosting for this workspace’s apps',
    connectionsFooter: launchWorkspaces ? 'Provider access is scoped to the resources shown on each connection.'
      : 'Reuse a verified connection during deployment. Provider credentials stay on this private installation.',
    railwayReview: launchWorkspaces ? 'Check which private workspaces use this Railway connection.'
      : 'Review which apps use this Railway connection and which actions require fresh access.',
    railwayDisconnected: launchWorkspaces ? 'The hub removed this Railway connection. Running private workspaces keep their deployments.'
      : 'The spoke removed its active Railway grant. Running deployments keep their current services and storage.',
    teamOverview: launchWorkspaces ? {
      description: 'Manage the team and its private workspaces.', action: { label: 'Launch private workspace', path: '/spokes/new' },
    } : hostApps ? {
      description: 'See this team’s apps, environments, and current operational issues.', action: { label: 'Add app', path: '/apps/new' },
    } : { description: 'Manage your team and who has access.', action: undefined },
    dashboard: {
      explicitLaunch: launchWorkspaces,
      listWorkspaces: launchWorkspaces,
      showLocalInstallation: requireSetup,
      showRecentEnvironments: hostApps,
      showAppDeployment: hostApps,
      pairing: publicMarketplace,
      explore: publicMarketplace ? browse : undefined,
      teamAction: hostApps ? 'button' : 'inline',
      teamHint: hostApps ? 'Manage apps and connections with your team.' : undefined,
      description: launchWorkspaces ? 'Open a team or go straight to a private workspace.'
        : 'Open a team or return to an environment in this private workspace.',
      empty: launchWorkspaces ? 'Use a team to launch a private workspace and manage who has access.'
        : 'Use teams to organize people, apps, and shared services.',
      handoff: hostApps && has('marketplace-spoke') ? {
        title: 'Choose the team that will deploy this release', label: 'Review release',
        destination: (release: MarketplaceSelection) => '/marketplace?' + new URLSearchParams({ ...release }), returnToRelease: undefined,
      } : launchWorkspaces ? {
        title: 'Choose a team to launch private Platfolio', label: 'Launch private workspace',
        destination: (_release: MarketplaceSelection) => '/spokes/new', returnToRelease: marketplaceDeploymentHref,
      } : undefined,
    },
  };
}

let web: ReturnType<typeof composeWebGateway> | undefined;

export function webGateway() {
  return web ??= composeWebGateway();
}
