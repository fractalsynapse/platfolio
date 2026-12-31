import {isDeepStrictEqual} from 'node:util';
import {workbenchPin,history} from '../entities/deployments.ts';
import { changedProductionPin, type World } from '../entities/world.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import { changeFor } from './lifecycle.ts';
import { denied, missing, ok, problem } from './response.ts';

const time='2026-12-26T15:24:00Z';
const teamId='product-engineering';
const appId=teamId+'-workbench';
export function checkpoints(installation:Model['Installation'],scenario:string) {
  const scope={installationId:installation.id,teamId,appId,environment:'staging'};
  const jobs=new Map<string,Model['Operation']>();
  const points:Model['RestorePoint'][]=[];
  function save(id:string,pin:Model['Pin'],capturedAt:string,pending=false) {
    const evidence:Model['Observation'][]=[{observedAt:capturedAt,source:'provider',freshness:'current',
      result:pending?'pending':'verified',reference:'PostgreSQL · workbench-staging'}];
    const job:Model['Operation']={id,action:'create_checkpoint',scope,state:pending?'verifying':'succeeded',createdAt:capturedAt,
      evidence,blockers:[],link:{rel:'operation',href:installation.origin+'/dashboard/operations/'+id}};
    jobs.set(id,job);
    points.unshift({id,scope,status:pending?'pending':'verified',capturedAt,pin,evidence,schemaVersion:'4'});
    return job;
  }
  const pin=(version:string,char:string):Model['Pin']=>({kind:'release',releaseId:version,digest:'sha256:'+char.repeat(64),
    recipeDigest:'sha256:'+'f'.repeat(64)});
  save('previous',pin('0.3.8','8'),'2026-12-23T14:41:00Z');
  save('latest',pin('0.3.9','9'),'2026-12-25T14:41:00Z');
  if (scenario.startsWith('checkpoint-')) save('checkpoint-workbench-staging',pin('0.3.9','9'),time,scenario==='checkpoint-verifying');
  return {jobs,points,save};
}

// The provider's later environment snapshot reports the stopped workload.
// Keep the signed operation and both storage observations in the job history.
export function refreshStoppedSummary(w:World) {
  const change=w.change;
  const job=change?.operation;
  if (w.scenario!=='stop-verified' || !change || !job || job.state!=='succeeded' ||
      job.action!=='stop_keep_data' || job.scope.teamId!==teamId || job.scope.appId!==appId ||
      job.scope.environment!=='staging' || job.scope.installationId!==w.installation.id ||
      change.approval?.digest!==change.plan.digest || change.environment.state!=='stopped' ||
      !isDeepStrictEqual(change.environment.applied,workbenchPin()) ||
      !isDeepStrictEqual(change.environment.evidence,job.evidence) ||
      !job.evidence.some(e=>e.link?.rel==='retained-lifecycle' && e.reference==='87f6a3fc-e332-4dd4-a094-128482dcf067') ||
      !job.evidence.some(e=>e.link?.rel==='retained-volume' && e.reference==='PostgreSQL · workbench-staging')) return false;
  change.environment.evidence=[{source:'provider',observedAt:'2026-12-26T15:30:00Z',
    result:'verified',freshness:'current',reference:'Staging workloads stopped'}];
  return true;
}

export function advanceCheckpoint(w:World,id:string) {
  const job=w.backups.jobs.get(id);
  if (job?.state!=='verifying') return;
  job.state='succeeded';
  job.evidence[0]!.result='verified';
  w.backups.points.find(p=>p.id===id)!.status='verified';
}

