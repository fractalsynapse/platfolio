import {launchAuthorization} from '../operations/connections.ts';
import type {World} from '../entities/world.ts';

export const connectionSource='dashboard-teams-fractalsynapse-connections-cc0fb4c6';
export const overviewViews=['dashboard-teams-fractalsynapse-connections-spoke-9ce4a7ef','dashboard-teams-product-engineering-connections-bd106fe5'];
export const expiredLaunchViews=['dashboard-teams-fractalsynapse-spokes-new-connect-railway-6e598959','dashboard-teams-fractalsynapse-spokes-new-integration-railway-needed-da080924'];
export const connectionMail={
  'launch-connect':{
    scenario:'launch-connect',destination:expiredLaunchViews[0]!,
    path:'/dashboard/teams/fractalsynapse/spokes/new',label:'Inspect the expired Railway authorization before launching Studio Sandbox',
  },
  'access-token':{
    scenario:'access-token',destination:'dashboard-teams-workspace-connections-railway-token-discovery-entry-961d7a74',
    path:'/dashboard/teams/product-engineering/connections/railway',label:'Prepare the first Studio Railway workspace token',
  },
  'access-mismatch':{
    scenario:'access-mismatch',destination:'dashboard-teams-workspace-connections-railway-token-discovery-wrong-workspace-2d14502b',
    path:'/dashboard/teams/product-engineering/connections/railway?replace=1',label:'Check a replacement from a different Railway workspace',
  },
  'access-expired':{
    scenario:'access-expired',destination:'dashboard-teams-fractalsynapse-connections-server-runners-expired-code-c2624c7c',
    path:'/dashboard/teams/fractalsynapse/connections/server?step=expired',label:'Inspect the expired setup code for Studio node 01',
  },
  'access-import':{
    scenario:'access-import',destination:'dashboard-teams-workspace-connections-server-ssh-key-import-f5dc5437',
    path:'/dashboard/teams/product-engineering/connections/server?step=import',label:'Inspect the offline key import for Studio node 01',
  },
  'access-retire':{
    scenario:'access-retire',destination:'dashboard-teams-workspace-connections-server-ssh-key-retire-865819de',
    path:'/dashboard/teams/product-engineering/connections/server?step=retire',label:'Inspect the verified replacement before retiring the previous node key',
  },
  'access-placement':{
    scenario:'access-placement',destination:'dashboard-teams-workspace-connections-server-ssh-keys-82aa8b01',
    path:'/dashboard/teams/product-engineering/connections/server?step=placement',label:'Review credential placement on Studio node 01',
  },
  'access-enable':{
    scenario:'access-enable',destination:'dashboard-teams-fractalsynapse-connections-integration-enable-needed-092710ac',
    path:'/dashboard/teams/fractalsynapse/connections',label:'Check the pending Railway integration in the hub inventory',
  },
  'access-new':{
    scenario:'access-new',destination:'dashboard-teams-fractalsynapse-connections-railway-1d4874de',
    path:'/dashboard/teams/fractalsynapse/connections/railway',label:'Open the original Railway authorization request',
  },
  'access-wrong':{
    scenario:'access-wrong',destination:'dashboard-teams-fractalsynapse-connections-railway-wrong-scope-c2656575',
    path:'/dashboard/teams/fractalsynapse/connections/railway',label:'Inspect the rejected Railway workspace return',
  },
  'access-consent':{
    scenario:'access-consent',destination:'dashboard-teams-fractalsynapse-connections-integration-readiness-b023426f',
    path:'/dashboard/teams/fractalsynapse/connections/railway',label:'Review missing consent for the existing Studio Sandbox',
  },
  'access-later':{
    scenario:'access-later',destination:'dashboard-teams-fractalsynapse-connections-marketplace-connect-later-2c9f1f24',
    path:'/dashboard/teams/product-engineering/connections/marketplace',label:'Resume the deferred Studio marketplace connection',
  },
  'access-overview':{
    scenario:'access-overview',destination:'dashboard-teams-fractalsynapse-connections-spoke-9ce4a7ef',
    path:'/dashboard/teams/product-engineering/connections',label:'Inspect Studio provider and registry health after linking',
  },
} as const;
type Event=keyof typeof connectionMail;
export function connectionNotice(kind:string):kind is Event {
  return Object.hasOwn(connectionMail,kind);
}
export function connectionScope(event:Event) {
  const hub=['access-expired','launch-connect','access-enable','access-new','access-wrong','access-consent'].includes(event);
  return {hub,heading:event==='access-expired'?'Fractal Synapse · Server setup':hub?'Fractal Synapse · Railway access':'Product Engineering · Studio connections',
    status:event==='access-expired'?'Setup code expired':event==='launch-connect'?'Authorization expired':event==='access-retire'?'Replacement verified':event==='access-import'?'Offline import':
      event==='access-placement'?'Credential required':event==='access-mismatch'?'Replacement pending':event==='access-overview'?'Verified':event==='access-wrong'?'Unavailable':'Pending',
    team:hub?'fractalsynapse':'product-engineering'};
}
export function connectionMessage(source:World,target:World,event:Event,origin:string) {
  const reject=()=>new Response(null,{status:409});
  const {team,hub,heading,status}=connectionScope(event);
  const {label,path}=connectionMail[event];
  if (source.scenario!=='access-hub' || target.scenario!==event ||
      source.installation.id!=='hub' || source.installation.role!=='hub' ||
      target.installation.id!==(hub?'hub':'studio') || target.installation.role!==(hub?'hub':'spoke')) return reject();
  for (const w of [source,target]) {
    const id=w===target?team:'fractalsynapse';
    if (w.session.installationId!==w.installation.id || w.session.subjectId!=='adrian' ||
        w.session.verifiedPrimaryEmail!=='adrian@studio.example' || w.writes.size ||
        !w.spokes.some(site=>site.id==='fractal-studio' && site.state==='succeeded' && site.site==='https://studio.example') ||
        !w.teams.some(t=>t.id===id && t.role==='owner')) return reject();
    const railway=w.access.byTeam.get(id)?.find(c=>c.id==='railway');
    const grant=w.access.byTeam.get(id)?.find(c=>c.id==='marketplace');
    if (w===target && event==='launch-connect') {
      const grant=launchAuthorization(w);
      if (!grant || grant.pending() || w.change || railway?.railwayAccess?.method!=='oauth' ||
          railway.evidence?.source!=='provider' || railway.evidence.result!=='verified' ||
          railway.evidence.reference!=='Studio') return reject();
    } else if (w===target && event==='access-expired') {
      const host=w.access.byTeam.get(id)?.find(c=>c.id==='server');
      if (id!=='fractalsynapse' || w.access.enrollment.get(id)!=='expired' ||
          host?.teamId!==id || host.status!=='pending' || host.allowedResources?.join()!=='studio-node-01') return reject();
    } else if (w===source || hub) {
      const expected=w===source?'verified':event==='access-wrong'?'failed':'pending';
      if (railway?.status!==expected || railway.teamId!==id || railway.railwayAccess?.method!=='oauth' ||
          railway.evidence?.result!==expected || !railway.usedBy?.some(r=>r.installationId==='hub' &&
            r.teamId===id && r.spokeId==='studio-sandbox')) return reject();
    } else if (event==='access-placement' || event==='access-import' || event==='access-retire') {
      const host=w.access.byTeam.get(id)?.find(c=>c.id==='server');
      if (w.access.enrollment.get(id)!==event.slice(7) || host?.status!=='pending' ||
          host.teamId!==id || host.allowedResources?.[0]!=='studio-node-01') return reject();
    } else if (event==='access-token' || event==='access-mismatch') {
      const first=event==='access-token';
      if (railway?.teamId!==team || railway.status!==(first?'pending':'verified') ||
          w.access.reviews.size || w.access.replacementDraft!=='initial' ||
          (first?railway.railwayAccess?.method!=='oauth':railway.railwayAccess?.method!=='workspace_token' ||
           railway.railwayAccess.workspaceName!=='Internal Platfolio')) return reject();
    } else if (grant?.status!==(event==='access-later'?'pending':'verified') ||
        grant.teamId!==id || grant.allowedResources?.[0]!=='Fractal Synapse' ||
        !grant.usedBy?.some(r=>r.installationId==='studio' && r.teamId===id && r.appId===id+'-workbench' &&
          r.environment==='staging') || railway?.railwayAccess?.method!=='workspace_token') return reject();
  }
  return new Response(`<!doctype html><html lang="en"><title>Saved connection history</title>
    <main><p>To adrian@studio.example</p><h1>${heading}</h1><p>${team} · ${status}</p>
    <a href="${origin+path}">${label}</a></main></html>`,
    {headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
