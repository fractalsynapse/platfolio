import { createHash } from 'node:crypto';
import type { Model } from '../../nav/src/server/contracts.ts';
import { decisions, decisionScenarios } from '../scenarios/decisions.ts';
import { handoverDetails, publication } from './projections.ts';
import type { Change } from './lifecycle.ts';

export type DecisionSeed = SubmittedDecision | typeof decisionScenarios[keyof typeof decisionScenarios];
const apps = {web:'studio-web',field:'field-notes',studio:'studio-workbench',wb:'workbench',identity:'shared-identity'};
const statuses = ['waiting','applying','verifying','succeeded','failed','uncertain'] as const;
export function decisionFor(key:string, installation:Model['Installation'], time:string): Change | undefined {
  const scheduled=key==='commerce-development-scheduled-review';
  if (scheduled) key='review-change-development-capacity';
  const harbor=key==='commerce-development-credits-resume';
  if (harbor) key='review-resume-development-renewal';
  if (!Object.hasOwn(decisionScenarios,key)) return;
  const seed = decisionScenarios[key as keyof typeof decisionScenarios];
  const {id,phase,note} = seed;
  const {action,changes,place,target} = decisions[id];
  const teamId = harbor?'harbor-studio':installation.role==='hub'?'fractalsynapse':'product-engineering';
  const scope:Model['Scope'] = {installationId:installation.id,teamId};
  if (place!=='hub' && place!=='spoke') {
    scope.appId = teamId+'-'+apps[place];
    scope.environment = target.includes('Staging') || place==='web' ? 'staging' : 'production';
  }
  if (place==='hub' && target.startsWith('Studio Sandbox')) scope.spokeId='studio-sandbox';
  if (id==='update-studio-sandbox-from-spoke') {
    scope.spokeId='studio-sandbox';
    scope.environment='production';
  }
  const digest = 'sha256:'+createHash('sha256').update(JSON.stringify([id,scope,changes])).digest('hex');
  const plan:Model['Plan'] = { id,digest,scope,action,changes:[...changes],approval:'human',expiresAt:'2099-01-01T00:00:00Z',
    blockers:phase==='blocked'?[{code:'precondition_failed',message:note}]:[] };
  if (seed===decisionScenarios['review-deploy-workbench-staging-041-resumed'])
    recordReconnect(plan,time);
  if (action==='publish_release') plan.publication=publication(id,changes);
  if (action==='remove_private_workspace') plan.targetConnection='railway';
  if (action==='handover_app') plan.handover=handoverDetails(key,time);
  if (action==='marketplace_listing_visibility' || action==='marketplace_buyer_coverage') {
    plan.evidence=[{source:'platfolio',reference:target,observedAt:time,freshness:'current',
      link:{rel:'publishing',href:installation.origin+'/dashboard/teams/'+teamId+'/publishing/field-notes'}}];
  }
  const change:Change = {plan,time,origin:installation.origin,decision:seed,
    environment:{name:scope.environment ?? 'production',state:'healthy',evidence:[]}};
  if (scheduled) {
    change.plan.changes=['50 paid credits next month · $25.00','Current credits remain available until 2027-01-01.'];
    change.plan.digest='sha256:'+createHash('sha256').update(JSON.stringify([id,scope,plan.changes])).digest('hex');
  }
  const state = statuses.find(status=>status===phase);
  if (state || phase==='approved') change.approval={id:'approval-'+id,digest,planId:id,expiresAt:plan.expiresAt};
  if (state) recordDecision(change,seed,state,note);
  return change;
}

