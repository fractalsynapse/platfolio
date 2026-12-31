import type {Screen} from './index.ts';
type Action=NonNullable<Screen['actions']>[number];
export const teamScopeMoves=new Map<string,{previous:Action;destination:string}>([
  ['dashboard-teams-northstar-studio-projects-platfolio-priorities-team-credits-draft-334bf3aa/Guide custom domain setup',{
    previous:{label:'Guide custom domain setup',kind:'open',destination:'dashboard-teams-harbor-studio-projects-platfolio-priorities-team-credits-draft-proposal-90187d3b'},
    destination:'northstar-domain-proposal',
  }],
  ['dashboard-teams-fractalsynapse-marketplace-pairings-workspace-access-0f502aed/Approve marketplace access',{
    previous:{label:'Approve marketplace access',kind:'submit',destination:'dashboard-teams-fractalsynapse-workspace-retired-9a00d2cb'},
    destination:'studio-marketplace-approved',
  }],
  ['priority-credits-feedback-pf-1047-credit-review-team-credits-draft-no-team-3f02f1f0/Create team',{
    previous:{label:'Create team',kind:'open',destination:'dashboard-create-team-team-credits-draft-06a700bf'},
    destination:'dashboard-create-team-74a6dac9',
  }],
  ['proposals-team-credits-draft-delivered-1523d549/Compare restore points',{
    previous:{label:'Compare restore points',kind:'open',destination:'proposals-restore-diff-team-credits-draft-c5dbd1c3'},
    destination:'restore-comparison-delivered',
  }],
]);
