import type {Screen} from './index.ts';

// Each transition requires a real submit. Provider observations must arrive separately.
export const choices={
  choose:['Review managed DNS','review','local','review'],
  verified:['Use manual DNS','return','local','return'],
  switch:['Review managed DNS','review','local','secondary-review'],
  'secondary-review':['Confirm changes','delegation','local','secondary-delegation'],
  'secondary-delegation':['Verify delegation','verified','secondary-delegated','changed'],
  'wrong-zone':['Authorize studio.example','review','zone-reselected','authorize'],
  missing:['Authorize studio.example','review','local','choose'],
  needed:['Authorize studio.example','review','consent-requested','authorize'],
  failed:['Authorize studio.example','review','zone-recovered','provider-review'],
  authorize:['Authorize studio.example','review','zone-authorized','provider-review'],
  review:['Confirm changes','delegation','local','delegation'],
  'provider-review':['Confirm changes','delegation','local','delegation'],
  delegation:['Verify delegation','verified','delegation-verified','managed'],
  managed:['Change provider','switch','local','switch'],
  changed:['Change provider','switch','local','switch'],
  return:['Confirm changes','manual','local','manual'],
} as const;
export type Choice=keyof typeof choices;

type Action=NonNullable<Screen['actions']>[number];
export const dnsMoves=new Map<string,{previous:Action;destination:string}>([
  ['dashboard-teams-workspace-apps-starter-web-environments-staging-domains-provider-switch-39e0b792/Review managed DNS',{
    previous:{label:'Review managed DNS',kind:'submit',destination:'dashboard-teams-workspace-apps-starter-web-environments-staging-domains-integration-managed-dns-review-e4284092'},
    destination:'secondary-dns-review',
  }],
  ['dashboard-teams-workspace-apps-starter-web-environments-staging-domains-integration-managed-dns-review-e4284092/Confirm changes',{
    previous:{label:'Confirm changes',kind:'submit',destination:'dashboard-teams-product-engineering-apps-studio-workbench-environments-staging-domains-https-issuing-3b43e1ce'},
    destination:'dashboard-teams-workspace-apps-starter-web-environments-staging-domains-provider-delegation-pending-93358507',
  }],
]);