export function recordDecision(change:Change, seed:DecisionSeed, state:Model['OperationState'], note='') {
  const {plan,time,origin} = change;
  const {id,action,scope} = plan;
  const {target,changes,proof} = "record" in seed ? seed.record : decisions[seed.id];
  if (state==='waiting' && seed.phase==='review') {
    if (id==='prepare-studio-web-review-ci') note=decisionScenarios['job-prepare-studio-web-repository-waiting-for-pr'].note;
    if (id==='publish-field-notes-020') note=decisionScenarios['job-publish-field-notes-020'].note;
  }
  // Provider verification is complete, but local access still needs an owner.
  const ownerCheck = state==='verifying' && seed===decisionScenarios['job-update-studio-sandbox-from-spoke-verify-local'];
  const succeeded = state==='succeeded';
  if (succeeded && 'record' in seed && seed.applicationReceipt) note=seed.applicationReceipt;
  const failed = state==='failed' || state==='uncertain';
  const received = state!=='queued' && state!=='cancelled';
  const evidence:Model['Observation'][] = [];
  function observe(source:Model['Observation']['source'], reference:string, result:Model['Observation']['result']) {
    evidence.push({source,reference,result:result!,observedAt:time,freshness:'current'});
  }
  observe('platfolio',(change.summary ?? target)+' · '+(id.startsWith('mcp-')?'Deployment assistant · GR-061':'Recorded scope'),'verified');
  if (received) {
    observe('provider',plan.changes[0] ?? changes[0],state==='applying'?'pending':'verified');
    observe('platfolio',plan.changes[1] ?? changes[1],succeeded || (state==='verifying' && !ownerCheck)?'verified':'pending');
    observe('application',!failed && note || (change.summary && !('record' in seed) ? 'Confirmed · '+change.summary : proof),succeeded?'verified':state==='failed'?'failed':state==='uncertain'?'unknown':'pending');
  }
  const operationId='record' in seed ? seed.operationId ?? id : id;
  const operation:Model['Operation'] = {id:operationId,scope,state,planId:id,action,createdAt:time,evidence,
    blockers:failed ? [{code:'precondition_failed',message:note}] : [],
    retryable:failed || state==='waiting' || ownerCheck,cancellable:state==='queued',
    link:{rel:'operation',href:origin+'/dashboard/operations/'+operationId}};
  if (plan.firstAdministratorRequested) operation.firstAdministrator=succeeded?'sent':'pending';
  const dedicatedRemoval = id === 'remove-field-notes-project';
  if (dedicatedRemoval || id === 'remove-workbench-staging' && state === 'uncertain') {
    const confirmedAt = change.operation?.railwayAppRemoval?.project?.confirmedAt ?? (succeeded ? time : undefined);
    operation.railwayAppRemoval = {
      disksHeldForDeletion: state === 'uncertain' ? 1 : 0,
      ...(dedicatedRemoval ? { project: { name: 'field-notes',
        ...(confirmedAt ? { confirmedAt } : {}) } } : {}),
    };
    if (state === 'uncertain') {
      operation.blockers = [{ code: 'provider_unavailable', message: 'Railway is still removing the reviewed services or disks.' }];
      observe('provider', 'Remaining workloads 1 · Remaining volumes 0 · Volumes pending deletion 1', 'pending');
    }
  }
  if (plan.evidence) evidence.push(...plan.evidence);
  if (id==='update-studio-sandbox-from-spoke') {
    operation.cancellable=false;
    if (state==='waiting' && seed === decisionScenarios['job-update-studio-sandbox-from-spoke-reauthorize']) {
      operation.workspaceUpdate={phase:'awaiting_railway',reconnectRailway:{
        rel:'reconnect_railway',href:'https://hub.example/dashboard/changes/'+id}};
    } else if (state==='waiting' || ownerCheck) {
      operation.state='verifying';
      operation.workspaceUpdate={phase:'awaiting_owner_check'};
    } else if (succeeded) {
      operation.workspaceUpdate={phase:'verified'};
      operation.observed={kind:'source',digest:plan.digest,composeDigest:plan.digest,sourceCommit:'b'.repeat(40),sourceTag:'0.1.3'};
    } else operation.workspaceUpdate={phase:failed?'needs_attention':'applying'};
  }
  if ('record' in seed) seed.onState?.(state);
  if (succeeded && change.operation?.state!=="succeeded" && "record" in seed) seed.complete();
  change.operation=operation;
  return operation;
}

// A form submission carries its own review details and continuation. Apply the
// linked record update once, only when the simulated operation verifies.
export interface SubmittedDecision {
  id:string;
  phase:'review';
  note:'';
  record:{target:string;submit:string;proof:string;changes:[string,string]};
  back:string;
  operationId?:string;
  applicationReceipt?:string;
  current?:()=>boolean;
  onState?:(state:Model['OperationState'])=>void;
  complete:()=>void;
}
export function submittedDecision(installation:Model['Installation'],time:string,
  options:Pick<SubmittedDecision,'id'|'operationId'|'record'|'back'|'applicationReceipt'|'current'|'onState'|'complete'> & {scope:Model['Scope']; action:string; blocker?:string}):Change {
  const {id,scope,record,action,blocker}=options;
  const digest='sha256:'+createHash('sha256').update(JSON.stringify([id,scope,action,record])).digest('hex');
  return {plan:{id,scope,action,digest,changes:record.changes,approval:'human',expiresAt:'2099-01-01T00:00:00Z',
    blockers:blocker?[{code:'precondition_failed',message:blocker}]:[]},
    decision:{...options,phase:'review',note:''},summary:record.target,time,origin:installation.origin,
    environment:{name:scope.environment??'production',state:'healthy',evidence:[]}};
}

