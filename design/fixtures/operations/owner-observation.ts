import {createHash} from 'node:crypto';
import type {World} from '../entities/world.ts';
import {installationCheck} from '../scenarios/inspection.ts';
import {administration} from './administration.ts';

// Each observation comes from an independent monitoring interval. No
// notification can approve an update, unlock a vault or change a credential.
export const observations={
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
  return {label:observations[key],source:key==='github-hub'?'admin-hub':'admin-private',
    path:'/dashboard/administration'+(update?'':'?inspect='+key),
    scenario:'admin-'+key,update} as const;
}

function owner(w:World,key:Observation) {
  const hub=key==='github-hub';
  return Object.hasOwn(observations,key) && w.scenario===observationDetails(key).source &&
    w.session.installationId===w.installation.id && w.installation.id===(hub?'hub':'studio') &&
    w.installation.role===(hub?'hub':'spoke') && w.session.subjectId==='adrian' &&
    w.session.verifiedPrimaryEmail==='adrian@studio.example' && w.owner?.setup.currentStep==='ready' &&
    w.teams.some(t=>t.id===(hub?'fractalsynapse':'product-engineering') && t.role==='owner');
}
export function observeOwner(w:World,key:Observation) {
  if (!owner(w,key) || w.admin.observation || w.writes.size || w.admin.updates.status!=='up_to_date') return false;
  const {scenario,update}=observationDetails(key);
  if (update) {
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
  const {path,label,update}=observationDetails(key);
  const check=installationCheck(w,key);
  const updates=w.admin.updates;
  if (update ? updates.status!==statuses[key as keyof typeof statuses] : !check) return;
  const subject=check?.title??'Workspace updates';
  const scope=w.installation.name;
  const reference=key+' · '+(check?.status??updates.status);
  const summary=check?.detail??updates.releases?.[0]?.summary??updates.deploymentControl;
  const digest=createHash('sha256').update(JSON.stringify([scope,key,check,updates,w.owner!.setup])).digest('hex');
  return {path,label,subject,scope,reference,summary,digest};
}
