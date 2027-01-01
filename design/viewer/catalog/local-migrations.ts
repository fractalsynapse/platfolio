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
for (const suffix of ['backup-overdue-c9c60a4a','backup-saved-d40f6439','not-configured-b09ba7ec']) {
  const source='dashboard-administration-recovery-'+suffix;
  const previous:Action={label:'Backup and recovery',kind:'open',destination:'dashboard-administration-recovery-9fed4866',
    control:{role:'link',name:'Backup and recovery',menu:'Account menu'}};
  migrate(source,previous,{...previous,destination:source,backupReturn:true});
}

const receiptBase='dashboard-teams-product-engineering-marketplace-acquisitions-';
for (const [source,acquisition] of [
  ['7b530e9b','ready'],
  ['coverage-ended-53b35aad','retained'],
  ['coverage-granted-bb556b76','retained'],
  ['field-notes-021-update-available-d4d835d0','retained'],
  ['field-notes-022-acquired-fc2959de','retained'],
  ['field-notes-023-115658c7','library'],
  ['field-notes-023-access-blocked-e2fa7e9b','library'],
  ['field-notes-023-origin-unavailable-cba6f7d8','library'],
  ['field-notes-023-retained-2570c348','library'],
  ['shared-identity-130-public-upstream-481e7c45','library'],
] as const) {
  const back=acquisition==='library';
  const previous:Action={kind:'open',label:back?'Back to acquisitions':'Open receipt',
    destination:receiptBase+(back?'7b530e9b':'field-notes-021-41719765'),
    control:{role:'link',name:back?'Back to acquisitions':'Field Notes 0.2.1'}};
  const destination=back?'acquisitions-field-notes-023':receiptBase+'field-notes-021-'+
    (acquisition==='ready'?'ready-c46dbb2d':'previously-acquired-ada8b1df');
  migrate(receiptBase+source,previous,{...previous,destination,acquisition});
}

const starterForm='managed-app-starter-configure';
const starterReview='managed-app-starter-review';
const acquisitions='/dashboard/teams/product-engineering/marketplace/acquisitions';
migrate(starterForm,{label:'Review starter deployment',kind:'open',destination:starterReview},
  {label:'Review starter import',kind:'submit',destination:starterReview,starterImport:'prepare',
    control:{role:'button',name:'Review starter import'}});
migrate(starterReview,{label:'Edit starter configuration',kind:'open',destination:starterForm},
  {label:'Reopen the Starter Web form from Acquisitions',kind:'open',destination:starterForm,starterImport:'reopen',
    control:{role:'link',name:'Start from this release',region:'content'},via:[
      {link:'Marketplace',region:'sidebar',screen:'managed-app-catalog'},
      {link:'Acquisitions',region:'context',route:'receipts',path:acquisitions},
      {link:'Starter Web 0.1.0',region:'content',route:'receipt',path:acquisitions+'/starter-web'},
    ]});

const dashboard='dashboard-private-workspace-d07e59d2';
for (const [suffix,privateLogin] of [
  ['07343792','private'],['github-sign-in-2846b076','provider'],['linked-hub-option-3306ee21','hub'],
] as const) {
  migrate('realms-platfolio-protocol-openid-connect-auth-spoke-'+suffix,
    {label:'Returning to the hub',kind:'open',destination:'dashboard-ee4d911e'},
    {label:'Sign in to the private workspace',kind:'open',destination:dashboard,privateLogin,
      control:{role:'button',name:'Sign in'}});
}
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

export const configurationScreens=new Set(["config-studio", "config-studio-label", "config-missing-secret", "config-saved-brand", "config-identity", "config-signin", "config-server"]);

const workbench='dashboard-teams-product-engineering-apps-workbench-environments-staging-configuration-e255f505';
const studio='dashboard-teams-product-engineering-apps-studio-web-environments-staging-configuration-app-settings-c4a5662e';
const appBase='/dashboard/teams/product-engineering/apps/';
const apps={link:'Apps',region:'sidebar',screen:'dashboard-teams-product-engineering-apps-510aa6c7'} as const;
const providerPath:Action['via']=[apps,
  {link:'Workbench',screen:'dashboard-teams-product-engineering-apps-workbench-9c521e1f',region:'content'},
  {link:'Staging',screen:'dashboard-teams-product-engineering-apps-workbench-environments-staging-913ab4e5',region:'content'}];
