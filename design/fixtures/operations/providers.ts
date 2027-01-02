import type { World } from '../entities/world.ts';
import { providerScenarios, providerTasks } from '../scenarios/providers.ts';
import { submittedDecision, recordDecision } from './decisions.ts';

const teamId='product-engineering';
const time='2026-12-26T15:24:00Z';
export const providerPath='/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration';
export const grantPath=(task:string|null)=>task==='server'?providerPath.replace('/studio-web/','/starter-worker/'):providerPath;
export function providerTask(w:World) {
  const scenario=w.providerRequest??w.scenario;
  if (!Object.hasOwn(providerScenarios,scenario)) return;
  const {task,phase}=providerScenarios[scenario as keyof typeof providerScenarios];
  return {...providerTasks[task],task,phase:w.providerPhase ?? phase};
}

export function startProvider(w:World,authorized=false) {
  const entry=providerTask(w);
  if (!entry) return;
  const {task,phase,subject,resource,changes,proof,provider,submit}=entry;
  const id='provider-'+task;
  const links=w.taskConnections??w.access.byTeam.get(teamId)!;
  if (provider==='cloudflare' && !links.some(c=>c.id===provider)) links.push({
    id:provider,integrationId:provider,teamId,label:'Cloudflare',status:'pending',allowedResources:[],usedBy:[],
  });
  const connection=links.find(row=>row.id===provider)!;
  const blocked=!authorized && ['needed','authorize','blocked'].includes(phase);
  connection.status=blocked?'pending':'verified';
  connection.allowedResources=blocked?[]:[resource];
  connection.evidence={source:'provider',observedAt:time,freshness:'current',result:blocked?'pending':'verified',reference:resource};
  const scope={installationId:w.installation.id,teamId,appId:teamId+'-'+(task==='server'?'starter-worker':task==='signin'?'workbench':'studio-web'),environment:'staging'};
  const change=submittedDecision(w.installation,time,{id,scope,action:'verify_'+task,
    record:{target:subject+' · '+resource,submit,proof,changes:[...changes]},
    ...(task==='bucket' && phase==='progress' ? {applicationReceipt:proof+' '+resource} : {}),
    back:grantPath(task)+'?grant='+task,
    ...(blocked?{blocker:'Authorize the selected resource before continuing.'}:{}),
    current:()=>connection.status==='verified'&&Boolean(connection.allowedResources?.includes(resource)),
    complete:()=>{
      connection.evidence={source:'provider',observedAt:time,freshness:'current',result:'verified',reference:proof};
      const consumers=connection.usedBy ??= [];
      if (!consumers.some(row=>row.appId===scope.appId)) consumers.push(scope);
      const env=w.deployments.environments.get(scope.appId)?.find(e=>e.name==='staging');
      if (env) {
        env.evidence.push(connection.evidence);
        if (task==='railway'||task==='server') env.state='healthy';
      }
    }});
  w.change=change;
  if (!authorized && ['progress','verified','observed'].includes(phase)) {
    if (task==='bucket') {
      const {id,digest,expiresAt}=change.plan;
      change.approval={id:'approval-'+id,planId:id,digest,expiresAt};
    }
    recordDecision(change,change.decision!,phase==='progress'?'verifying':'succeeded',phase==='observed'?proof+' '+resource:'');
  }
}

// Simulate a provider observation at resource submission. Selecting an unrelated
// project must never advance the task or replace a previously approved plan.
export function observeGrant(w:World, task:string|null, resource:string|null) {
  const entry=providerTask(w);
  const change=w.change;
  if (!entry || entry.task!==task || entry.resource!==resource ||
      !change || change.plan.id!=='provider-'+task || change.approval || change.operation ||
      !w.teams.some(t=>t.id===teamId && t.role==='owner') ||
      !['needed','blocked','authorize'].includes(entry.phase)) return false;
  const connection=(w.taskConnections??w.access.byTeam.get(teamId))?.find(c=>c.id===entry.provider);
  if (!connection || connection.status!=='pending' || connection.allowedResources?.length) return false;
  if (entry.phase==='needed' && (task==='railway' || task==='server')) {
    w.providerPhase='authorize';
  } else {
    startProvider(w,true);
    w.providerPhase='review';
  }
  return true;
}

