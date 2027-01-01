import type {Screen} from './index.ts';

type Action=NonNullable<Screen['actions']>[number];
export const launchMoves=new Map<string,{previous:Action;destination:string}>();
// Returning from the temporary credential document does not sign the owner in.
for (const source of [
  'dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-blocked-9e830b47',
  'dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-disclosure-3f92f6eb',
  'dashboard-teams-fractalsynapse-spokes-studio-sandbox-first-sign-in-d21f5256',
]) launchMoves.set(source+'/Return to workspace',{
  previous:{label:'Return to workspace',kind:'open',destination:'dashboard-teams-fractalsynapse-spokes-studio-sandbox-access-ready-addc4fe6',
    control:{role:'link',name:'Back to workspace record'}},
  destination:'dashboard-teams-fractalsynapse-spokes-studio-sandbox-debb94b6',
});

launchMoves.set('dashboard-teams-fractalsynapse-spokes-studio-sandbox-updated-8ddda053/Review update',{
  previous:{label:'Review update',kind:'open',destination:'dashboard-teams-fractalsynapse-spokes-studio-lab-server-runner-update-b191caa8'},
  destination:'studio-sandbox-previous-review',
});
