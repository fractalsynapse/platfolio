// Corrections to installation-local journeys from 130e42650. The two mail
// actions acquired an additional password assertion after the first audit.
import type {Screen} from './index.ts';
type Action=NonNullable<Screen['actions']>[number];
type Move={previous:Action; original?:Action; destination:string; replacement:Action};
export const localMoves=new Map<string,Move>();
function migrate(source:string,previous:Action,next:Action,original?:Action) {
  const replacement={...next,previousDestination:previous.destination};
  localMoves.set(source+'/'+next.label,{previous,destination:next.destination,replacement,...(original&&{original})});
}
const dashboard='dashboard-private-workspace-d07e59d2';
migrate(dashboard,{label:'Home',kind:'open',destination:'home-c14cecec',expectedState:'home'},
  {label:'Home',kind:'open',destination:dashboard,localJourney:'team-home',expectedState:'privateDashboard',
   control:{role:'link',name:'Platfolio home'}});
migrate('dashboard-setup-marketplace-connected-779343f2',
  {label:'Return to setup',kind:'open',destination:'dashboard-setup-ready-57e1db6d'},
  {label:'Open private workspace',kind:'open',destination:dashboard,localJourney:'connected',expectedState:'privateDashboard',
   control:{role:'link',name:'Open private workspace'}});
for (const suffix of ['hub-ed3ec7f5','mail-saved-15268d68','mail-unavailable-24f47b39',
    'workspace-updates-available-befa5098','workspace-updates-binding-required-0400f991',
    'workspace-updates-hub-unavailable-f8fbcf45','workspace-updates-repository-ci-67fb1514',
    'workspace-updates-unverified-2ba15c59','workspace-updates-up-to-date-ffd56201']) {
  const source='dashboard-administration-'+suffix;
  const old:Action={label:'Administration',kind:'open',destination:'dashboard-administration-9a0e9874',
    control:{role:'link',name:'Administration',menu:'Account menu'}};
  const mail=suffix.startsWith('mail-');
  migrate(source,mail?{...old,inspectRelay:true}:old,
    {...old,destination:source,inspectRelay:true,localJourney:'administration'},mail?old:undefined);
}
