import {isDeepStrictEqual} from 'node:util';
import { outcomes } from '../../../packages/ui/src/content/outcomes.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { World } from '../entities/world.ts';
import { ok,empty,denied,missing,problem } from './response.ts';

const time='2026-12-26T15:24:00Z';
const dns='0e256f54-b389-47fe-8920-9ceff2171001';
const thanks='0e256f54-b389-47fe-8920-9ceff2171002';
const reviewId='review-dns';
const stale=problem(412,'This item changed. Review the current version.');
function observation(reference:string,link?:Model['Link']): Model['Observation'] {
  return {reference,source:'platfolio',observedAt:time,result:'verified',freshness:'current',...(link && {link})};
}

function workerStatus(mode:string) {
  const agent:Model['AgentStatus']={
    state:['expired','authorize','worker','enable'].includes(mode)?'awaiting_auth':mode==='denied'?'failed':mode==='running'?'busy':'ready',
    config:{enabled:mode!=='enable',revision:1,persona:'Triage incoming support reports.',objectives:['Clarify reports before proposing changes.'],
      measures:['Reports awaiting clarification'],constraints:['No publication or deployment'],allowedActions:['readSupportIntake','writeSupportDraft'],
      maxConcurrent:1,cadenceMinutes:15,
      yaml:['persona: Support triage','cadenceMinutes: 15','maxConcurrent: 1','allowedActions:','  - readSupportIntake','  - writeSupportDraft',
        'constraints:','  - Never publish a proposal','  - Keep private reports internal'].join('\n')},
    tools:['readSupportIntake','writeSupportDraft'],active:mode==='running'?1:0,queued:2,lastObservedAt:time,
  };
  const runs:Record<string,string>={
    expired:'Authorization expired · Reconnect the worker account to resume triage.',
    enable:'Support automation is disabled. Connect the worker before enabling triage.',
    issue:'Issue draft · Preserve verified DNS while refreshing. Reproduce by reopening Domains.',
    pull:'Pull request draft · Retain the verified status and check the stale response.',
    running:'Run 1047 · Inspecting the latest DNS report',templates:'Draft templates · Issue and pull request pending review',
    run:'Run 1047 · Draft dp-014 ready for review',denied:'Declined · No report data was shared.',
    tool:'Awaiting approval · Read report 1047 only',allowed:'Approved · Read report 1047 only',
    'worker-review':'Review the worker account · Read intake and prepare drafts only',
    'worker-ok':'Worker connected · Draft preparation verified',
  };
  if (mode==='reconnected') agent.sources=[runs.expired!];
  if (runs[mode]) agent.sources=[runs[mode]!];
  if (mode==='denied'||mode==='tool') agent.tools=[];
  if (mode==='allowed') agent.tools=['readSupportIntake'];
  return agent;
}

export const workerEvents={
  'configuration':['age','configure','Inspect the current worker configuration'],
  'credentials-needed':['age','worker','Inspect a project awaiting its worker account'],
  'token-expired':['age','expired','Inspect the expired worker authorization'],
  'disabled':['age','enable','Inspect blocked triage before automation is enabled'],
  'account-review':['age','worker-review','Review the connected worker scope'],
  'draft-permission-verified':['worker-review','worker-ok','Verify the connected worker can prepare drafts'],
  'claimed-1047':['age','running','Observe the worker inspecting report 1047'],
  'prepared-014':['running','run','Read the draft receipt for run 1047'],
  'templates-ready':['run','templates','Inspect the issue and pull request templates'],
  'issue-preview':['templates','issue','Inspect the unsubmitted DNS issue'],
  'pull-preview':['templates','pull','Inspect the unsubmitted DNS pull request'],
  'requested-read':['age','tool','Inspect the pending request to read report 1047'],
  'declined-read':['tool','denied','Verify denial without sharing report data'],
  'approved-read':['tool','allowed','Verify read access to report 1047 only'],
} as const;
export type WorkerEvent=keyof typeof workerEvents;

