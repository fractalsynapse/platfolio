import {workbenchPin} from '../entities/deployments.ts';
import { decisionScenarios } from '../scenarios/decisions.ts';
import { identityBlocker, decisionFor, recordDecision, type DecisionSeed } from './decisions.ts';
import type { Model } from '../../nav/src/server/contracts.ts';

type Action = 'rollback_images' | 'restore' | 'handover_app' | 'promote_release' | 'redeploy' | 'stop_keep_data' | 'resume';
type Stage = Model['OperationState'];
interface Seed { world:'spoke'; action:Action; id:string; state?:Stage; blocker?:string }
const promote = {world:'spoke', action:'promote_release', id:'promote-field-notes-022'} as const;
const resume = {world:'spoke', action:'resume', id:'resume-workbench-staging'} as const;
const redeploy = {world:'spoke', action:'redeploy', id:'redeploy-studio-web-staging'} as const;
const rollback = {world:'spoke',action:'rollback_images',id:'rollback-field-notes-021'} as const;
const restore = {world:'spoke',action:'restore',id:'restore-previous-workbench-staging'} as const;
export const lifecycle = {
  rollback,
  'rollback-blocked':{...rollback,blocker:'The previous release cannot use the current database schema. Restore a compatible checkpoint instead.'},
  'rollback-verifying':{...rollback,state:'verifying'},
  'rollback-verified':{...rollback,state:'succeeded'},
  restore,
  'restore-waiting':{...restore,state:'waiting'},
  'restore-verifying':{...restore,state:'verifying'},
  'restore-verified':{...restore,state:'succeeded'},
  'stop-verified':{world:'spoke',action:'stop_keep_data',id:'stop-workbench-staging',state:'succeeded'},
  handover:{world:'spoke',action:'handover_app',id:'handover-workbench-staging'},
  'promotion': promote,
  'promotion-stale': {...promote,blocker:'The production release changed from 0.2.1 to 0.2.3. Review the new production state.'},
  'promotion-queued': {...promote,state:'queued'},
  'promotion-applying': {...promote,state:'applying'},
  'promotion-uncertain': {...promote,state:'uncertain'},
  'promotion-cancelled': {...promote,state:'cancelled'},
  'promotion-verifying': {...promote,state:'verifying'},
  'promotion-verified':{...promote,state:'succeeded'},
  'cold-redeploy': redeploy,
  'repeat-pull': {...redeploy,id:redeploy.id+'-2'},
  'redeploy-verified': {...redeploy,state:'succeeded'},
  'cold-redeploy-blocked': {...redeploy,blocker:'The exact retained image is unavailable. Restore a verified copy before redeploying.'},
  'cold-redeploy-verifying': {...redeploy,state:'verifying'},
  'stop-workloads': {world:'spoke',action:'stop_keep_data',id:'stop-workbench-staging'},
  'resume-workloads':resume,
  'resume-blocked':{...resume,blocker:identityBlocker},
  'resume-verifying':{...resume,state:'verifying'},
  'resume-sign-in':{...resume,state:'failed'},
  'resume-verified':{...resume,state:'succeeded'},
} as const satisfies Record<string,Seed>;

