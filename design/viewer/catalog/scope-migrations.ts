import type {Screen} from './index.ts';

type Action=NonNullable<Screen['actions']>[number];
// A private team's backup policy links to its app environment, never hub administration.
export const scopeMoves=new Map<string,{previous:Action;destination:string}>([
  ['dashboard-teams-product-engineering-backups-26e659aa/View restore points',{
    previous:{label:'View restore points',kind:'open',destination:'dashboard-administration-recovery-9fed4866'},
    destination:'workbench-team-restore-points',
  }],
  ['dashboard-teams-fractalsynapse-spokes-new-integration-launch-verified-9223346d/Workspace record',{
    previous:{label:'Workspace record',kind:'open',destination:'dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-ready-addc4fe6',
      control:{role:'link',name:'View private workspace'}},
    destination:'studio-sandbox-installation',
  }],
  ['dashboard-teams-fractalsynapse-spokes-product-engineering-integration-launch-verified-37ef99c3/Workspace record',{
    previous:{label:'Workspace record',kind:'open',destination:'dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-ready-addc4fe6',
      control:{role:'link',name:'View private workspace'}},
    destination:'studio-sandbox-installation',
  }],
  ['dashboard-teams-fractalsynapse-spokes-studio-sandbox-integration-update-verified-8cf79d59/Workspace record',{
    previous:{label:'Workspace record',kind:'open',destination:'dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-ready-addc4fe6',
      control:{role:'link',name:'Back to workspace record'}},
    destination:'studio-sandbox-new-pin',
  }],
  ['dashboard-teams-fractalsynapse-spokes-studio-sandbox-resume-7e8efe75/Workspace record',{
    previous:{label:'Workspace record',kind:'open',destination:'dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-ready-addc4fe6',
      control:{role:'link',name:'Open launch record'}},
    destination:'studio-sandbox-verifying',
  }],
]);