// Deliver the worker's observation for the same private support project.
// The reviewer never executes a tool or authorizes an external account.
export function observeWorker(w:World,event:WorkerEvent) {
  if (!Object.hasOwn(workerEvents,event)) return;
  const [from,to]=workerEvents[event];
  const {agent}=w.triage;
  if (w.scenario!=='triage-'+from || w.triage.mode!==from || w.triage.workerEvent ||
      w.installation.role!=='spoke' || w.installation.id!=='studio' || w.session.installationId!=='studio' ||
      !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner') || w.writes.size ||
      w.triage.authorizationPending || w.triage.queue[0]?.report.id!==dns ||
      !isDeepStrictEqual(agent,workerStatus(from))) return;
  const next=workerStatus(to);
  const observation=next.sources?.[0];
  if (next.config.enabled!==agent.config.enabled && event!=='disabled' ||
      !isDeepStrictEqual({...next.config,enabled:agent.config.enabled},agent.config) ||
      next.tools?.some(tool=>!agent.config.allowedActions.includes(tool))) return;
  w.triage.workerEvent=event;
  w.triage.agent=next;
  return [event,'studio','fractalsynapse','platfolio',dns,next.state,next.active,next.queued,observation??to,...next.tools??[]].join('|');
}

function dnsNote(redacted:boolean) {
  return redacted ? new File(['Redacted DNS report · preview.studio.example\nPrivate values removed.'],'redacted-dns-report.txt',{type:'text/plain'}) : new File(['Redacted DNS report · preview.studio.example'],'dns-check.txt',{type:'text/plain'});
}

export const supportVisits={
  fallback:['age','offline','Feedback','Refresh the inbox with the credit service offline'],
  technical:['age','technical','Technical review','Inspect the ranked technical queue from age ordering'],
  priority:['queue','priority','Technical review','Follow the boosted inbox to the priority review queue'],
  rank:['priority','ranked','Guide custom domain setup','Inspect the selected rank before drafting a decision'],
  boost:['queue','boosted','DNS verification status disappears after I reopen Domains','Prepare a substantive reply to the boosted report'],
  redacted:['queue','attachment','DNS verification status disappears after I reopen Domains','Inspect the redacted report attachment'],
  text:['queue','text','DNS verification status disappears after I reopen Domains','Inspect the reporter’s DNS check attachment'],
} as const;
export type SupportVisit=keyof typeof supportVisits;
export function inspectQueue(w:World,event:SupportVisit) {
  if (!Object.hasOwn(supportVisits,event)) return;
  const [from]=supportVisits[event];
  const {queue,reviews}=w.triage;
  const item=queue[0];
  const reason=from==='age'?'age':'team_boost';
  if (w.scenario!=='triage-'+from || w.triage.queueVisit || w.installation.role!=='spoke' ||
      w.session.installationId!=='studio' || w.installation.id!=='studio' || w.writes.size ||
      !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner') ||
      queue.length!==2 || queue[1]?.report.id!==thanks || item?.report.id!==dns || item.report.attachments ||
      item.report.status!=='received' || item.priority?.reason!==reason ||
      reviews[0]?.rank!==1 || reviews[0].id!==reviewId || reviews[0].state!=='ready' ||
      reviews[0].publicProposalId!=='guided-custom-domains' || reviews[1]?.rank!==2) return;
  if (event==='fallback') item.priority.reason='priority_unavailable';
  if (event==='redacted' || event==='text') {
    const file=dnsNote(event==='redacted');
    item.report.attachments=[{id:'note',mediaType:file.type,name:file.name,sizeBytes:file.size}];
    w.triage.file=file;
  }
  w.triage.queueVisit=event;
  return [reason,event,dns,item.report.attachments?.[0]?.name??reviewId].join('|');
}