const configuration={role:'link',name:'Configuration'} as const;
const content={...configuration,region:'content'} as const;
const moves: Array<[string,string,string]>=[
  ['dashboard-teams-fractalsynapse-apps-starter-web-environments-staging-configuration-hosting-defaults-e680a7f5','config-studio','studio-web'],
  ['dashboard-teams-fractalsynapse-apps-treedx-environments-staging-configuration-compose-to-release-3508f7de','config-studio','studio-web'],
  ['dashboard-teams-product-engineering-apps-studio-web-environments-staging-configuration-app-settings-c4a5662e','config-studio','studio-web'],
  ['dashboard-teams-product-engineering-apps-studio-web-environments-staging-app-header-verified-a6053b86','config-studio-label','studio-web'],
  ['dashboard-teams-workspace-apps-shared-identity-phase-6-acceptance-environments-production-configuration-hosting-d174eb8a','config-identity','shared-identity'],
  ['dashboard-teams-workspace-apps-shared-identity-environments-production-configuration-integration-github-sign-in-verified-27d419d6','config-signin','workbench'],
  ['dashboard-teams-workspace-apps-shared-identity-environments-production-configuration-integration-oauth-verified-a1fd3f5f','config-signin','workbench'],
  ['dashboard-teams-workspace-apps-starter-worker-environments-staging-configuration-integration-ssh-deploy-verified-f8c0c0c6','config-server','starter-worker'],
  ['dashboard-teams-workspace-apps-starter-worker-environments-staging-deployments-integration-server-verified-e3e1d478','config-server','starter-worker'],
  ['dashboard-teams-product-engineering-apps-workbench-environments-staging-configuration-set-secret-501d1632','config-missing-secret','workbench'],
  ['dashboard-teams-product-engineering-apps-workbench-environments-staging-configuration-variable-saved-c32bafc8','config-saved-brand','workbench'],
  ['dashboard-teams-product-engineering-apps-field-notes-environments-staging-configuration-43d4e20f','dashboard-teams-product-engineering-apps-field-notes-environments-staging-configuration-43d4e20f','field-notes'],
  ['dashboard-teams-product-engineering-apps-field-notes-environments-staging-configuration-hosting-03485218','dashboard-teams-product-engineering-apps-field-notes-environments-staging-configuration-43d4e20f','field-notes'],
  ['dashboard-teams-product-engineering-apps-workbench-environments-staging-configuration-secret-unverified-0f0f011f','dashboard-teams-product-engineering-apps-workbench-environments-staging-configuration-secret-unverified-0f0f011f','workbench'],
];
for (const [source,destination,configurationApp] of moves) {
  const provider=destination==='config-server'||destination==='config-signin';
  const label=provider?'Back to configuration':'Configuration';
  const original:Action={label,kind:'open',destination:source.endsWith('-a6053b86')?studio:workbench,
    ...(source.startsWith(workbench.slice(0,-8)) && {control:configuration})};
  const previous=provider?{...original,control:content,via:providerPath}:original;
  const app=appBase+configurationApp;
  const production=configurationApp==='shared-identity';
  const env=app+'/environments/'+(production?'production':'staging');
  const via:Action['via']=destination==='config-server'?[apps,
      {link:'Starter Worker',region:'content',route:'app',path:app},
      {link:'Staging',region:'content',route:'environment',path:env}]:
    provider?providerPath:production||source===destination?
      [{link:production?'Production':'Overview',region:'content',route:'environment',path:env}]:undefined;
  migrate(source,previous,{label,kind:'open',destination,configurationApp,control:content,...(via&&{via})},original);
}

export const configurationInventories=new Set(['config-apps-with-identity','config-apps-with-worker']);

// A new owner has no saved allocation. The old proposal scenario includes
// five existing team votes. Keep it for returning owners.
migrate('dashboard-create-team-team-credits-draft-06a700bf',
  {label:'Create team',kind:'submit',destination:'proposals-guided-custom-domains-team-credits-draft-3cc8784e'},
  {label:'Create team',kind:'submit',destination:'proposals-guided-custom-domains-4fb34af6',
    authenticatedPublic:true,control:{role:'button',name:'Create team'}});

const restoreReturn:Action={label:'Back to Lifecycle',kind:'open',control:{role:'link',name:'Back to Lifecycle'},
  destination:'dashboard-teams-product-engineering-apps-workbench-environments-staging-lifecycle-checkpoint-saved-745432fb'};
migrate('dashboard-operations-restore-workbench-staging-verified-38a27421',restoreReturn,
  {...restoreReturn,destination:'workbench-staging-restored-lifecycle'});

const savedLabel='dashboard-teams-product-engineering-apps-studio-web-environments-staging-configuration-label-verified-34d286f7';
const settings:Action={label:'App settings',kind:'open',control:{role:'link',name:'App settings'},
  destination:'dashboard-teams-product-engineering-apps-studio-web-environments-staging-configuration-app-settings-c4a5662e'};
migrate(savedLabel,settings,{...settings,destination:savedLabel,
  via:[{link:'Configuration',region:'content',screen:'config-studio-label'}]});
