import type { World } from '../entities/world.ts';
import { providerScenarios, providerTasks } from '../scenarios/providers.ts';
import { submittedDecision, recordDecision } from './decisions.ts';

const teamId='product-engineering';
const time='2026-12-26T15:24:00Z';
export const providerPath='/dashboard/teams/product-engineering/apps/studio-web/environments/staging/configuration';
export function providerTask(w:World) {
  if (!Object.hasOwn(providerScenarios,w.scenario)) return;
  const {task,phase}=providerScenarios[w.scenario as keyof typeof providerScenarios];
  return {...providerTasks[task],task,phase};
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
    recordDecision(change,change.decision!,phase==='progress'?'verifying':'succeeded',phase==='observed'?proof+' '+resource:'');
  }
}