export interface Change {
  notified?:true;
  probeTimedOut?:true;
  inventoryUnavailable?:true;
  failCredentialCheck?:true;
  verification?: Model['AppHandoverVerification'];
  decision?: DecisionSeed;
  summary?: string;
  plan:Model['Plan'];
  environment:Model['Environment'];
  approval?:Model['Approval'];
  operation?:Model['Operation'];
  origin:string;
  time:string;
}
const digest = (value:string) => 'sha256:'+value.repeat(64);
export function changeFor(key:string, installation:Model['Installation'], time:string):Change|undefined {
  if (!Object.hasOwn(lifecycle,key)) return decisionFor(key,installation,time);
  const seed:Seed = lifecycle[key as keyof typeof lifecycle];
  const {action,id,state,blocker} = seed;
  const promotion = action==='promote_release';
  const fieldNotes = promotion || action==='rollback_images';
  const slug = fieldNotes?'field-notes':action==='redeploy'?'studio-web':'workbench';
  const teamId = 'product-engineering';
  const scope = {installationId:installation.id,teamId,appId:teamId+'-'+slug,environment:fieldNotes?'production':'staging'};
  const expected:Model['Pin'] = action==='redeploy' ? {kind:'source',composeDigest:digest('f'),sourceCommit:'9c1f4c2',sourceTag:'9c1f4c2',digest:digest('a')} :
    action==='stop_keep_data' || action==='resume' || action==='restore' ? workbenchPin() :
    {kind:'release',recipeDigest:digest('e'),releaseId:promotion ? 'field-notes-0.2.1':'workbench-0.3.0',digest:digest('b')};
  const proposed:Model['Pin'] = promotion ? {kind:'release',recipeDigest:digest('e'),releaseId:'field-notes-0.2.2',digest:digest('c')} : expected;
  if (action==='rollback_images') {
    Object.assign(expected,{releaseId:'0.2.2',digest:digest('c')});
  }
  const changes = {
    rollback_images:['Restore the verified Field Notes 0.2.1 images.','Keep current configuration, bindings and storage.'],
    restore:['Restore the verified Workbench staging data and image.','Check the saved data and application health.'],
    handover_app:['Prepare the release and verified data for the next operator.'],
    promote_release:['Promote the exact Field Notes 0.2.2 image verified in staging.','Keep production configuration, bindings and storage.'],
    redeploy:['Pull the exact retained image again and restart Studio Web staging.','Keep the current variables, domains and storage.'],
    resume:['Start Workbench staging on the saved release.','Reconnect the original volume and verify shared sign-in.','PostgreSQL · workbench-staging'],
    stop_keep_data:['Stop Workbench staging workloads.','Keep the current release and attached volume.','PostgreSQL · workbench-staging'],
  };
  const plan:Model['Plan'] = {id,digest:digest('d'),scope,action,expected,proposed,approval:'human',
    expiresAt:'2099-01-01T00:00:00Z',blockers:blocker?[{code:'precondition_failed',message:blocker}]:[],changes:changes[action]};
  const base=installation.origin+'/dashboard/teams/'+teamId+'/apps/'+slug+'/environments/'+scope.environment;
  if (key==='repeat-pull') {
    plan.digest=digest('e');
    plan.evidence=[{source:'provider',observedAt:time,result:'verified',freshness:'current',reference:redeploy.id}];
  }
  const observation = (rel:string,label:string,href:string): Model['Observation'] => ({
    source:'provider',observedAt:time,result:'verified',freshness:'current',link:{rel,label,href:base+href},
  });
  if (action==='rollback_images') {
    plan.proposed={...expected,releaseId:'0.2.1',digest:digest('b')};
    plan.evidence=[observation('current-deployment','0.2.2','/deployments/field-notes-022-production'),
      observation('rollback-target','0.2.1','/deployments/field-notes-021-production'),
      {source:'registry',observedAt:time,result:'verified',freshness:'current',reference:digest('b')}];
  }
  if (action==='restore') {
    plan.proposed={...expected,releaseId:'0.3.8',digest:digest('8')};
    plan.evidence=[observation('restore-point','Workbench staging','/lifecycle?point=previous'),
      observation('safety-checkpoint','Current release','/lifecycle?point=latest')];
  }
  const change:Change = {plan, origin:installation.origin,time,environment:{name:scope.environment,
    state:action==='resume'?'stopped':action==='rollback_images'?'degraded':'healthy',applied:expected,evidence:[]}};
  if (state) {
    approve(change);
    transition(change,state);
  }
  return change;
}
export function approve(change:Change) {
  const {id,digest,expiresAt} = change.plan;
  if (!change.approval && !change.plan.blockers.length && change.decision?.phase==='review' &&
      change.plan.id==='mcp-redeploy-studio-web-staging')
    change.decision=decisionScenarios['review-mcp-redeploy-studio-web-staging-approved'];
  return change.approval ??= {id:'approval-'+id,planId:id,digest,expiresAt};
}
export function transition(change:Change,state:Stage) {
  if (change.decision && change.plan.id==='mcp-redeploy-studio-web-staging') {
    const previous=change.operation?.state;
    const observation=state==='verifying' && previous==='applying' ? decisionScenarios['job-mcp-redeploy-studio-web-staging-verifying'] :
      state==='verifying' && previous==='failed' ? decisionScenarios['job-mcp-redeploy-studio-web-staging-retry'] :
      state==='succeeded' && previous==='verifying' ? decisionScenarios['job-mcp-redeploy-studio-web-staging-verified'] :
      state==='failed' && previous==='verifying' ? decisionScenarios['job-mcp-redeploy-studio-web-staging-blocked'] : undefined;
    if (observation) return recordDecision(change,change.decision,state,observation.note);
  }
  if (change.decision) return recordDecision(change,change.decision,state);
  const {plan,environment,origin,time} = change;
  const {id,scope,action,expected,proposed} = plan;
  const verified = state==='succeeded';
  const message = state==='uncertain' ? 'Railway has not confirmed the result. Reconcile the existing operation before continuing.'
    : state==='failed' ? 'The workloads are running. Verify application sign-in before marking the environment ready.' : '';
  const evidence:Model['Observation'][] = [
    {source:'platfolio',freshness:'current',observedAt:time,result:'verified',reference:'Approval recorded for '+id},
    {source:'provider',freshness:'current',observedAt:time,result:verified||state==='verifying'?'verified':state==='uncertain'?'unknown':'pending',
      reference:plan.changes[0]!},
    {source:'application',freshness:'current',observedAt:time,result:verified?'verified':state==='failed'?'failed':'pending',
      reference:action==='stop_keep_data'?'Storage retained':action==='resume'?'Shared sign-in and storage access':'Image digest and readiness checks'},
  ];
  if (verified && (action==='resume' || action==='stop_keep_data')) {
    evidence.push({source:'provider',observedAt:time,freshness:'current',result:'verified',
      reference:'87f6a3fc-e332-4dd4-a094-128482dcf067',link:{rel:'retained-lifecycle',href:origin+'/dashboard/operations/'+id}},
      {source:'provider',observedAt:time,freshness:'current',result:'verified',reference:'PostgreSQL · workbench-staging',
        link:{rel:'retained-volume',href:origin+'/dashboard/operations/'+id}});
  }
  if(state==='cancelled') evidence.splice(1);
  environment.state = verified ? action==='stop_keep_data'?'stopped':'healthy'
    : state==='cancelled'?'healthy':message?'degraded':'applying';
  environment.evidence = evidence;
  if (verified && proposed) environment.applied = proposed;
  const operation:Model['Operation'] = {id,scope,action,state,planId:id,createdAt:time,evidence,
    ...(expected && {before:expected}),...(verified && proposed && {observed:proposed}),
    blockers:message?[{code:'precondition_failed',message}]:[],cancellable:state==='queued',retryable:!!message,
    link:{rel:'operation',href:origin+'/dashboard/operations/'+id}};
  if (action==='restore' && state==='waiting') operation.blockers.push({code:'provider_authorization_required',message:'Approve the volume swap in Railway.'});
  change.operation = operation;
  return operation;
}
// Advance on a progress poll, never on an ordinary reload or a trace read.
export function expectCredentialFailure(change:Change|undefined) {
  if (!change || change.plan.id!=='managed-renew' || change.plan.action!=='redeploy' ||
      change.plan.scope.appId!=='product-engineering-research-library' ||
      change.plan.scope.environment!=='production' || !change.decision || change.operation ||
      change.approval || change.failCredentialCheck) return false;
  change.failCredentialCheck=true;
  return true;
}
export function approvedRemoval(change:Change) {
  const {plan,approval,operation}=change;
  return plan.id==='remove-studio-sandbox' && plan.action==='remove_private_workspace' &&
    plan.targetConnection==='railway' && plan.scope.spokeId==='studio-sandbox' &&
    plan.scope.teamId==='fractalsynapse' && !plan.blockers.length &&
    approval?.planId===plan.id && approval.digest===plan.digest &&
    operation?.id===plan.id && operation.planId===plan.id && operation.action===plan.action &&
    !operation.blockers.length;
}

