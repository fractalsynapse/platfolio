import {respondedAt,responseMessage} from './report-settlement.ts';
import {readFileSync} from 'node:fs';
import {designRoot} from '../../viewer/catalog/index.ts';
import { createHash } from 'node:crypto';
import type { World } from '../entities/world.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import { ok,missing,problem,denied } from './response.ts';

const time='2026-12-26T15:24:00Z';
const expiresAt='2027-01-01T00:00:00Z';
const subject='DNS verification status disappears after I reopen Domains';
const proposal='guided-custom-domains';
const periodId='december-2026';
const reservation=(state:Model['CreditReservation']['state'],credits:number):Model['CreditReservation']=>({
  id:'reservation-dns',periodId,credits,activeCredits:['reserved','converted','support_used'].includes(state)?credits:0,state,
  revision:1,reservedAt:time,observedAt:time,...(state==='converted' && {proposalId:proposal}),
});
type Intent={id:string;reportId:string;credits:number;confirmed:boolean;stale:boolean};

function submittedEvidence(report:Model['Feedback'],attachments:World['attachments']) {
  const file=new File(['Expected CNAME for preview.studio.example'],'dns-check.txt',{type:'text/plain'});
  const metadata={id:'00000000-0000-4000-8000-000000000047',name:file.name,mediaType:file.type,sizeBytes:file.size};
  attachments.set(metadata.id,{metadata,file});
  // Frozen output of the local synthetic display at 900 x 480. No host capture.
  const bytes=readFileSync(new URL('fixtures/entities/dns-check.png',designRoot));
  const screenshot=new File([new Uint8Array(bytes)],'dns-check.png',{type:'image/png'});
  const image={id:'00000000-0000-4000-8000-000000000048',name:screenshot.name,mediaType:screenshot.type,
    sizeBytes:screenshot.size,screenshotRedacted:true};
  attachments.set(image.id,{metadata:image,file:screenshot});
  report.attachments=[metadata,image];
}

// Select the historical submission before loading My feedback. The ordinary
// thread has no files. Neither history lets a reporter append to a sent report.
export function archivedSubmission(w:World) {
  const report=w.reports.get('pf-1047');
  if (w.scenario!=='report-dock-list' || w.mode!=='dock-list' || w.installation.id!=='studio' ||
      w.session.installationId!==w.installation.id || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
      !w.teams.some(t=>t.id==='product-engineering' && t.role==='owner') ||
      w.writes.size || w.attachments.size || report?.message!==subject || report.status!=='clarification_needed' ||
      report.attachments || report.priorityCredits || report.proposalId ||
      report.context?.path!=='/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains')
    return false;
  submittedEvidence(report,w.attachments);
  return true;
}

export function reporter(scenario:string,origin:string,budget:Model['Credits']) {
  const mode=scenario.startsWith('report-') ? scenario.slice(7) : '';
  const reports=new Map<string,Model['Feedback']>();
  const messages=new Map<string,Model['ThreadMessage'][]>();
  const attachments=new Map<string,{metadata:Model['Attachment'];file:File}>();
  const intents=new Map<string,Intent>();
  if (scenario.startsWith('report-')) {
    const context={origin,path:'/dashboard/teams/product-engineering/apps/studio-workbench/environments/staging/domains'};
    const report:Model['Feedback']={id:'pf-1047',kind:'issue',context,createdAt:time,message:subject,status:'clarification_needed'};
    const thread:Model['ThreadMessage'][]=[{id:'question',authorKind:'maintainer',createdAt:time,message:'Does the status change when you reopen record details, or only after you reload the whole page?'}];
    const converted=['converted','counted','merged','dock-counted','linked','delivered'].includes(mode);
    const released=['released','returned','dock-returned'].includes(mode);
    const funded=['reserved','tracking','personal','dock-reserved','confirmed'].includes(mode);
    const state=converted?'converted':released?'released':funded?'reserved':mode.startsWith('expired')?'expired':
      mode==='reversed'?'funding_reversed':mode==='used'?'support_used':undefined;
    if (state) {
      report.priorityCredits=reservation(state,mode==='personal'?1:3);
      if (state==='funding_reversed') report.priorityCredits.revision=2;
      if (state==='reserved') {
        budget.reserved+=report.priorityCredits.credits;
        budget.usable-=report.priorityCredits.credits;
        budget.revision=2;
      }
      if (state==='support_used'||converted) {
        report.status='under_review';
        thread.push({id:'dns-response',authorKind:'maintainer',createdAt:respondedAt,message:responseMessage});
        budget.usable-=3;
        if (converted) budget.allocated+=3;
        else budget.supportUsed+=3;
        budget.revision=converted?4:3;
        Object.assign(report.priorityCredits,{revision:converted?3:2,supportUsedAt:respondedAt,observedAt:respondedAt});
      }
    }
    if (converted) {
      report.proposalId=mode==='merged'?'keep-dns-verification-status':proposal;
      report.status=mode==='delivered'?'delivered':'proposed';
    }
    if (released) report.status='closed';
    if (['after-send','choose','allocate','reserve','dock-reserve','free'].includes(mode)) {
      report.status='received';
      thread.length=0;
    }
    if (mode==='replied') thread.push({id:'answer',authorKind:'reporter',createdAt:time,message:'Only after reloading the whole page.'});
    if (mode==='attachments') submittedEvidence(report,attachments);
    // The receipt journey starts before PF-1047 exists. The real widget
    // submits it on entry. Older reports stay available in the same list.
    if (mode!=='sent') {
      messages.set(report.id,thread);
      reports.set(report.id,report);
    }
    const {attachments: _evidence,priorityCredits:_allocation,...summary}=report;
    reports.set('pf-1040',{...summary,id:'pf-1040',message:'Show the exact DNS records to copy',status:'proposed',proposalId:proposal});
    reports.set('pf-1024',{id:'pf-1024',kind:'idea',context,createdAt:time,message:'Show the applied version in Deployments',status:'delivered',proposalId:'restore-diff'});
    if (['review','review-paid','review-one','review-two','confirmed','no-team','stale'].includes(mode))
      intents.set('review-dns',{id:'review-dns',reportId:report.id,credits:mode==='review-one'?1:mode==='review-two'?2:3,confirmed:mode==='confirmed',stale:mode==='stale'});
  }
  return {reports,messages,attachments,intents,fundingOrigin:origin,mode,interrupted:mode==='failed'||mode==='upload-retry'};
}

