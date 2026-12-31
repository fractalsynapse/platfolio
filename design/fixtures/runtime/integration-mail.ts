import type {World} from '../entities/world.ts';

// These are saved observations in the owner's installation, never an
// implicit upgrade or replacement of the current installation inventory.
export const integrationMail={
  'hub-github-managed':{
    scenario:'store-hub-github-managed',destination:'dashboard-teams-fractalsynapse-marketplace-integrations-github-team-manage-0d27f44b',
    path:'/dashboard/teams/fractalsynapse/marketplace?view=installed&manage=github-pin',label:'Manage the GitHub team pin at 1.3.0',
  },
  'hub-railway-managed':{
    scenario:'store-hub-railway-managed',destination:'dashboard-teams-fractalsynapse-marketplace-integrations-railway-manage-pin-d9f7e9d0',
    path:'/dashboard/teams/fractalsynapse/marketplace?view=installed&manage=railway-pin',label:'Manage the Railway team pin at 1.3.0',
  },
  'hub-railway-incompatible':{
    scenario:'store-hub-railway-incompatible',destination:'dashboard-teams-fractalsynapse-marketplace-integrations-railway-update-blocked-2602a0a3',
    path:'/dashboard/changes/integration-update-railway-1.4.0',label:'Inspect the incompatible Railway 1.4.0 update',
  },
  'hub-railway-update':{
    scenario:'store-hub-railway-update',destination:'dashboard-teams-fractalsynapse-marketplace-integrations-railway-update-review-222ce702',
    path:'/dashboard/changes/integration-update-railway-1.4.0',label:'Inspect the pending Railway 1.4.0 team plan',
  },
  'hub-railway-updated':{
    scenario:'store-hub-railway-updated',destination:'dashboard-teams-fractalsynapse-marketplace-integrations-railway-update-verified-c57fb0ec',
    path:'/dashboard/teams/fractalsynapse/marketplace?view=installed',label:'Verify the installed Railway 1.4.0 release',
  },
  'hub-railway-withdrawn':{
    scenario:'store-hub-railway-withdrawn',destination:'dashboard-teams-fractalsynapse-marketplace-integrations-railway-withdrawal-blocked-2f2f49b3',
    path:'/dashboard/teams/fractalsynapse/marketplace?view=installed',label:'Inspect withdrawal of Railway 1.3.0',
  },
  'hub-server-verified':{
    scenario:'store-hub-server-verified',destination:'dashboard-teams-fractalsynapse-marketplace-integrations-staging-candidate-finished-b58cba59',
    path:'/dashboard/teams/fractalsynapse/marketplace?view=installed',label:'Read the verified Server staging receipt',
  },
  'hub-server-paused':{
    scenario:'store-hub-server-paused',destination:'dashboard-teams-fractalsynapse-marketplace-integrations-staging-candidate-paused-8d54ed87',
    path:'/dashboard/teams/fractalsynapse/marketplace?view=installed',label:'Read the paused Server staging receipt',
  },
  'hub-northline-unavailable':{
    scenario:'store-hub-northline-unavailable',destination:'dashboard-teams-fractalsynapse-marketplace-integrations-community-store-spoke-only-78159d99',
    path:'/dashboard/teams/fractalsynapse/marketplace?view=integrations&integration=northline',label:'Check the unavailable Northline DNS release',
  },
  'spoke-cloudflare-active':{
    scenario:'store-spoke-cloudflare-active',destination:'dashboard-teams-product-engineering-marketplace-integrations-cloudflare-enabled-cf8e7188',
    path:'/dashboard/teams/product-engineering/marketplace?view=installed&manage=cloudflare-pin',label:'Read the Cloudflare activation receipt for Workbench',
  },
  'spoke-all-independent':{
    scenario:'store-spoke-all-independent',destination:'dashboard-teams-product-engineering-marketplace-integrations-installed-43a83234',
    path:'/dashboard/teams/product-engineering/marketplace?view=installed',label:'Compare Studio Workbench and Workbench package pins',
  },
  'spoke-cloudflare-disconnect':{
    scenario:'store-spoke-cloudflare-disconnect',destination:'dashboard-teams-workspace-marketplace-integrations-cloudflare-disconnect-review-ba20aad8',
    path:'/dashboard/changes/disconnect-cloudflare',label:'Inspect the separate studio.example credential disconnection plan',
  },
  'spoke-cloudflare-managed':{
    scenario:'store-spoke-cloudflare-managed',destination:'dashboard-teams-workspace-marketplace-integrations-cloudflare-manage-pin-d2cdcf9b',
    path:'/dashboard/teams/product-engineering/marketplace?view=installed&manage=cloudflare-pin',label:'Manage Cloudflare 1.3.0 for Workbench',
  },
  'spoke-cloudflare-disabled':{
    scenario:'store-spoke-cloudflare-disabled',destination:'dashboard-teams-product-engineering-marketplace-integrations-cloudflare-disabled-4deae90d',
    path:'/dashboard/teams/product-engineering/marketplace?view=installed&manage=cloudflare-pin',label:'Inspect the disabled Cloudflare 1.3.0 activation for Workbench',
  },
  'spoke-cloudflare-masked':{
    scenario:'store-spoke-cloudflare-masked',destination:'dashboard-teams-workspace-marketplace-integrations-cloudflare-override-disabled-d775eb30',
    path:'/dashboard/teams/product-engineering/marketplace?view=installed&manage=cloudflare-pin',label:'Review the disabled Cloudflare override on Workbench',
  },
  'spoke-cloudflare-update':{
    scenario:'store-spoke-cloudflare-update',destination:'dashboard-teams-workspace-marketplace-integrations-cloudflare-update-review-490906ab',
    path:'/dashboard/changes/integration-update-cloudflare-1.4.0',label:'Inspect the pending Cloudflare 1.4.0 plan for Workbench',
  },
  'spoke-codex-managed':{
    scenario:'store-spoke-codex-managed',destination:'dashboard-teams-workspace-marketplace-integrations-codex-manage-pin-dcdb4f58',
    path:'/dashboard/teams/product-engineering/marketplace?view=installed&manage=codex-pin',label:'Manage Codex 1.3.0 for Workbench',
  },
  'spoke-codex-update':{
    scenario:'store-spoke-codex-update',destination:'dashboard-teams-workspace-marketplace-integrations-codex-update-review-89445691',
    path:'/dashboard/changes/integration-update-codex-1.4.0',label:'Inspect the pending Codex 1.4.0 plan for Workbench',
  },
  'spoke-github-managed':{
    scenario:'store-spoke-github-managed',destination:'dashboard-teams-workspace-marketplace-integrations-github-manage-pin-34a719b0',
    path:'/dashboard/teams/product-engineering/marketplace?view=installed&manage=github-pin',label:'Manage GitHub 1.3.0 for Workbench',
  },
  'spoke-github-update':{
    scenario:'store-spoke-github-update',destination:'dashboard-teams-workspace-marketplace-integrations-github-update-review-13601fee',
    path:'/dashboard/changes/integration-update-github-1.4.0',label:'Inspect the pending GitHub 1.4.0 plan for Workbench',
  },
  'spoke-railway-inherited':{
    scenario:'store-spoke-railway-inherited',destination:'dashboard-teams-workspace-marketplace-integrations-railway-spoke-inherited-5d14f359',
    path:'/dashboard/teams/product-engineering/marketplace?view=installed&manage=railway-pin',label:'Inspect the inherited Railway 1.3.0 workspace default',
  },
  'spoke-server-managed':{
    scenario:'store-spoke-server-managed',destination:'dashboard-teams-workspace-marketplace-integrations-server-manage-pin-92ad44a0',
    path:'/dashboard/teams/product-engineering/marketplace?view=installed&manage=server-pin',label:'Manage Server 1.3.0 for Workbench',
  },
  'spoke-server-update':{
    scenario:'store-spoke-server-update',destination:'dashboard-teams-workspace-marketplace-integrations-server-update-review-371b108e',
    path:'/dashboard/changes/integration-update-server-1.4.0',label:'Inspect the pending Server 1.4.0 plan for Workbench',
  },
} as const;
export type IntegrationMail=keyof typeof integrationMail;
export function packageNotice(kind:string):kind is IntegrationMail {
  return Object.hasOwn(integrationMail,kind);
}

