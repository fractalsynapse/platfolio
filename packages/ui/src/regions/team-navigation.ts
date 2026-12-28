import type { LineIconName } from '../components/LineIcon.tsx';

interface TeamMenu {
  base: string;
  pathname: string;
  project: string;
  owner: boolean;
  backups: boolean;
  hosting: boolean;
  marketplace: boolean;
  hub: boolean;
  supportId?: string | undefined;
}

export function teamNavigation({ base, pathname, project, owner, backups, hosting, marketplace, hub, supportId }: TeamMenu) {
  function destination(name: string, suffix: string, icon: LineIconName, group = 'Workspace') {
    const href = base + suffix;
    const match = pathname === href || (suffix ? pathname.startsWith(href + '/') : pathname.startsWith(base + '/spokes/'));
    return { name, href, group, icon, match };
  }
  return [
    destination('Overview', '', 'workspace'),
    ...(hosting ? [destination('Apps', '/apps', 'apps'), destination('Deployments', '/deployments', 'activity')] : []),
    ...(marketplace ? [destination('Marketplace', '/marketplace', 'marketplace')] : []),
    destination('Publishing', '/publishing', 'publish'),
    ...(hub ? [destination('Proposals', '/projects/' + encodeURIComponent(project) + '/proposals', 'activity', 'Team'),
      ...(owner ? [destination('Orders', '/orders', 'marketplace', 'Team'),
        destination('Development subscriptions', '/development', 'activity', 'Team')] : []),
      ...(owner && pathname.endsWith('/priorities') ? [destination('Proposal priorities', '/projects/' + encodeURIComponent(project) + '/priorities', 'activity', 'Team')] : []),
    ] : []),
    destination('Members', '/members', 'person', 'Team'),
    destination('Activity', '/activity', 'activity', 'Team'),
    ...(supportId ? [destination('Support', '/support/' + encodeURIComponent(supportId), 'activity', 'Team')] : []),
    ...(backups ? [destination('Backups', '/backups', 'backup', 'Team')] : []),
    ...(owner ? [destination('Connections', '/connections', 'identity', 'Team'),
      destination('Settings', '/settings', 'settings', 'Team')] : []),
  ];
}
