import type { ParamsOf, RequestBodyOf } from '@platfolio/api-contract/generated/types';

export type TemplateReleaseSelection = NonNullable<RequestBodyOf<'startStarterLaunch'>['release']>;

export type PrivateLaunchTemplate = NonNullable<ParamsOf<'getStarterLaunch'>['template']>;
export const privateLaunchTemplates = ['shared-identity', 'starter-worker'] as const satisfies readonly PrivateLaunchTemplate[];

export function isPrivateLaunchTemplate(template: unknown): template is PrivateLaunchTemplate {
  return privateLaunchTemplates.some((name) => name === template);
}

const slug = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?';
export const environmentTabs = {
  overview: 'Overview', deployments: 'Deployments', configuration: 'Configuration', domains: 'Domains',
} as const;
export type EnvironmentTab = keyof typeof environmentTabs;

export const supportConnectPath = '/dashboard/support/connect';

export const workspacePaths = {
  home: '/dashboard',
  createTeam: '/dashboard/create-team',
  account: '/dashboard/account',
  accountEmails: '/dashboard/account/emails',
  accountPassword: '/dashboard/account/password',
  accountHub: '/dashboard/account/hub',
  accountNotifications: '/dashboard/account/notifications',
  mailAdministration: '/dashboard/account/administration',
  invitations: '/dashboard/invitations',
  notifications: '/dashboard/notifications',
  launch: '/dashboard/launch',
  marketplace: '/dashboard/marketplace',
  development: '/dashboard/development',
  developmentForTeam: (teamId: string) => `/dashboard/development/${teamId}`,
  contributors: '/contributors',
  marketplacePlatform: (platformId: string) => `/dashboard/marketplace/${platformId}`,
  marketplaceOrder: (teamId: string, orderId: string) => `/dashboard/orders/${teamId}/${orderId}`,
  team: (team: string) => `/dashboard/teams/${team}`,
  teamActivity: (team: string) => `/dashboard/teams/${team}/activity`,
  teamMembers: (team: string) => `/dashboard/teams/${team}/members`,
  teamConnections: (team: string) => `/dashboard/teams/${team}/connections`,
  teamInvitations: (team: string) => `/dashboard/teams/${team}/members/invitations`,
  templates: (team: string) => `/dashboard/teams/${team}/create-instance`,
  launchForTeam: (team: string, template?: string, release?: TemplateReleaseSelection) =>
    `/dashboard/teams/${team}/create-instance/launch${isPrivateLaunchTemplate(template) ? '/' + template : ''}` +
    (release ? `/${release.version}/${release.revision}` : ''),
  instanceStatus: (team: string, instance: string) => `/dashboard/teams/${team}/instances/${instance}/status`,
  instanceSetup: (team: string, instance: string) => `/dashboard/teams/${team}/instances/${instance}/setup`,
  instance: (team: string, instance: string) => `/dashboard/teams/${team}/instances/${instance}`,
  environment: (team: string, instance: string, environment: string, tab: EnvironmentTab = 'overview') =>
    `/dashboard/teams/${team}/instances/${instance}/environments/${environment}${tab === 'overview' ? '' : `/${tab}`}`,
} as const;

export const accountTabs = {
  profile: { label: 'Profile', href: workspacePaths.account },
  emails: { label: 'Emails', href: workspacePaths.accountEmails },
  password: { label: 'Password', href: workspacePaths.accountPassword },
  hub: { label: 'Hub account', href: workspacePaths.accountHub },
  notifications: { label: 'Notifications', href: workspacePaths.accountNotifications },
  administration: { label: 'Administration', href: workspacePaths.mailAdministration },
} as const;

export const teamSections = {
  apps: { label: 'Team workspace', href: workspacePaths.team, owner: false, menu: true },
  templates: { label: 'Choose template', href: workspacePaths.templates, owner: true, menu: false },
  activity: { label: 'Activity', href: workspacePaths.teamActivity, owner: false, menu: true },
  members: { label: 'Members', href: workspacePaths.teamMembers, owner: true, menu: true },
  connections: { label: 'Connections', href: workspacePaths.teamConnections, owner: true, menu: true },
} as const;