export function packageContext(event:IntegrationMail) {
  const hub=event.startsWith('hub-');
  return {
    hub,team:hub?'fractalsynapse':'product-engineering',
    source:hub?'dashboard-teams-fractalsynapse-marketplace-integrations-storefront-installed-hub-f7a73055':'dashboard-teams-workspace-marketplace-integrations-storefront-installed-spoke-b9596394',
    heading:hub?'Fractal Synapse · Hub integrations':'Product Engineering · Studio integrations',
  };
}

export function integrationMessage(source:World,target:World,event:IntegrationMail,origin:string) {
  const reject=()=>new Response(null,{status:409});
  const {hub,team,heading}=packageContext(event);
  const {scenario,label,path}=integrationMail[event];
  if (source.scenario!==(hub?'store-hub-all-installed':'store-spoke-all-defaults') ||
      source.change || source.store.pins.length!==(hub?2:6) || target.scenario!==scenario) return reject();
  for (const w of [source,target]) {
    if (w.installation.role!==(hub?'hub':'spoke') || w.installation.id!==(hub?'hub':'studio') ||
        w.session.installationId!==w.installation.id || w.session.subjectId!=='adrian' ||
        w.session.verifiedPrimaryEmail!=='adrian@studio.example' || w.writes.size ||
        w.store.teamId!==team || !w.teams.some(t=>t.id===team && t.role==='owner')) return reject();
  }
  const [,provider,mode]=event.split('-');
  const {pins,releases,candidates}=target.store;
  const pin=pins[0];
  const change=target.change;
  if (mode==='independent') {
    if (pins.length!==6 || !pins.some(p=>p.id==='cloudflare-pin' && p.platformId===team+'-studio-workbench') ||
        !pins.some(p=>p.id==='github-pin' && p.platformId===team+'-workbench')) return reject();
  } else if (mode==='unavailable') {
    if (pins.length || releases.get('northline')?.length!==0) return reject();
  } else {
    const version=mode==='updated'?'1.4.0':'1.3.0';
    const release=releases.get(provider!)?.find(r=>r.version===version);
    if (!release || pins.length!==1 || pin?.id!==provider+'-pin' || pin.version!==version ||
        pin.releaseId!==release.id || pin.bundleDigest!==release.bundleDigest || pin.package!==release.package ||
        pin.scope!==(hub?'team':mode==='inherited'?'workspace':'platform') ||
        pin.platformId!==(hub?undefined:team+'-workbench') || pin.revision!==2 ||
        pin.state!==(mode==='withdrawn'?'blocked':(mode==='masked'||mode==='disabled')?'disabled':'enabled')) return reject();
  }
  if (mode==='paused' || mode==='verified') {
    const record=candidates[0], delivery=record?.delivery;
    if (candidates.length!==1 || record?.releaseId!=='server-1.4.0' || delivery?.receiptId!=='staging-01' ||
        delivery.commit!==record.candidate.commit || delivery.state!==(mode==='paused'?'blocked':'verified') ||
        !!delivery.firstBlocker!==(mode==='paused') || change?.operation?.id!==delivery.operationId ||
        change?.operation?.state!==(mode==='paused'?'failed':'succeeded')) return reject();
  } else if (path.startsWith('/dashboard/changes/')) {
    if (!change || change.plan.id!==path.split('/').at(-1) || change.plan.scope.teamId!==team ||
        change.plan.scope.installationId!==target.installation.id || change.approval || change.operation ||
        change.plan.action!==(mode==='disconnect'?'disconnect_integration':'update_integration')) return reject();
  } else if (change || candidates.length) return reject();
  return new Response(`<!doctype html><html lang="en"><title>Integration record</title>
    <main><p>To adrian@studio.example</p><h1>${heading}</h1>
    <p>Saved installation record · ${team}</p><a href="${origin+path}">${label}</a></main></html>`,
    {headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