export function tick(change:Change|undefined,id:string) {
  if(!change?.operation || change.operation.id!==id) return;
  if (id==='mcp-redeploy-studio-web-staging') {
    if (!authorizedRedeploy(change)) return;
    if (change.probeTimedOut && change.operation.state==='verifying') {
      delete change.probeTimedOut;
      transition(change,'failed');
      return;
    }
  }
  if (change.decision && change.operation.state==='waiting') return;
  // These two approvals authorize a handoff. Only the external publisher or
  // repository owner can complete it, regardless of how often the page polls.
  if (change.operation.state==='queued' && change.decision && change.decision.phase==='review' &&
      (id==='prepare-studio-web-review-ci' || id==='publish-field-notes-020')) {
    if (change.approval?.planId!==id || change.approval.digest!==change.plan.digest ||
        change.operation.planId!==id || change.plan.blockers.length) return;
    transition(change,'waiting');
    return;
  }
  if (id==='refund-pf-1048' && change.operation.state==='verifying' && change.decision &&
      change.plan.action==='review_seller_refund' && change.plan.id===id && change.plan.scope.teamId==='fractalsynapse' &&
      change.operation.planId===id && change.approval?.planId===id && change.approval.digest===change.plan.digest) {
    recordDecision(change,change.decision,'uncertain',decisionScenarios['job-refund-pf-1048'].note);
    return;
  }
  if (change.plan.id==='remove-studio-sandbox' && !approvedRemoval(change)) return;
  if (change.decision && change.operation.state==='verifying' && approvedRemoval(change)) {
    const unavailable=change.inventoryUnavailable;
    delete change.inventoryUnavailable;
    recordDecision(change,change.decision,unavailable?'uncertain':'succeeded',unavailable
      ? decisionScenarios['job-remove-studio-sandbox-inventory-unavailable'].note
      : decisionScenarios['job-remove-studio-sandbox-verified'].note);
    return;
  }
  if (change.failCredentialCheck && change.decision && change.operation.state==='verifying' &&
      change.plan.id==='managed-renew' && change.operation.planId===change.plan.id &&
      change.approval?.digest===change.plan.digest && change.approval.planId===change.plan.id) {
    delete change.failCredentialCheck;
    recordDecision(change,change.decision,'failed','Research Library could not verify the replacement TreeDX credential.');
    return;
  }
  const next:Partial<Record<Stage,Stage>> = {waiting:'verifying',queued:'applying',applying:'verifying',verifying:'succeeded'};
  const state = next[change.operation.state];
  if (state) transition(change,state);
}