export function triage(scenario:string,origin:string,draft:Model['ProposalDraft']) {
  const mode=scenario.replace(/^triage-/,'');
  const queue:Model['TriageReport'][]=[];
  const context={origin,path:'/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains'};
  const report:Model['Feedback']={id:dns,kind:'issue',status:mode==='waiting'?'clarification_needed':'received',context,createdAt:time,
    message:'DNS verification status disappears after I reopen Domains'};
  const file=dnsNote(mode==='attachment');
  if (mode==='text'||mode==='attachment') report.attachments=[{id:'note',mediaType:file.type,name:file.name,sizeBytes:file.size}];
  queue.push({report,priority:{severity:'normal',reason:mode==='offline'?'priority_unavailable':mode==='age'?'age':'team_boost',readySince:time,observedAt:time}});
  queue.push({report:{id:thanks,kind:'other',status:mode==='acknowledged'?'closed':'received',context,createdAt:time,message:'Thanks for the improved setup email'}});
  const messages:Model['ThreadMessage'][]=[{id:'first-note',authorKind:'reporter',createdAt:time,message:'The DNS record remains valid but the verified status disappears after reloading.'}];
  if (mode==='waiting') messages.push({id:'reply-1',authorKind:'maintainer',createdAt:time,message:'Does this also happen when you reopen the details without refreshing?'});
  const agent=workerStatus(mode);
  if (mode==='compare') draft.content.duplicateOf='guided-custom-domains';
  if (mode==='distinct') {draft.content.title='Warn before a DNS record expires';draft.content.outcome='Send a notification to the current domain owner.';}
  if (scenario.startsWith('triage-')) draft.content.feedbackIds=[dns];
  const state:Model['ReviewItem']['state']=['accepted','link'].includes(mode)?'accepted':
    ['released','delivery'].includes(mode)?'delivered':['implementing','returned'].includes(mode)?'implementing':
    ['return','revised','first','candidate'].includes(mode)?'staging':['open','risks','overlap'].includes(mode)?'under_review':'ready';
  const stage=observation(mode==='revised'?'Revised candidate 2 passed staging checks.':'Candidate 1 · DNS status verified on staging.',
    {rel:'staging',href:origin+'/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging'});
  const release=observation('Version 0.2.1 · Delivery verified and reporters notified.',{rel:'release',href:origin+'/marketplace/field-notes/releases/0.2.1'});
  const review:Model['ReviewItem']={id:reviewId,projectId:'platfolio',draftId:draft.id,publicProposalId:'guided-custom-domains',state,
    rank:1,rankObservedAt:time,evidence:[observation(mode==='overlap'?'Compare overlapping DNS proposals':mode==='returned'?'Guide custom domain setup · Returned for revision':'Guide custom domain setup'),
      ...(mode==='returned'?[stage,observation('Status resets when reopening Domains.')]:state==='staging'?[stage]:state==='delivered'?[stage,release]:[])]};
  const reviews:Model['ReviewItem'][]=[review,{id:'review-alerts',projectId:'platfolio',draftId:'dp-015',state:'ready',
    rank:2,rankObservedAt:time,evidence:[observation('Warn when DNS records change')]}];
  return {mode,agent,queueVisit:undefined as SupportVisit|undefined,workerEvent:undefined as WorkerEvent|undefined,authorizationPending:false,queue,messages,reviews,stage,release,file,approved:false,revisionResult:undefined as Model['Event']|undefined};
}
const supported=new Set(['listTriageReports','getTriageReport','listTriageMessages','sendClarification','triageFeedback',
  'getSupportAgent','configureSupportAgent','authorizeSupportAgent','disconnectSupportAgent','listReviewQueue','getReview','setTechnicalReview','trackProposalDelivery']);