// Events represent observations by the service between two human reads.
// They cannot approve, submit, switch owners, or move the browser.
export const identityBlocker='Shared Identity is unavailable. Check the existing identity connection before resuming.';
export const reviewObservations = {
  'resume-blocked':'identity-reconnected',
  'review-activate-field-notes-021-blocked':'seller-verified',
  'review-deploy-workbench-staging-041-railway-expired':'original-project-reconnected',
  'review-export-workbench-staging-backup-unverified':'backup-verified',
  'review-mcp-redeploy-studio-web-staging-stale':'current-pin-replanned',
  'review-merge-dns-proposals-changed':'supporters-recounted',
  'review-remove-studio-sandbox-reauthorize':'project-access-restored',
  'review-remove-workbench-staging-blocked':'replacement-verified',
  'review-restore-studio-workspace-blocked':'isolated-target-verified',
  'review-retire-northline-identity-blocked':'consumer-migrated',
  'review-update-studio-sandbox-from-spoke-reauthorize':'hub-consent-restored',
  'review-update-studio-sandbox-from-spoke-stale':'local-version-reconciled',
  'review-update-studio-sandbox-reauthorize':'hub-consent-restored',
  'review-update-studio-sandbox-stale':'local-version-reconciled',
} as const satisfies Partial<Record<keyof typeof decisionScenarios|'resume-blocked',string>>;

export function observeReview(world:import('../entities/world.ts').World,event:string) {
  const {change,scenario}=world;
  if (!Object.hasOwn(reviewObservations,scenario) || !change || change.approval || change.operation) return false;
  const key=scenario as keyof typeof reviewObservations;
  const {plan,decision}=change;
  if (key==='resume-blocked') {
    const scope=plan.scope;
    if (event!==reviewObservations[key] || decision || plan.action!=='resume' ||
        plan.id!=='resume-workbench-staging' || world.installation.role!=='spoke' ||
        scope.installationId!==world.installation.id || scope.teamId!=='product-engineering' ||
        scope.appId!=='product-engineering-workbench' || scope.environment!=='staging' ||
        change.environment.state!=='stopped' || !plan.expected?.digest ||
        change.environment.applied?.digest!==plan.expected.digest ||
        plan.proposed?.digest!==plan.expected.digest ||
        plan.blockers.length!==1 || plan.blockers[0]?.code!=='precondition_failed' ||
        plan.blockers[0]?.message!==identityBlocker) return false;
    plan.blockers=[];
    return true;
  }
  const seed=decisionScenarios[key];
  if (reviewObservations[key]!==event || !decision || decision.phase!=='blocked' ||
      decision.id!==seed.id || plan.id!==seed.id || plan.action!==decisions[seed.id].action ||
      plan.blockers.length!==1 || plan.blockers[0]?.code!=='precondition_failed' ||
      plan.blockers[0]?.message!==seed.note || !seed.note) return false;
  if (event==='project-access-restored') {
    const connection=world.access.byTeam.get(plan.scope.teamId!)?.find(c=>c.id==='railway');
    if (!connection || connection.status!=='expired' || connection.teamId!==plan.scope.teamId ||
        !connection.evidence || connection.evidence.result!=='failed') return false;
    connection.status='verified';
    connection.evidence.result='verified';
  }
  if (event==='original-project-reconnected') recordReconnect(plan,change.time);
  plan.blockers=[];
  change.decision=event==='original-project-reconnected'
    ? decisionScenarios['review-deploy-workbench-staging-041-resumed']
    : {...seed,phase:'review',note:''};
  return true;
}

function recordReconnect(plan:Model['Plan'],observedAt:string) {
  plan.evidence=[...(plan.evidence??[]),{
    source:'provider',result:'verified',freshness:'current',observedAt,
    reference:decisionScenarios['review-deploy-workbench-staging-041-resumed'].note,
  }];
}
