import {createHash} from 'node:crypto';
import type {World} from '../entities/world.ts';
import {installationCheck} from '../scenarios/inspection.ts';
import {administration} from './administration.ts';

// Each observation comes from an independent monitoring interval. No
// notification can approve an update, unlock a vault or change a credential.
export const observations={
  checked:'Read the independent owner verification receipt for the latest Studio backup',
  cutover:'Inspect the recovered Studio identity and worker before DNS changes',
  offline:'Investigate the Studio outage on the independent recovery runner',
  storage:'Inspect the independent Studio storage probe',
  invalid:'Investigate failed verification of the previous Studio restore point',
  owner:'Open the recovery runner challenge for the latest Studio restore point',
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
  const recovery=['offline','invalid','owner','storage','checked','cutover'].includes(key);
  return {label:observations[key],recovery,source:recovery?'admin-inventory':key==='github-hub'||key==='hub-mail'?'admin-hub':'admin-private',
    path:'/dashboard/administration'+(recovery?'/recovery'+(key==='invalid'?'?point=previous':'?inspect='+key):update?'':mail?'?view=mail':identity?'?view=sign-in':'?inspect='+key),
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
  if (observationDetails(key).recovery) {
    if (!inventory(w,false)) return false;
    if (key==='checked' || key==='cutover') {
      const point=w.admin.points[0]!;
      if (w.admin.runner || point.id!=='latest' || point.status!=='verified' ||
          point.capturedAt!=='2026-12-26T15:24:00Z' || w.owner?.setup.vault!=='ready') return false;
      // A separate recovery runner has already challenged this owner.
      // The existing site continues serving traffic throughout the rehearsal.
      w.admin.runner={owner:w.session.subjectId,point:point.id,verifiedAt:point.capturedAt,
        serving:'studio.example',...(key==='cutover'?{recovered:'recovered.studio.example',identity:true,worker:true}:{})};
    }
    if (key==='invalid') {
      const previous=w.admin.points[1]!;
      previous.status='invalid';
      previous.evidence![0]!.result='failed';
    }
  } else if (mail) {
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

function inventory(w:World,invalid:boolean) {
  const {points,backup}=w.admin;
  return backup.policy?.enabled && backup.policy.storageConnectionId==='studio-recovery' && !backup.gaps.length &&
    points.length===2 && points.every((p,i)=>{
      const failed=i===1 && invalid;
      return p.id===(i?'previous':'latest') && p.scope.installationId===w.installation.id &&
        p.capturedAt===(i?'2026-12-24T12:00:00Z':backup.lastVerifiedAt) &&
        p.status===(failed?'invalid':'verified') && p.evidence?.[0]?.reference==='studio-recovery' &&
        p.evidence[0].result===(failed?'failed':'verified') &&
        p.evidence[0].link?.href===w.installation.origin+'/dashboard/administration/recovery?inspect=owner';
    });
}

export function ownerReceipt(w:World,key:Observation) {
  if (!owner(w,key) || w.admin.observation!==key) return;
  const {path,label,update,mail,identity}=observationDetails(key);
  const scope=w.installation.name;
  if (observationDetails(key).recovery) {
    if (!inventory(w,key==='invalid')) return;
    const point=w.admin.points[key==='invalid'?1:0]!;
    const check=installationCheck(w,key);
    if (key==='checked' || key==='cutover') {
      const runner=w.admin.runner;
      if (!runner || runner.owner!==w.session.subjectId || runner.point!==point.id ||
          runner.verifiedAt!==point.capturedAt || runner.serving!=='studio.example' ||
          (key==='checked'?runner.recovered!==undefined || check?.status!=='Storage verified':
          runner.recovered!=='recovered.studio.example' || !runner.identity || !runner.worker ||
          check?.status!=='DNS unchanged')) return;
    }
    if (key!=='invalid' && (!check || check.blocked!==['offline','owner'].includes(key))) return;
    const subject=check?.title??'Restore point verification failed';
    const reference='studio-recovery · '+point.capturedAt+' · '+point.status;
    const summary=check?.detail??'The latest verified point is retained.';
    const digest=createHash('sha256').update(JSON.stringify([scope,key,check,w.admin.points,w.admin.backup,...(w.admin.runner?[w.admin.runner]:[])])).digest('hex');
    return {path,label,subject,scope,reference,summary,digest};
  }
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