export function teamSectionLinks(team: { name: string; role: string }, current?: keyof typeof teamSections, menu = false, hub = false) {
  return Object.entries(teamSections).flatMap(([id, entry]) =>
    (entry.owner && team.role !== 'owner') || (menu && !entry.menu) || (hub && id === 'templates')
      ? [] : [{ href: entry.href(team.name), label: entry.label, current: current === id }]);
}

export type WorkspaceRoute =
  | { kind: 'home' | 'create-team' | 'invitations' | 'notifications' | 'launch' | 'unavailable' }
  | { kind: 'marketplace'; platformId?: string }
  | { kind: 'development'; teamId?: string }
  | { kind: 'account'; tab: keyof typeof accountTabs }
  | { kind: 'order'; teamId: string; orderId: string }
  | { kind: 'team'; team: string }
  | { kind: 'team-activity'; team: string }
  | { kind: 'team-members'; team: string }
  | { kind: 'team-invitations'; team: string }
  | { kind: 'team-connections'; team: string; railway?: RailwayReturn }
  | { kind: 'templates'; team: string }
  | { kind: 'team-launch'; team: string; template?: PrivateLaunchTemplate; release?: TemplateReleaseSelection }
  | { kind: 'instance'; team: string; instance: string }
  | { kind: 'instance-setup'; team: string; instance: string }
  | { kind: 'instance-status'; team: string; instance: string }
  | { kind: 'environment'; team: string; instance: string; environment: string; tab: EnvironmentTab };

type HubResume = NonNullable<RequestBodyOf<'authorizeHubInstallation'>>['resume'];
type RailwayReturn = { id: string } & (
  | { action: 'launch' | 'wipe' }
  | { action: 'update'; environment: 'staging' | 'production'; revision: string }
);

export function hubRailwayReturnPath(team: string, id: string, resume: NonNullable<HubResume>, revision: string) {
  const action = resume.action === 'update' ? `update/${resume.environment}/${revision}` : resume.action;
  return `${workspacePaths.teamConnections(team)}/railway/${id}/${action}`;
}

export function isPrivateWorkspaceRoute(route: WorkspaceRoute): boolean {
  return 'instance' in route || route.kind === 'team-launch' || route.kind === 'templates' || route.kind === 'notifications' ||
    (route.kind === 'account' && route.tab === 'hub');
}

const staticRoutes = {
  home: workspacePaths.home, 'create-team': workspacePaths.createTeam, invitations: workspacePaths.invitations,
  notifications: workspacePaths.notifications, launch: workspacePaths.launch,
} as const;

const oneSegment = `(${slug})`;
const pathPattern = (path: string) => new RegExp(`^${path}$`);
const teamRoutes = {
  team: workspacePaths.team, 'team-activity': workspacePaths.teamActivity, 'team-members': workspacePaths.teamMembers,
  'team-connections': workspacePaths.teamConnections, 'team-invitations': workspacePaths.teamInvitations,
  templates: workspacePaths.templates, 'team-launch': (team: string) => workspacePaths.launchForTeam(team),
} as const;
const instanceRoutes = { instance: workspacePaths.instance, 'instance-status': workspacePaths.instanceStatus, 'instance-setup': workspacePaths.instanceSetup } as const;

function routePatterns<K extends string>(routes: Record<K, (...segments: string[]) => string>, params: string[]): [K, RegExp][] {
  return (Object.keys(routes) as K[]).map((kind) => [kind, pathPattern(routes[kind](...params))]);
}

const privateLaunch = pathPattern(workspacePaths.launchForTeam(oneSegment) + '/(' + privateLaunchTemplates.join('|') + ')');
const pinnedLaunch = pathPattern(workspacePaths.launchForTeam(oneSegment) +
  '(?:/(' + privateLaunchTemplates.join('|') + '))?/([0-9]+\\.[0-9]+\\.[0-9]+)/([a-f0-9]{40})');
const teamPatterns = routePatterns(teamRoutes, [oneSegment]);
const hubRailwayReturn = pathPattern(workspacePaths.teamConnections(oneSegment) +
  '/railway/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})/(launch|wipe|update/(staging|production)/([a-f0-9]{40}))');
