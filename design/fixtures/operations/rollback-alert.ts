import {timestamp,type World} from '../entities/world.ts';
import {maintenanceRecord} from './services.ts';
import {journal} from '../entities/deployments.ts';
import {changeFor} from './lifecycle.ts';
import type {Model} from '../../nav/src/server/contracts.ts';

const teamId='product-engineering';
const appId=teamId+'-field-notes';
const release='field-notes-021-production';
const deployment='/dashboard/teams/'+teamId+'/apps/field-notes/environments/production/deployments/'+release;
export const recoveryAlerts={
  'worker-backup':['Review the Railway job-data backup','/dashboard/changes/worker-backup','service-backup'],
  'worker-checkpoint':['Inspect the verified Railway job-data checkpoint','/dashboard/operations/worker-checkpoint','service-checkpoint'],
  'worker-restore':['Review restoring the Railway job-data volume','/dashboard/changes/worker-restored','service-restore'],
  'worker-recovered':['Inspect the verified Railway worker recovery','/dashboard/operations/worker-recovered','service-recovered'],

  'worker-image':['Review Starter Worker rollback','/dashboard/changes/worker-rolled-back','service-rollback'],
  'worker-missing':['Inspect the missing Starter Worker image','/dashboard/changes/worker-blocked','service-blocked'],
  'worker-verified':['Inspect the verified Starter Worker rollback','/dashboard/operations/worker-verified','service-verified'],
  'previous-image':['Inspect the previous production image',deployment,'outage'],
  'incompatible-schema':['Inspect the Field Notes schema conflict','/dashboard/changes/rollback-field-notes-021','rollback-blocked'],
  'compatible-schema':['Review the Field Notes image rollback','/dashboard/changes/rollback-field-notes-021','rollback'],
} as const;
export type RecoveryAlert=keyof typeof recoveryAlerts;
export const alertSource=(event:RecoveryAlert)=>event.startsWith('worker-')?
  'dashboard-teams-product-engineering-apps-workbench-environments-staging-dependencies-fa648fd1':
  'dashboard-teams-product-engineering-apps-workbench-9c521e1f';

// A deployment incident in the same private team. Preserve the operator,
// other apps, and existing releases. A notification never approves a plan.
export function receiveRecoveryAlert(w:World,event:RecoveryAlert) {
  if (!Object.hasOwn(recoveryAlerts,event) || w.scenario!==(event.startsWith('worker-')?'service-overview':'spoke') || w.installation.role!=='spoke' ||
      w.installation.id!=='studio' || w.session?.installationId!==w.installation.id ||
      w.session.verifiedPrimaryEmail!=='adrian@studio.example' || w.change?.plan.scope.appId===appId || w.incidentPlans.size ||
      !w.teams.some(t=>t.id===teamId && t.role==='owner') ||
      !w.apps.some(a=>a.teamId===teamId && a.slug==='workbench') ||
      w.apps.some(a=>a.id===appId) || w.deployments.environments.has(appId)) return false;
  if (event.startsWith('worker-')) {
    const id=teamId+'-starter-worker';
    if (!w.apps.some(a=>a.id===id && a.teamId===teamId) ||
        !w.deployments.environments.get(id)?.some(e=>e.name==='staging') ||
        !w.installation.capabilities.includes('cross_spoke_services')) return false;
    // A completed provider receipt is a separate prior incident, never
    // permission to approve the pending request or bypass the blocker.
    const record=maintenanceRecord(w,recoveryAlerts[event][2].slice('service-'.length));
    w.incidentPlans.set(record.plan.id,record);
    return true;
  }
  const app:Model['App']={id:appId,teamId,slug:'field-notes',displayName:'Field Notes',kind:'hosted_application',
    state:'running',environments:['production','staging']};
  const incident=journal(w.installation,[app],timestamp,'outage');
  const environments=incident.environments.get(appId)!;
  const current=environments.find(e=>e.name==='production')!;
  const previous=incident.entries.find(row=>row.id===release);
  if (!previous?.applied || !previous.evidence.some(e=>e.result==='verified') ||
      current.state!=='degraded' || !current.evidence.some(e=>e.source==='application' && e.result==='failed')) return false;
  if (event!=='previous-image') {
    const change=changeFor(event==='incompatible-schema'?'rollback-blocked':'rollback',w.installation,timestamp)!;
    if (change.plan.expected?.digest!==current.applied?.digest || change.plan.proposed?.digest!==previous.applied.digest ||
        change.approval || change.operation) return false;
    w.incidentPlans.set(change.plan.id,change);
  }
  w.apps.push(app);
  w.deployments.environments.set(appId,environments);
  w.deployments.entries.push(...incident.entries);
  return true;
}

export function recoveryMessage(w:World,event:RecoveryAlert,prefix:string) {
  const [label,path]=recoveryAlerts[event];
  const previous=w.deployments.entries.find(row=>row.id===release && row.scope.teamId===teamId && row.scope.appId===appId);
  const change=w.incidentPlans.get('rollback-field-notes-021');
  const worker=event.startsWith('worker-');
  const record=w.incidentPlans.get(path.split('/').at(-1)!);
  const railway=['worker-backup','worker-checkpoint','worker-restore','worker-recovered'].includes(event);
  if (railway) {
    const point=w.services.workerCheckpoint;
    const app=teamId+'-starter-worker';
    const pin=w.deployments.environments.get(app)?.find(e=>e.name==='staging')?.applied;
    if (pin?.images?.[0]?.repository!=='registry.studio.example/starter-worker' ||
        pin.images[0].service!=='worker' || pin.digest!=='sha256:'+'a'.repeat(64) ||
        (event==='worker-backup'?!!point:point?.scope.appId!==app||point.status!=='verified'||
          point.pin?.digest!==pin.digest||point.evidence?.[0]?.reference!=='Railway · starter-worker-staging · job-data'))
      return new Response(null,{status:409});
  }
  if (worker) {
    if (!record || record.plan.scope.appId!==teamId+'-starter-worker' ||
        (record.operation?.state==='succeeded')!==(['worker-verified','worker-checkpoint','worker-recovered'].includes(event)) ||
        !!record.plan.blockers.length!==(event==='worker-missing')) return new Response(null,{status:409});
  } else if (!previous || (event!=='previous-image' && (!change || change.plan.id!=='rollback-field-notes-021' ||
      !!change.plan.blockers.length!==(event==='incompatible-schema')))) return new Response(null,{status:409});
  return new Response(`<!doctype html><html lang="en"><title>Production incident</title><main>
    <h1>Product Engineering</h1><p>To adrian@studio.example</p><p>${railway?'Starter Worker · Staging · Railway · job-data':worker?'Starter Worker · Staging · Server':'Field Notes 0.2.2 failed its production health check.'}</p>
    <a href="${prefix+path}">${label}</a></main></html>`,{headers:{'content-type':'text/html; charset=utf-8',
    'cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