// Only the linked report and its pending review cross installations. The hub
// owns its own identity, team permissions, approval and budget.
export function linkFunding(dock:World,hub:World) {
  if (dock.installation.role!=='spoke' || hub.installation.role!=='hub' ||
      dock.session.subjectId!==hub.session.subjectId || !dock.scenario.startsWith('report-') ||
      !dock.reports.has('pf-1047') || !dock.teams.some(t=>t.id==='product-engineering') ||
      hub.commerce.teamId!=='fractalsynapse' || !['report-review','report-review-one','report-review-paid'].includes(hub.scenario))
    throw Error('Invalid linked Feedback review');
  dock.fundingOrigin=hub.installation.origin;
  hub.reports=dock.reports;
  hub.intents=dock.intents;
}

export function creditOperation(w:World,operation:string,path:Record<string,string>,body:Record<string,string>) {
  const intent=w.intents.get(path.intentId!);
  if (!intent) return missing;
  const report=w.reports.get(intent.reportId);
  if (!report) return missing;
  const {teamId,budget}=w.commerce;
  const team=w.teams.find(t=>t.id===teamId && t.role==='owner');
  const {credits,id}=intent;
  const reviewDigest='sha256:'+createHash('sha256').update(JSON.stringify([id,teamId,w.session.subjectId,budget,credits])).digest('hex');
  if (operation==='getFeedbackCreditReview') {
    if (intent.confirmed || intent.stale) return problem(409,'Review no longer available');
    const review:Model['FeedbackCreditReview']={id,projectId:'platfolio',credits,expiresAt,
      teams:team?[{id:teamId,slug:team.slug,name:team.displayName,budget,reviewDigest}]:[]};
    return ok(review);
  }
  if (!team || body.teamId!==teamId) return denied;
  const prior=report.priorityCredits?.activeCredits??0;
  if (intent.confirmed || intent.stale || body.reviewDigest!==reviewDigest || credits>budget.usable+prior ||
      !['received','clarification_needed','under_review'].includes(report.status)) {
    return problem(409,'The available credits changed. Reopen the review from your feedback.');
  }
  const row=reservation(credits?'reserved':'released',credits||prior);
  row.revision=(report.priorityCredits?.revision??0)+1;
  report.priorityCredits=row;
  budget.usable+=prior-credits;
  budget.reserved+=credits-prior;
  budget.revision++;
  intent.confirmed=true;
  const result:Model['FeedbackCreditIntent']={id,state:'confirmed',expiresAt,reservation:row,requestedCredits:credits};
  return ok(result);
}


// The hub invalidates the pending quote, without reserving or returning credits.
export function invalidateCreditReview(dock:World,hub:World) {
  const {budget,teamId}=hub.commerce;
  const pending=hub.intents.get('review-dns');
  const report=hub.reports.get('pf-1047');
  if (dock.scenario!=='report-clarification' || dock.installation.id!=='studio' ||
      dock.session.subjectId!==hub.session.subjectId || hub.installation.role!=='hub' ||
      dock.reports!==hub.reports || dock.intents!==hub.intents || hub.intents.size!==1 ||
      teamId!=='fractalsynapse' || !hub.teams.some(t=>t.id===teamId && t.role==='owner') ||
      pending?.reportId!=='pf-1047' || pending.confirmed || pending.stale || pending.credits!==3 ||
      report?.status!=='clarification_needed' || report.priorityCredits || report.proposalId ||
      budget.revision!==1 || budget.reserved!==0 || budget.usable!==150) return false;
  pending.stale=true;
  return true;
}