// A worker observation can precede a manual status read. Only advance a
// previously approved operation by one step, using the normal poll model.
function authorizedRedeploy(change:Change) {
  const {plan,approval,operation}=change;
  return plan.id==='mcp-redeploy-studio-web-staging' && plan.action==='redeploy' &&
    plan.scope.appId==='product-engineering-studio-web' && plan.scope.environment==='staging' &&
    plan.scope.teamId==='product-engineering' && !plan.blockers.length &&
    approval?.planId===plan.id && approval.digest===plan.digest && operation?.id===plan.id &&
    operation.planId===plan.id && operation.action===plan.action && !operation.blockers.length;
}

export function progressObservation(change:Change|undefined, event:string) {
  if (event==='readiness-timeout') {
    if (!change || change.probeTimedOut || change.operation?.state!=='verifying' ||
        !authorizedRedeploy(change)) return false;
    change.probeTimedOut=true;
    return true;
  }
  if (event==='inventory-unavailable') {
    if (!change || change.inventoryUnavailable || change.operation?.state!=='applying' ||
        !change.decision || !approvedRemoval(change)) return false;
    change.inventoryUnavailable=true;
    return true;
  }
  if (event!=='rollback-verified') return promotionObservation(change,event);
  if (!change || change.plan.action!=='rollback_images' || change.plan.id!=='rollback-field-notes-021' ||
      change.operation?.state!=='verifying' || change.operation.planId!==change.plan.id ||
      change.approval?.planId!==change.plan.id || change.approval.digest!==change.plan.digest ||
      change.operation.blockers.length || change.plan.proposed?.releaseId!=='0.2.1') return false;
  tick(change,change.operation.id);
  return change.environment.applied?.digest===change.plan.proposed.digest;
}
export function promotionObservation(change:Change|undefined, event:string) {
  const job=change?.operation;
  if (!job || !change?.approval || change.plan.action!=='promote_release' ||
      change.approval.digest!==change.plan.digest || job.planId!==change.plan.id) return false;
  if (event==='uncertain' && job.state==='applying') {
    transition(change,'uncertain');
    return true;
  }
  if (!['queued:applying','applying:verifying','verifying:succeeded'].includes(job.state+':'+event)) return false;
  tick(change,job.id);
  return change.operation?.state===event;
}

export type ResumeObservation='identity-down'|'sign-in-failed';
export function observeResume(w:import('../entities/world.ts').World,event:ResumeObservation) {
  const c=w.change;
  const pin=workbenchPin();
  const matches=(p?:Model['Pin'])=>p?.kind==='release' && p.releaseId===pin.releaseId &&
    p.digest===pin.digest && p.recipeDigest===pin.recipeDigest;
  if (!c || c.plan.id!=='resume-workbench-staging' || c.plan.action!=='resume' || c.plan.blockers.length ||
      c.plan.scope.teamId!=='product-engineering' || c.plan.scope.appId!=='product-engineering-workbench' ||
      c.plan.scope.environment!=='staging' || c.plan.scope.installationId!=='studio' ||
      w.session.installationId!==w.installation.id || w.installation.id!=='studio' ||
      !w.teams.some(t=>t.id===c.plan.scope.teamId && t.role==='owner') ||
      !matches(c.plan.expected) || !matches(c.plan.proposed) || !matches(c.environment.applied) ||
      !c.plan.changes.includes('PostgreSQL · workbench-staging')) return false;
  if (event==='identity-down') {
    if (w.scenario!=='resume-workloads' || c.operation || c.approval || c.environment.state!=='stopped') return false;
    c.plan.blockers.push({code:'precondition_failed',message:identityBlocker});
    return true;
  }
  if (event!=='sign-in-failed' || w.scenario!=='resume-verifying' ||
      c.approval?.digest!==c.plan.digest || c.approval.planId!==c.plan.id ||
      c.operation?.id!==c.plan.id || c.operation.planId!==c.plan.id || c.operation.state!=='verifying' ||
      c.operation.blockers.length || !matches(c.operation.before)) return false;
  transition(c,'failed');
  return true;
}