export function recoveryOperation(w:World,operation:string,path:Record<string,string>,body:Record<string,string>,
  current:Model['Environment']|undefined) {
  const {points,save}=w.backups;
  const owner=w.teams.find(t=>t.id===teamId)?.role==='owner';
  if (operation==='getBackupStatus') {
    if (path.teamId!==teamId || !owner) return denied;
    return ok({policy:{enabled:true,cadenceMinutes:1440,retentionDays:14,coverage:[appId]},coverage:[appId],gaps:[],
      lastVerifiedAt:points.find(p=>p.status==='verified')!.capturedAt});
  }
  const workbench=path.appId===appId && path.environment==='staging';
  if (operation==='listRestorePoints') return ok({items:workbench && owner ? points : []});
  if (!current || path.teamId!==teamId) return;
  if (operation==='getHostingMappings') return ok({revision:'current',mappings:{definitionDigest:'sha256:'+'f'.repeat(64),services:[]},issues:[]});
  const previous=points.find(p=>p.id===(path.restorePointId??body.restorePointId));
  if (operation==='getRestorePoint') return workbench && owner ? ok(previous) : missing;
  if (!['planEnvironmentChange','requestCheckpoint','planAppHandover'].includes(operation)) return;
  if (!owner) return denied;
  const pin=current.applied;
  if (!pin) return missing;
  if (operation==='requestCheckpoint') {
    if (!workbench || current.state==='stopped') return missing;
    const initial='checkpoint-workbench-staging';
    const id=w.backups.jobs.has(initial)?'checkpoint-'+w.revision:initial;
    return ok(save(id,pin,time,true),202);
  }
  if (body.expectedAppliedDigest!==pin.digest) return problem(409,'The applied release changed. Review the current environment.');
  const action=operation==='planAppHandover'?'handover_app':body.action;
  const key=action==='rollback_images'?'rollback':action==='stop_keep_data'?'stop-workloads':action==='resume'?'resume-workloads':
    action==='restore'?'restore':action==='handover_app'?'handover':action==='promote_release'?'promotion':action==='redeploy'?'cold-redeploy':undefined;
  if (!key) return;
  const firstPull=key==='cold-redeploy' && w.change?.plan.action==='redeploy'?w.change:undefined;
  if (firstPull && (firstPull.plan.id!=='redeploy-studio-web-staging' || firstPull.operation?.state!=='succeeded' ||
      firstPull.operation.id!==firstPull.plan.id || firstPull.approval?.digest!==firstPull.plan.digest ||
      firstPull.environment.applied?.digest!==pin.digest || w.pastPromotions.has(firstPull.plan.id) ||
      w.deployments.entries.some(e=>e.id===firstPull.plan.id)))
    return problem(409,'Inspect the current deployment before requesting another pull.');
  const change=changeFor(firstPull?'repeat-pull':key==='cold-redeploy' && w.studioImageMissing?'cold-redeploy-blocked':key,w.installation,time)!;
  const plan=change.plan;
  if (plan.scope.appId!==path.appId || plan.scope.environment!==path.environment) return missing;
  if (firstPull) {
    if (!isDeepStrictEqual(plan.scope,firstPull.plan.scope)) return missing;
    w.pastPromotions.set(firstPull.plan.id,firstPull);
    w.deployments.entries.unshift(history([],firstPull,teamId)[0]!);
  }
  plan.expected=pin;
  if (action==='rollback_images') {
    const row=w.deployments.entries.find(d=>d.scope.appId===path.appId && d.scope.environment===path.environment && d.id===body.previousDeploymentId);
    if (!row?.applied || row.applied.digest===pin.digest) return missing;
    plan.proposed=row.applied;
  } else if (action==='restore') {
    if (!previous?.pin || previous.status!=='verified') return missing;
    plan.proposed=previous.pin;
    plan.evidence![0]!.link!.href=plan.evidence![0]!.link!.href.replace('point=previous','point='+previous.id);
  } else if (action==='handover_app') {
    if (!w.members.get(teamId)?.some(m=>m.id===body.recipientId) || (body.restorePointId && previous?.status!=='verified')) return missing;
    plan.handover={recipientId:body.recipientId!,destination:body.destination!,
      source:{kind:'release',platformId:'workbench',releaseId:pin.releaseId!,version:pin.releaseId!},
      images:[{service:'web',digest:pin.digest}],...(previous && {restorePointId:previous.id,cutoff:previous.capturedAt})};
  } else if (action==='promote_release') {
    const stage=w.deployments.entries.find(d=>d.scope.installationId===w.installation.id &&
      d.scope.teamId===teamId && d.scope.appId===path.appId && d.scope.environment==='staging' &&
      d.id===body.stagingDeploymentId);
    const applied=w.deployments.environments.get(path.appId!)?.find(e=>e.name==='staging')?.applied;
    if (!stage || stage.state!=='succeeded' || !stage.applied || stage.applied.kind!=='release' ||
        !stage.evidence.some(e=>e.source==='application' && e.result==='verified' && e.freshness==='current') ||
        stage.applied.digest!==applied?.digest || stage.applied.digest!==plan.proposed?.digest ||
        stage.applied.digest===pin.digest) return missing;
    plan.proposed=structuredClone(stage.applied);
    const previous=w.change;
    if (previous) {
      if (previous.plan.action!=='promote_release' || previous.plan.scope.appId!==path.appId ||
          (!previous.plan.blockers.length && previous.operation?.state!=='cancelled'))
        return problem(409,'Review the pending promotion first.');
      w.pastPromotions.set(previous.plan.id,previous);
      plan.id+='-review-'+(w.pastPromotions.size+1);
      plan.digest='sha256:'+String(w.pastPromotions.size).padStart(64,'0');
    }
    if (w.promotionRace) {
      plan.blockers=changeFor('promotion-stale',w.installation,time)!.plan.blockers;
      current.applied=current.desired=changedProductionPin();
      w.promotionRace=false;
    }
  } else plan.proposed=pin;
  change.environment=structuredClone(current);
  w.change=change;
  return ok(plan,201);
}

export function loseStudioImage(w:World) {
  const app='product-engineering-studio-web';
  const applied=w.deployments.environments.get(app)?.find(e=>e.name==='staging')?.applied;
  const row=w.deployments.entries.find(e=>e.id==='786bb67b-d5fd-4cce-ab06-129924ff26dd');
  if (w.scenario!=='source-applied' || w.installation.role!=='spoke' || w.change || w.studioImageMissing ||
      w.teams.find(t=>t.id===teamId)?.role!=='owner' || row?.scope.appId!==app || row.scope.environment!=='staging' ||
      row.state!=='succeeded' || !isDeepStrictEqual(row.applied,applied) || applied?.sourceCommit!=='9c1f4c2' ||
      applied.digest!=='sha256:'+'a'.repeat(64) || applied.images?.[0]?.digest!==applied.digest) return false;
  w.studioImageMissing=true;
  return true;
}
