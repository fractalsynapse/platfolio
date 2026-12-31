import type {Screen} from './index.ts';
type Action=NonNullable<Screen['actions']>[number];
// The provider can approve only once. The consumer opens the binding separately.
const previous:Action={label:'Approve',kind:'submit',destination:'dashboard-teams-product-engineering-apps-workbench-environments-staging-dependencies-northline-approved-2abece1a'};
export const accessMoves=new Map([
  ['dashboard-teams-northline-apps-northline-identity-environments-production-dependencies-request-workbench-staging-4d868b15/Approve',{previous,destination:'dashboard-teams-northline-apps-northline-identity-environments-production-dependencies-request-approved-c39129a1'}],
  ['dashboard-teams-northline-apps-northline-identity-environments-production-dependencies-request-approved-c39129a1/Review Workbench access',{previous,destination:previous.destination}],
]);
