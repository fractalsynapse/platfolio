import type {Screen} from './index.ts';

type Action=NonNullable<Screen['actions']>[number];
// Preserve the original controls. Following these links cannot create records.
export const historyMoves=new Map<string,{previous:Action;destination:string}>();
historyMoves.set('dashboard-teams-fractalsynapse-publishing-integrations-store-empty-78babe69/Submit integration',{
  previous:{label:'Submit integration',kind:'open',destination:'dashboard-teams-fractalsynapse-publishing-integrations-store-submit-f57a68d4',
    control:{role:'link',name:'Submit integration'}},
  destination:'fractal-first-integration-submit',
});