const instancePatterns = routePatterns(instanceRoutes, [oneSegment, oneSegment]);
const environmentSuffixes = Object.keys(environmentTabs).filter((tab) => tab !== 'overview').join('|');
const environmentPattern = pathPattern(`${workspacePaths.environment(oneSegment, oneSegment, oneSegment)}(?:/(${environmentSuffixes}))?`);
const teamDevelopment = pathPattern(workspacePaths.developmentForTeam('([a-z0-9-]{1,128})'));
const marketplaceOrder = pathPattern(workspacePaths.marketplaceOrder('([a-z0-9-]{1,128})', '([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})'));
const marketplacePlatform = pathPattern(workspacePaths.marketplacePlatform('([a-z0-9][a-z0-9.-]{0,127})'));

export function matchWorkspaceRoute(path: string): WorkspaceRoute {
  const pathname = path.replace(/\/$/, '');
  if (pathname === workspacePaths.development) return { kind: 'development' };
  const developmentTeamId = teamDevelopment.exec(pathname)?.[1];
  if (developmentTeamId) return { kind: 'development', teamId: developmentTeamId };
  if (pathname === workspacePaths.marketplace) return { kind: 'marketplace' };
  const platformId = marketplacePlatform.exec(pathname)?.[1];
  if (platformId) return { kind: 'marketplace', platformId };
  const [, buyerTeamId, orderId] = marketplaceOrder.exec(pathname) ?? [];
  if (buyerTeamId && orderId) return { kind: 'order', teamId: buyerTeamId, orderId };
  for (const kind of Object.keys(staticRoutes) as (keyof typeof staticRoutes)[]) {
    if (pathname === staticRoutes[kind]) return { kind };
  }
  for (const tab of Object.keys(accountTabs) as (keyof typeof accountTabs)[]) {
    if (pathname === accountTabs[tab].href) return { kind: 'account', tab };
  }
  const [, returnTeam, returnId, returnAction, returnEnvironment, returnRevision] = hubRailwayReturn.exec(pathname) ?? [];
  if (returnTeam && returnId) {
    if (returnAction === 'launch' || returnAction === 'wipe') {
      return { kind: 'team-connections', team: returnTeam, railway: { id: returnId, action: returnAction } };
    }
    if ((returnEnvironment === 'staging' || returnEnvironment === 'production') && returnRevision) {
      return { kind: 'team-connections', team: returnTeam,
        railway: { id: returnId, action: 'update', environment: returnEnvironment, revision: returnRevision } };
    }
  }
  const [, pinnedTeam, pinnedTemplate, version, revision] = pinnedLaunch.exec(pathname) ?? [];
  if (pinnedTeam && version && revision) return { kind: 'team-launch', team: pinnedTeam,
    ...(isPrivateLaunchTemplate(pinnedTemplate) ? { template: pinnedTemplate } : {}), release: { version, revision } };
  const [, launchTeam, template] = privateLaunch.exec(pathname) ?? [];
  if (launchTeam && isPrivateLaunchTemplate(template)) return { kind: 'team-launch', team: launchTeam, template };
  for (const [kind, pattern] of teamPatterns) {
    const team = pattern.exec(pathname)?.[1];
    if (team) return { kind, team };
  }
  for (const [kind, pattern] of instancePatterns) {
    const [, team, instance] = pattern.exec(pathname) ?? [];
    if (team && instance) return { kind, team, instance };
  }
  const [, team, instance, environment, subpage] = environmentPattern.exec(pathname) ?? [];
  if (team && instance && environment) {
    return { kind: 'environment', team, instance, environment, tab: (subpage ?? 'overview') as EnvironmentTab };
  }
  return { kind: 'unavailable' };
}

export function railwayReturnResult(search: string): 'connected' | 'retry' | undefined {
  if (search === '?railway=connected') return 'connected';
  if (search === '?railway=retry') return 'retry';
}

/** OAuth return destinations are local workspace paths, with an optional Railway outcome on setup pages. */
export function workspaceReturnPath(path: string | undefined): string | undefined {
  if (!path || path.length > 480) return undefined;
  if (path === supportConnectPath) return path;
  const query = path.indexOf('?');
  const pathname = query === -1 ? path : path.slice(0, query);
  if (/[^a-z0-9./-]/.test(pathname)) return undefined;
  const route = matchWorkspaceRoute(pathname);
  if (query === -1) return route.kind === 'unavailable' ? undefined : pathname;
  if (route.kind === 'launch' || route.kind === 'team-launch' || route.kind === 'instance-setup' ||
      (route.kind === 'team-connections' && !route.railway)) {
    return railwayReturnResult(path.slice(query)) ? path : undefined;
  }
}
