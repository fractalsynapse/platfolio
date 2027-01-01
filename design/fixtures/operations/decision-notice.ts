import {stagingPins} from './editions.ts';
import {notifySeller,sellerReceipt,sellerEvents,type SellerEvent} from './seller-notice.ts';
import {notifyProvider,providerReceipt,providerNotices,type ProviderNotice} from './providers.ts';
import {includeDecisionApp,timestamp,type World} from '../entities/world.ts';
import {decisionScenarios,decisions} from '../scenarios/decisions.ts';
import {observeOwner,ownerReceipt,observations,type Observation} from './owner-observation.ts';
import {observeSetting,settingReceipt,settingNotices,type SettingNotice} from './configuration-notice.ts';
import {notifySource,sourceReceipt,sourceNotices,type SourceNotice} from './source-notice.ts';
import {decisionFor} from './decisions.ts';

export type DecisionNotice=keyof typeof decisionScenarios;
export function details(key:DecisionNotice) {
  const event=decisionScenarios[key];
  const spec=decisions[event.id];
  const job=key.startsWith('job-');
  const path='/dashboard/'+(job?'operations':'changes')+'/'+encodeURIComponent(event.id);
  const label=key==='review-agent-grant'?'Inspect pending access grant · Deployment assistant · GR-061':
    key==='review-revoke-agent-grant'?'Inspect pending revocation · Deployment assistant · GR-061':(job?'Inspect operation':'Inspect plan')+' · '+spec.target+' · '+event.phase;
  return {event,spec,job,path,label};
}

