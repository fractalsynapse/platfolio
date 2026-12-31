import { enrollmentScenarios } from '../scenarios/enrollment.ts';
import type { World } from '../entities/world.ts';

export const entryPath='/external/workbench';
export const entry=(step:string)=>entryPath+'?enroll='+step;
export function enrollment(scenario:string) {
  const example=enrollmentScenarios[scenario as keyof typeof enrollmentScenarios];
  if (!example) return;
  const {access,phase}=example;
  return {access,verified:['accept','projects','denied'].includes(phase),registered:['email','verify'].includes(phase)};
}

// Application access is independent of workspace membership and operator sessions.
export function enroll(w:World, action:string) {
  const actor=w.enrollment;
  if (!actor) return;
  const record=w.appRecords.settings.get('product-engineering-workbench/staging');
  if (!record) return;
  const address='reviewer@example.test';
  const grant=record.grants.find(row=>row.address===address);
  if (action==='sign-out') {
    actor.verified=false;
    return 'entry';
  }
  if (action==='register' && actor.access!=='closed') {
    actor.registered=true;
    return actor.access==='public'?'email':'verify';
  }
  if (action==='login'||(action==='verify'&&actor.registered)) actor.verified=true;
  if (!actor.verified) return 'entry';
  if (grant?.status==='active') return 'projects';
  if (grant?.status==='pending') {
    if (action!=='accept') return 'accept';
    grant.status='active';
    return 'projects';
  }
  if (!grant && record.access.mode==='public' && action==='verify') {
    record.grants.push({id:'member',address,role:'member',status:'active'});
    return 'projects';
  }
  return 'denied';
}

export const workbenchEntries={
  invitation:{source:'app-invite',label:'Open Workbench invitation',access:'invite'},
  registration:{source:'app-public',label:'Open public registration',access:'public'},
  denied:{source:'app-access',label:'Open invitation-only Workbench',access:'closed'},
} as const;
export type WorkbenchEntry=keyof typeof workbenchEntries;

export function workbenchMessage(w:World,kind:WorkbenchEntry,base:string) {
  const reject=()=>new Response(null,{status:409});
  const record=w.appRecords.settings.get('product-engineering-workbench/staging');
  if (!Object.hasOwn(workbenchEntries,kind) || w.scenario!==workbenchEntries[kind].source ||
      w.enrollment || w.installation.role!=='spoke' || w.installation.id!=='studio' ||
      w.session.installationId!==w.installation.id || w.session.subjectId!=='adrian' ||
      !w.teams.some(t=>t.id==='product-engineering' && t.role==='owner') ||
      !record || record.access.mode!==(kind==='registration'?'public':'invite_only') ||
      record.access.defaultRole!=='member' || record.access.callback!=='https://workbench.studio.example/auth/callback' ||
      record.grants.length!==(kind==='invitation'?1:0)) return reject();
  const grant=record.grants[0];
  if (kind==='invitation' && (!grant || grant.address!=='reviewer@example.test' ||
      grant.role!=='member' || grant.status!=='pending' || grant.delivery!=='sent')) return reject();
  const {label,access}=workbenchEntries[kind];
  w.enrollment={access,registered:false,verified:false};
  return new Response(`<!doctype html><html lang="en"><title>Workbench access</title>
    <main><h1>Workbench · Staging</h1><p>To reviewer@example.test</p>
    <a href="${base+entry(kind==='denied'?'entry':kind)}">${label}</a></main></html>`,
    {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
