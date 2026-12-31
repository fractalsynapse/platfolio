import {createHash} from 'node:crypto';
import type {World} from '../entities/world.ts';
import {installationCheck} from '../scenarios/inspection.ts';
import {administration} from './administration.ts';

// Each observation comes from an independent monitoring interval. No
// notification can approve an update, unlock a vault or change a credential.
export const observations={
  'hub-mail':'Review the hub mail health report',
  'relay-status':'Review the Studio mail health report',
  relay:'Prepare a replacement relay host',
  'relay-down':'Inspect the failed Studio mail probe',
  'federation-failed':'Inspect the failed hub registration',
  binding:'Inspect the required Workbench identity binding',
  remove:'Review independent services before removal',
  sealed:'Inspect the sealed worker vault',
  key:'Investigate the unavailable auto-unseal key',
  vault:'Inspect blocked secret delivery',
  material:'Locate the original seal material',
  file:'Review the owner recovery file requirement',
  restored:'Inspect the worker access verification',
  independent:'Inspect local access during hub isolation',
  'github-spoke':'Inspect private GitHub sign-in verification',
  'github-hub':'Inspect hub GitHub setup requirements',
  upgrade:'Inspect the available Studio update',
  'binding-required':'Investigate the missing workspace binding',
  unreachable:'Inspect the failed hub update check',
  repository:'Inspect repository-managed updates',
  unverified:'Investigate unverified deployment control',
} as const;
export type Observation=keyof typeof observations;
const statuses={
  upgrade:'update_available','binding-required':'binding_required',unreachable:'hub_unavailable',
  repository:'repository_ci',unverified:'unverified',
} as const;

export function observationDetails(key:Observation) {
  const update=Object.hasOwn(statuses,key);
  const mail=['hub-mail','relay-status','relay','relay-down'].includes(key);
  const identity=key==='federation-failed';
  return {label:observations[key],source:key==='github-hub'||key==='hub-mail'?'admin-hub':'admin-private',
    path:'/dashboard/administration'+(update?'':mail?'?view=mail':identity?'?view=sign-in':'?inspect='+key),
    mail,identity,protectedRelay:update||mail,
    scenario:'admin-'+key,update} as const;
}

function owner(w:World,key:Observation) {
  const hub=key==='github-hub'||key==='hub-mail';
  return Object.hasOwn(observations,key) && w.scenario===observationDetails(key).source &&
    w.session.installationId===w.installation.id && w.installation.id===(hub?'hub':'studio') &&
    w.installation.role===(hub?'hub':'spoke') && w.session.subjectId==='adrian' &&
    w.session.verifiedPrimaryEmail==='adrian@studio.example' && w.owner?.setup.currentStep==='ready' &&
    w.teams.some(t=>t.id===(hub?'fractalsynapse':'product-engineering') && t.role==='owner');
}
export function observeOwner(w:World,key:Observation) {
  if (!owner(w,key) || w.admin.observation || w.writes.size || w.admin.updates.status!=='up_to_date') return false;
  const {scenario,update,mail,identity}=observationDetails(key);
  if (mail) {
    if (w.owner!.relay.host!=='smtp.studio.example' || w.owner!.relay.state!=='ready') return false;
    if (key==='relay-down') w.owner!.relay.state='failed';
  } else if (identity) {
    if (w.account.federation.status!=='ready' || !w.account.federation.enabled || w.account.federation.hubAccountLinked) return false;
    w.account.federation={enabled:true,status:'failed'};
  } else if (update) {
    const next=administration(scenario,w.installation.origin).updates;
    if (next.status!==statuses[key as keyof typeof statuses] ||
        next.installed && next.installed.packageDigest!==w.admin.updates.installed?.packageDigest) return false;
    w.admin.updates=next;
  } else {
    const check=installationCheck(w,key);
    if (!check) return false;
    if (check.title==='Secret storage' || key==='file') w.owner!.setup.vault=check.blocked?'sealed':'ready';
  }
  w.admin.observation=key;
  return true;
}

export function ownerReceipt(w:World,key:Observation) {
  if (!owner(w,key) || w.admin.observation!==key) return;
  const {path,label,update,mail,identity}=observationDetails(key);
  const scope=w.installation.name;
  if (mail || identity) {
    const relay=w.owner!.relay;
    const federation=w.account.federation;
    if (mail ? relay.host!=='smtp.studio.example' || relay.state!==(key==='relay-down'?'failed':'ready')
        : !federation.enabled || federation.status!=='failed') return;
    const subject=mail?'Mail delivery':'Hub registration';
    const reference=mail?relay.host+' · '+relay.state:'Registration failed';
    const summary=mail?'SMTP · '+relay.transport+' · '+relay.port:'Local sign-in remains available.';
    const digest=createHash('sha256').update(JSON.stringify([scope,key,reference,summary])).digest('hex');
    return {path,label,subject,scope,reference,summary,digest};
  }
  const check=installationCheck(w,key);
  const updates=w.admin.updates;
  if (update ? updates.status!==statuses[key as keyof typeof statuses] : !check) return;
  const subject=check?.title??'Workspace updates';
  const reference=key+' · '+(check?.status??updates.status);
  const summary=check?.detail??updates.releases?.[0]?.summary??updates.deploymentControl;
  const digest=createHash('sha256').update(JSON.stringify([scope,key,check,updates,w.owner!.setup])).digest('hex');
  return {path,label,subject,scope,reference,summary,digest};
}