export function supportConsent(w:World,submit=false) {
  if (w.installation.role!=='spoke' || w.session?.installationId!==w.installation.id ||
      !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner') ||
      !w.triage.authorizationPending || w.triage.agent.state!=='awaiting_auth') return false;
  if (submit) {
    w.triage.authorizationPending=false;
    w.triage.agent.state='ready';
  }
  return true;
}
export function triageOperation(w:World,op:string,path:Record<string,string>,body:Record<string,string>,request:Request) {
  if (!supported.has(op)) return;
  if (path.projectId!=='platfolio' || path.teamId!=='fractalsynapse' || w.installation.role!=='spoke') return missing;
  if (!w.teams.some(t=>t.id===path.teamId && t.role==='owner')) return denied;
  const state=w.triage;
  const {agent,queue,reviews,messages}=state;
  const entry=queue.find(row=>row.report.id===path.reportId);
  const review=reviews.find(row=>row.id===path.reviewId);
  const fresh=request.headers.get('If-Match')==='"'+w.revision+'"';
  switch(op) {
    case 'listTriageReports':return ok({items:queue});
    case 'getTriageReport':return entry?ok(entry):missing;
    case 'listTriageMessages':return entry?ok({items:entry.report.id===dns?messages:[]}):missing;
    case 'sendClarification': {
      if (!entry || entry.report.status==='closed') return missing;
      const note:Model['ThreadMessage']={id:'message-'+w.revision,authorKind:'maintainer',createdAt:time,message:body.message!};
      messages.push(note);
      entry.report.status=body.kind==='clarification'?'clarification_needed':'under_review';
      return ok(note,201);
    }
    case 'triageFeedback':
      if (!entry) return missing;
      if (body.decision==='mark_duplicate' && (!queue.some(row=>row.report.id===body.duplicateOf) || body.duplicateOf===path.reportId)) return problem(422,'Select another report.');
      entry.report.status=body.decision==='reopen'?'received':'closed';
      return ok(entry.report);
    case 'getSupportAgent':return ok(agent);
    case 'configureSupportAgent':
      if (!fresh || Number(body.revision)!==agent.config.revision) return stale;
      agent.config.yaml=body.yaml!;
      agent.config.revision++;
      return ok(agent);
    case 'authorizeSupportAgent':
      if (body.continuation!=='support-agent' || agent.state!=='awaiting_auth') return stale;
      state.authorizationPending=true;
      return ok({id:'worker',href:'https://auth.openai.com/example-only',userCode:'EXAMPLE-ONLY'});
    case 'disconnectSupportAgent':agent.state='awaiting_auth';return empty;
    case 'listReviewQueue':return ok({items:reviews});
    case 'getReview':return review?ok(review):missing;
    case 'setTechnicalReview':
      if (!review) return missing;
      if (!fresh) return stale;
      review.state=body.decision as Model['ReviewItem']['state'];
      review.evidence!.push(observation(body.rationale!));
      return review?ok(review):missing;
    case 'trackProposalDelivery': {
      if (!review) return missing;
      const action=body.state;
      if (action==='implementing' && review.state==='accepted' && body.pullRequest) {
        review.state='implementing';
        review.evidence!.push(observation('Implementation linked.'));
      } else if (action==='staging' && review.state==='implementing' && body.candidateDeploymentId) {
        const appId='product-engineering-studio-workbench';
        const active=w.deployments.environments.get(appId)?.find(e=>e.name==='staging');
        const candidate=w.deployments.entries.find(row=>row.id===body.candidateDeploymentId);
        if (review.id!==reviewId || !candidate || candidate.scope.installationId!==w.installation.id ||
            candidate.scope.teamId!=='product-engineering' || candidate.scope.appId!==appId ||
            !w.teams.some(t=>t.id===candidate.scope.teamId && t.role==='owner') ||
            candidate.scope.environment!=='staging' || candidate.state!=='succeeded' || !candidate.applied ||
            candidate.applied.digest!==active?.applied?.digest ||
            !candidate.evidence.some(e=>e.source==='application' && e.result==='verified' && e.freshness==='current'))
          return problem(409,'Verify the active staging deployment before continuing.');
        const revised=review.evidence!.some(item=>item.link?.rel==='staging');
        if (revised && candidate.applied.releaseId!=='0.4.1')
          return problem(409,'A returned candidate requires a new deployment.');
        review.state='staging';
        review.evidence![0]!.reference='Guide custom domain setup';
        const evidence=structuredClone(state.stage);
        if (revised) evidence.reference='Revised candidate 2 passed staging checks.';
        review.evidence!.splice(1,0,evidence);
        state.approved=false;
      } else if (action==='return_for_revision' && review.state==='staging' && body.reason) {
        review.state='implementing';
        review.evidence![0]!.reference='Guide custom domain setup · Returned for revision';
        review.evidence!.push(observation(body.reason));
        const teamId=path.teamId;
        const eventId='returned-'+review.id+'-'+w.revision;
        state.revisionResult={
          id:eventId,recordedAt:time,type:'action_completed',actor:w.session.subjectId,
          target:{teamId,installationId:w.installation.id},summary:outcomes.returned(body.reason),
          link:{rel:'result',href:w.installation.origin+'/dashboard/teams/fractalsynapse/support/platfolio/reviews/'+encodeURIComponent(review.id)},
          evidence:{source:'platfolio',result:'verified',freshness:'current',observedAt:time},
        };
        w.session.recentResult={teamId,eventId};
        state.approved=false;
      } else if (action==='approve_candidate' && review.state==='staging') {
        state.approved=true;
        const stage=review.evidence!.find(item=>item.link?.rel==='staging');
        if (stage) stage.reference='Candidate approved for release.';
      } else if (action==='delivered' && review.state==='staging' && state.approved && body.releaseId==='0.2.1' && body.listingId==='field-notes') {
        review.state='delivered';
        review.evidence!.push(state.release);
        queue[0]!.report.status='delivered';
      } else return problem(409,'Verify the current candidate and release before continuing.');
      return review?ok(review):missing;
    }
  }
}