// The application reports its resource identity after provider verification.
// The callback can only enrich the matching completed operation once.
export type ResourceObservation='signin'|'railway'|'server'|'oidc';
export function observeResource(w:World,task:ResourceObservation) {
  const current=providerTask(w);
  const operation=w.change?.operation;
  if (!current || current.task!==task || current.phase!=='verified' || !operation ||
      operation.id!=='provider-'+task || operation.state!=='succeeded' || operation.action!=='verify_'+task ||
      operation.planId!==w.change?.plan.id || operation.scope.teamId!==teamId ||
      operation.scope.installationId!==w.installation.id || operation.scope.environment!=='staging' ||
      w.installation.role!=='spoke' || !w.teams.some(t=>t.id===teamId && t.role==='owner')) return false;
  const link=(w.taskConnections??w.access.byTeam.get(teamId))?.find(c=>c.id===current.provider);
  const evidence=operation.evidence.find(e=>e.source==='application');
  if (link?.status!=='verified' || !link.allowedResources?.includes(current.resource) ||
      evidence?.result!=='verified' || evidence.reference!==current.proof) return false;
  evidence.reference=current.proof+' '+current.resource;
  return true;
}

// A pending resource request is separate from an existing working connection.
// Keep the operator's active grants and deployment records unchanged.
export const providerNotices={
  'provider-import-blocked':'app-choose',
  'provider-signin-needed':'app-variables',
  'provider-bucket-needed':'access-spoke',
  'provider-railway-needed':'access-spoke',
  'provider-server-needed':'service-overview',
  'provider-oidc-review':'app-choose',
  'provider-registry-review':'access-spoke',
} as const;
export type ProviderNotice=keyof typeof providerNotices;
export function providerDetails(key:ProviderNotice) {
  const {task,phase}=providerScenarios[key];
  const {subject,resource,provider}=providerTasks[task];
  const appId=teamId+(task==='server'?'-starter-worker':task==='signin'?'-workbench':'-studio-web');
  const path=phase==='review'?'/dashboard/changes/provider-'+task:grantPath(task)+'?grant='+task;
  return {task,phase,subject,resource,provider,appId,path,label:'Inspect access · '+subject};
}
function eligible(w:World,key:ProviderNotice) {
  if (!Object.hasOwn(providerNotices,key) || w.scenario!==providerNotices[key] ||
      w.installation.id!=='studio' || w.installation.role!=='spoke' || w.session.installationId!=='studio' ||
      w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
      !w.teams.some(t=>t.id===teamId && t.role==='owner')) return false;
  const {appId,provider}=providerDetails(key);
  return w.apps.some(a=>a.teamId===teamId && a.id===appId && a.environments.includes('staging')) &&
    (provider==='cloudflare' || w.access.byTeam.get(teamId)?.some(c=>c.id===provider && c.teamId===teamId));
}

export function notifyProvider(w:World,key:ProviderNotice) {
  if (!eligible(w,key) || w.change || w.providerPhase || w.providerRequest || w.taskConnections || w.writes.size) return false;
  const {task}=providerDetails(key);
  if (w.incidentPlans.has('provider-'+task)) return false;
  w.providerRequest=key;
  w.taskConnections=structuredClone(w.access.byTeam.get(teamId)!);
  startProvider(w);
  return true;
}

export function providerReceipt(w:World,key:ProviderNotice) {
  if (w.providerRequest!==key || !eligible(w,key) || w.providerPhase ||
      !w.change || w.change.operation || w.change.approval) return;
  const {plan}=w.change;
  const {appId,task,resource,provider,phase,label,path,subject}=providerDetails(key);
  const account=w.taskConnections?.find(c=>c.id===provider);
  const review=phase==='review';
  if (plan.id!=='provider-'+task || plan.action!=='verify_'+task || plan.scope.appId!==appId ||
      plan.scope.installationId!==w.installation.id || plan.scope.teamId!==teamId ||
      plan.scope.environment!=='staging' || !account || account.teamId!==teamId ||
      account.status!==(review?'verified':'pending') || account.allowedResources?.join()!==(review?resource:'')) return;
  return {label,path,subject,scope:'Product Engineering · '+appId+' · staging',
    reference:plan.id+' · '+phase,summary:resource,digest:plan.digest};
}
