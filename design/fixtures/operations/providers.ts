import type { World } from '../entities/world.ts';
import { providerScenarios, providerTasks } from '../scenarios/providers.ts';
import { submittedDecision, recordDecision } from './decisions.ts';

const teamId='product-engineering';
const time='2026-12-26T15:24:00Z';
export const providerPath='/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration';
export function providerTask(w:World) {
  if (!Object.hasOwn(providerScenarios,w.scenario)) return;
  const {task,phase}=providerScenarios[w.scenario as keyof typeof providerScenarios];
  return {...providerTasks[task],task,phase:w.providerPhase ?? phase};
}

export function startProvider(w:World,authorized=false) {
  const entry=providerTask(w);
  if (!entry) return;
  const {task,phase,subject,resource,changes,proof,provider,submit}=entry;
  const id='provider-'+task;
  const links=w.access.byTeam.get(teamId)!;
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
    back:providerPath+'?grant='+task,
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
  const connection=w.access.byTeam.get(teamId)?.find(c=>c.id===entry.provider);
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
  const link=w.access.byTeam.get(teamId)?.find(c=>c.id===current.provider);
  const evidence=operation.evidence.find(e=>e.source==='application');
  if (link?.status!=='verified' || !link.allowedResources?.includes(current.resource) ||
      evidence?.result!=='verified' || evidence.reference!==current.proof) return false;
  evidence.reference=current.proof+' '+current.resource;
  return true;
}
