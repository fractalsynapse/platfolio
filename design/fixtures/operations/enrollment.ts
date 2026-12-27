import { enrollmentScenarios } from '../scenarios/enrollment.ts';
import type { World } from '../entities/world.ts';

export const entryPath='/dashboard/teams/product-engineering/apps/workbench/environments/staging';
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
