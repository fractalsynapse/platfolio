import { safeDestination } from './session.ts';

export function deploymentReturn(candidate: string | null, teamPath: string, ...environmentPaths: (string | undefined)[]) {
  const href = safeDestination(candidate, '');
  const path = href.split('?')[0];
  if (path === teamPath + '/activity') return { href, label: 'Return to activity', kind: 'activity' } as const;
  if (path === teamPath + '/deployments' || environmentPaths.some((environmentPath) => environmentPath && path === environmentPath + '/deployments')) {
    return { href, label: 'Return to deployments', kind: 'history' } as const;
  }
}

export { withDeploymentReturn } from '@platfolio/ui/regions/deployment-history.ts';