// Deliver an independent, already-recorded team decision to the current
// operator. The original session, active change and other records stay intact.
function eligible(w:World,key:DecisionNotice) {
  if (!Object.hasOwn(decisionScenarios,key) || w.session.installationId!==w.installation.id ||
      w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example') return;
  const {event,spec,job}=details(key);
  if (['review-agent-grant','review-revoke-agent-grant','review-activate-workbench-service'].includes(key) &&
      (w.scenario!=='hub' || w.writes.size || event.phase!=='review' || job)) return;
  if (key==='review-stage-field-notes-022-ready-to-apply' && !stagingPins(w)) return;
  if (key==='review-enable-studio-hub-sign-in' || key==='review-disable-studio-hub-sign-in') {
    const active=key==='review-disable-studio-hub-sign-in';
    const {enabled,status}=w.account.federation;
    if (w.scenario!==(active?'admin-federation-ready':'admin-federation-disabled') ||
        enabled!==active || status!==(active?'ready':'disabled') || !w.owner) return;
  }
  const hub=spec.place==='hub';
  if (w.installation.role!==(hub?'hub':'spoke') || w.installation.id!==(hub?'hub':'studio')) return;
  const change=decisionFor(key,w.installation,timestamp);
  if (!change) return;
  const {plan,approval,operation}=change;
  const team=w.teams.find(t=>t.id===plan.scope.teamId);
  if (!team || team.role!=='owner' || plan.scope.installationId!==w.installation.id ||
      plan.action!==spec.action || change.decision!==event || plan.id!==event.id ||
      (plan.scope.spokeId && !w.spokes.some(s=>s.id===plan.scope.spokeId)) ||
      (approval && (approval.digest!==plan.digest || approval.planId!==plan.id)) ||
      job!==!!operation || (operation && (operation.id!==plan.id || !approval ||
        operation.planId!==plan.id || operation.state!==event.phase || operation.action!==plan.action ||
        operation.scope.teamId!==team.id || operation.scope.installationId!==w.installation.id)) ||
      w.change?.plan.id===plan.id || w.pastPromotions.has(plan.id) || w.deployments.operations.has(plan.id)) return;
  return {team,change};
}

function sandboxRailway(w:World) {
  const railway=w.access.byTeam.get('fractalsynapse')?.find(c=>c.id==='railway');
  if (w.scenario!=='hub' || railway?.teamId!=='fractalsynapse' || railway.integrationId!=='railway' ||
      railway.railwayAccess?.method!=='oauth' || railway.allowedResources?.join()!=='Internal Platfolio' ||
      !railway.usedBy?.some(scope=>scope.installationId==='hub' && scope.teamId==='fractalsynapse' &&
        scope.spokeId==='studio-sandbox') || !w.spokes.some(s=>s.id==='studio-sandbox' && s.state==='failed')) return;
  return railway;
}

export function receiveDecision(w:World,key:DecisionNotice) {
  const entry=eligible(w,key);
  if (!entry || w.incidentPlans.has(entry.change.plan.id)) return false;
  if (key==='review-remove-studio-sandbox-reauthorize') {
    const railway=sandboxRailway(w);
    const {plan,approval,operation}=entry.change;
    if (!railway || railway.status!=='verified' || railway.evidence?.result!=='verified' ||
        plan.scope.spokeId!=='studio-sandbox' || plan.action!=='remove_private_workspace' ||
        plan.blockers.length!==1 || plan.blockers[0]?.code!=='precondition_failed' || approval || operation) return false;
    railway.status='expired';
    railway.evidence.result='failed';
  }
  entry.change.notified=true;
  includeDecisionApp(w.apps,entry.change);
  w.incidentPlans.set(entry.change.plan.id,entry.change);
  return true;
}

export function decisionReceipt(w:World,key:DecisionNotice) {
  const entry=eligible(w,key);
  if (!entry) return;
  if (key==='review-remove-studio-sandbox-reauthorize') {
    const railway=sandboxRailway(w);
    if (railway?.status!=='expired' || railway.evidence?.result!=='failed') return;
  }
  const {plan,operation}=entry.change;
  const stored=w.incidentPlans.get(plan.id);
  if (!stored || stored.decision!==entry.change.decision ||
      JSON.stringify([stored.plan,stored.approval,stored.operation])!==
      JSON.stringify([plan,entry.change.approval,operation])) return;
  const {event,spec,path,label}=details(key);
  const scope=[entry.team.displayName,plan.scope.appId,plan.scope.environment,plan.scope.spokeId].filter(Boolean).join(' · ');
  return {path,label,scope,subject:spec.target,reference:plan.id+' · '+event.phase,
    summary:event.note || spec.changes[0],digest:plan.digest};
}

const escape=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export type Activity=ProviderNotice|DecisionNotice|Observation|SettingNotice|SourceNotice|SellerEvent;
function isSeller(key:Activity):key is SellerEvent {
  return Object.hasOwn(sellerEvents,key);
}
function isProvider(key:Activity):key is ProviderNotice {
  return Object.hasOwn(providerNotices,key);
}
function isSource(key:Activity):key is SourceNotice {
  return Object.hasOwn(sourceNotices,key);
}
function isSetting(key:Activity):key is SettingNotice {
  return Object.hasOwn(settingNotices,key);
}
export function isObservation(key:Activity):key is Observation {
  return Object.hasOwn(observations,key);
}
export function receiveActivity(w:World,key:Activity) {
  if (isSeller(key)) return notifySeller(w,key);
  if (isProvider(key)) return notifyProvider(w,key);
  if (isSource(key)) return notifySource(w,key);
  if (isSetting(key)) return observeSetting(w,key);
  return isObservation(key)?observeOwner(w,key):receiveDecision(w,key);
}
export function activityReceipt(w:World,key:Activity) {
  if (isSeller(key)) return sellerReceipt(w,key);
  if (isProvider(key)) return providerReceipt(w,key);
  if (isSource(key)) return sourceReceipt(w,key);
  if (isSetting(key)) return settingReceipt(w,key);
  return isObservation(key)?ownerReceipt(w,key):decisionReceipt(w,key);
}
export function decisionMail(w:World,key:Activity,prefix:string) {
  const record=activityReceipt(w,key);
  if (!record) return new Response(null,{status:409});
  const {subject,scope,reference,summary,path,label}=record;
  return new Response(`<!doctype html><html lang="en"><title>Team activity</title><main>
    <h1>${escape(subject)}</h1><p>To adrian@studio.example</p><p>${escape(scope)}</p>
    <p>${escape(reference)}</p><p>${escape(summary)}</p><a href="${escape(prefix+path)}">${escape(label)}</a></main></html>`,
    {headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
