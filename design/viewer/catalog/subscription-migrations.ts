import type {Screen} from './index.ts';

type Action=NonNullable<Screen['actions']>[number];
// Preserve the four cross-team and wrong-command actions from c97fe7425.
export const subscriptionMoves=new Map<string,{previous:Action;destination:string}>();
export const subscriptionScreens=new Set(['fractal-credits-25','harbor-resume-renewal']);
subscriptionMoves.set('dashboard-teams-fractalsynapse-development-new-8a0c3b47/Review purchase',{
  previous:{label:'Review purchase',kind:'submit',destination:'dashboard-teams-harbor-studio-development-team-credits-draft-purchase-9d7899cb'},
  destination:'dashboard-teams-fractalsynapse-development-choose-plan-3c1d3dbb',
});
subscriptionMoves.set('dashboard-teams-fractalsynapse-development-choose-plan-3c1d3dbb/Review purchase',{
  previous:{label:'Review purchase',kind:'submit',destination:'dashboard-teams-harbor-studio-development-team-credits-draft-purchase-9d7899cb'},
  destination:'fractal-credits-25',
});
subscriptionMoves.set('dashboard-teams-fractalsynapse-development-ending-df161937/Review renewal',{
  previous:{label:'Review renewal',kind:'submit',destination:'dashboard-changes-change-development-capacity-4e79f756'},
  destination:'dashboard-changes-resume-development-renewal-1e39be99',
});
subscriptionMoves.set('dashboard-teams-harbor-studio-development-team-credits-draft-ending-8a1ca25c/Review renewal',{
  previous:{label:'Review renewal',kind:'submit',destination:'dashboard-changes-change-development-capacity-4e79f756'},
  destination:'harbor-resume-renewal',
});
