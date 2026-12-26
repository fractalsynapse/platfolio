import type { Model } from '../../nav/src/server/contracts.ts';

type Action = 'promote_release' | 'redeploy' | 'stop_keep_data' | 'resume';
type Stage = Model['OperationState'];
interface Seed { world:'spoke'; action:Action; id:string; state?:Stage; blocker?:string }
const promote = {world:'spoke', action:'promote_release', id:'promote-field-notes-022'} as const;
const resume = {world:'spoke', action:'resume', id:'resume-workbench-staging'} as const;
const redeploy = {world:'spoke', action:'redeploy', id:'redeploy-studio-web-staging'} as const;
export const lifecycle = {
  'promotion': promote,
  'promotion-stale': {...promote,blocker:'The production release changed from 0.2.1 to 0.2.3. Review the new production state.'},
  'promotion-queued': {...promote,state:'queued'},
  'promotion-applying': {...promote,state:'applying'},
  'promotion-uncertain': {...promote,state:'uncertain'},
  'promotion-cancelled': {...promote,state:'cancelled'},
  'promotion-verifying': {...promote,state:'verifying'},
  'cold-redeploy': redeploy,
  'redeploy-verified': {...redeploy,state:'succeeded'},
  'cold-redeploy-blocked': {...redeploy,blocker:'The exact retained image is unavailable. Restore a verified copy before redeploying.'},
  'cold-redeploy-verifying': {...redeploy,state:'verifying'},
  'stop-workloads': {world:'spoke',action:'stop_keep_data',id:'stop-workbench-staging'},
  'resume-workloads':resume,
  'resume-blocked':{...resume,blocker:'Shared Identity is unavailable. Check the existing identity connection before resuming.'},
  'resume-verifying':{...resume,state:'verifying'},
  'resume-sign-in':{...resume,state:'failed'},
  'resume-verified':{...resume,state:'succeeded'},
} as const satisfies Record<string,Seed>;

interface Change {
  plan:Model['Plan'];
  environment:Model['Environment'];
  approval?:Model['Approval'];
  operation?:Model['Operation'];
  origin:string;
  time:string;
}
const digest = (value:string) => 'sha256:'+value.repeat(64);
export function changeFor(key:string, installation:Model['Installation'], time:string):Change|undefined {
  if (!Object.hasOwn(lifecycle,key)) return;
  const seed:Seed = lifecycle[key as keyof typeof lifecycle];
  const {action,id,state,blocker} = seed;
  const promotion = action==='promote_release';
  const slug = promotion?'field-notes':action==='redeploy'?'studio-web':'workbench';
  const teamId = 'product-engineering';
  const scope = {installationId:installation.id,teamId,appId:teamId+'-'+slug,environment:promotion?'production':'staging'};
  const expected:Model['Pin'] = action==='redeploy' ? {kind:'source',composeDigest:digest('f'),sourceCommit:'9c1f4c2',sourceTag:'9c1f4c2',digest:digest('a')} :
    {kind:'release',recipeDigest:digest('e'),releaseId:promotion ? 'field-notes-0.2.1':'workbench-0.3.0',digest:digest('b')};
  const proposed:Model['Pin'] = promotion ? {kind:'release',recipeDigest:digest('e'),releaseId:'field-notes-0.2.2',digest:digest('c')} : expected;
  const changes = {
    promote_release:['Promote the exact Field Notes 0.2.2 image verified in staging.','Keep production configuration, bindings and storage.'],
    redeploy:['Pull the exact retained image again and restart Studio Web staging.','Keep the current variables, domains and storage.'],
    resume:['Start Workbench staging on the saved release.','Reconnect the original volume and verify shared sign-in.','PostgreSQL · workbench-staging'],
    stop_keep_data:['Stop Workbench staging workloads.','Keep the current release and attached volume.','PostgreSQL · workbench-staging'],
  };
  const plan:Model['Plan'] = {id,digest:digest('d'),scope,action,expected,proposed,approval:'human',
    expiresAt:'2099-01-01T00:00:00Z',blockers:blocker?[{code:'precondition_failed',message:blocker}]:[],changes:changes[action]};
  const change:Change = {plan, origin:installation.origin,time,environment:{name:scope.environment,
    state:action==='resume'?'stopped':'healthy',applied:expected,evidence:[]}};
  if (state) {
    approve(change);
    transition(change,state);
  }
  return change;
}
export function approve(change:Change) {
  const {id,digest,expiresAt} = change.plan;
  return change.approval ??= {id:'approval-'+id,planId:id,digest,expiresAt};
}
export function transition(change:Change,state:Stage) {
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
  if(state==='cancelled') evidence.splice(1);
  environment.state = verified ? action==='stop_keep_data'?'stopped':'healthy'
    : state==='cancelled'?'healthy':message?'degraded':'applying';
  environment.evidence = evidence;
  if (verified && proposed) environment.applied = proposed;
  const operation:Model['Operation'] = {id,scope,action,state,planId:id,createdAt:time,evidence,
    ...(expected && {before:expected}),...(verified && proposed && {observed:proposed}),
    blockers:message?[{code:'precondition_failed',message}]:[],cancellable:state==='queued',retryable:!!message,
    link:{rel:'operation',href:origin+'/dashboard/operations/'+id}};
  change.operation = operation;
  return operation;
}
// Advance on a progress poll, never on an ordinary reload or a trace read.
export function tick(change:Change|undefined,id:string) {
  if(!change?.operation || change.operation.id!==id) return;
  const next:Partial<Record<Stage,Stage>> = {queued:'applying',applying:'verifying',verifying:'succeeded'};
  const state = next[change.operation.state];
  if (state) transition(change,state);
}
