// The workspace route is installation-local (sitemap: workspace, role both).
// Pin the four incorrect hub expectations from bc45d5423 so an unrelated
// change of source, control, label or prior destination still fails the audit.
import type { Screen } from './index.ts';

type Action=NonNullable<Screen['actions']>[number];
export const workspaceMoves=new Map<string,{previous:Action;destination:string}>();
for (const [id,label,name] of [
  ['dashboard-invitations-continue-to-app-55930638','Your workspaces','Your workspaces'],
  ['dashboard-notifications-9cb0fcfc','Your workspaces','Platfolio home'],
  ['dashboard-setup-ready-57e1db6d','Open workspace','Platfolio home'],
  ['dashboard-teams-fractalsynapse-apps-workbench-environments-production-invitation-accepted-9c66c04b','Workspace overview','Platfolio home'],
] as const) {
  workspaceMoves.set(id+'/'+label,{
    previous:{label,kind:'open',destination:'dashboard-ee4d911e',expectedState:'hubDashboard',control:{role:'link',name}},
    destination:'dashboard-private-workspace-d07e59d2',
  });
}
