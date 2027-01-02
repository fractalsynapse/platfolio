import type { World } from '../entities/world.ts';
import {authorizedBinding} from './access-notification.ts';

const provider='dashboard-teams-northline-apps-northline-identity-environments-production-dependencies-';
const consumer='dashboard-teams-product-engineering-apps-workbench-environments-staging-dependencies-';
const provided=provider+'provided-bf7242d5';
const draft=provider+'draft-contract-0767bab1';
const offer=provider+'unpublished-6b374b79';
const connected=consumer+'connected-41e1fd40';
const checked=consumer+'resume-recovery-fbb0ac83';

export const dependencyVisits={
  moved:{source:consumer+'northline-next-ready-fe31bc61',destination:provider+'consumers-moved-73c7db3d',label:'Review the Workbench migration'},
  queue:{source:provider+'requests-124a5f38',destination:provided,label:'Back to provided service',matches:[provided,offer]},
  draft:{source:provided,destination:draft,label:'Draft a service',matches:[draft]},
  cancel:{source:draft,destination:offer,label:'Cancel',matches:[provided,offer]},
  pending:{source:consumer+'requested-1dd5c4bc',destination:consumer+'northline-request-pending-c9719a52',label:'Refresh status'},
  verified:{source:consumer+'northline-connected-c9390677',destination:connected,label:'Reopen the verified Workbench connection',matches:[connected,checked]},
  recheck:{source:connected,destination:checked,label:'Inspect the saved connection after a fresh sign-in check',matches:[connected,checked]},
  successor:{source:checked,destination:consumer+'successor-available-ec8fa834',label:'Replace identity service'},
} as const;
export type Visit=keyof typeof dependencyVisits;
export function dependencyMatches(step:Visit) {
  const visit=dependencyVisits[step];
  return 'matches' in visit ? [...visit.matches] : [visit.destination];
}

export function validVisit(w:World,step:Visit) {
  const {requests,bindings,catalog}=w.services;
  const [binding]=bindings;
  const [request]=requests;
  if (w.installation.id!=='studio' || w.session.installationId!==w.installation.id ||
      !['northline','product-engineering'].every(id=>w.teams.some(t=>t.id===id && t.role==='owner')) ||
      catalog.length!==2 || !catalog.every(s=>s.publicationState==='published' && s.capability==='identity') ||
      catalog[0]?.id!=='identity' || catalog[1]?.id!=='successor') return false;
  if (step==='cancel') return w.scenario==='service-draft' && !requests.length && !bindings.length;
  if (step==='queue'||step==='draft'||step==='pending')
    return w.scenario===({queue:'service-queue',draft:'service-provider',pending:'service-requested'} as const)[step] &&
      authorizedBinding(w,'requested');
  const migrated=step==='moved';
  return w.scenario===({moved:'service-successor',verified:'service-bound',recheck:'service-connected',successor:'service-recheck'} as const)[step] &&
    request?.id==='workbench' && request.state==='approved' && binding?.state==='ready' && binding.id==='access' &&
    request.callback==='https://workbench.studio.example/auth/callback' &&
    [request,binding].every(r=>r.serviceId===(migrated?'successor':'identity') && r.contractVersion===(migrated?'2.0.0':'1.0.0') &&
      r.consumer.teamId==='product-engineering' && r.consumer.appId==='product-engineering-workbench' &&
      r.consumer.installationId==='studio' && r.consumer.environment==='staging') &&
    binding.credentialPresence?.status==='set' && binding.credentialPresence.destination==='Railway · web' &&
    binding.evidence?.some(e=>e.source==='application' && e.result==='verified' && e.freshness==='current');
}

export function observeDependency(w:World,step:Visit) {
  if (!Object.hasOwn(dependencyVisits,step) || !validVisit(w,step) || w.services.observation) return false;
  if (step==='successor') {
    const next=w.services.catalog[1]!;
    const [current]=w.services.bindings;
    if (next.version!=='2.0.0' || !current || w.services.bindings.length!==1) return false;
    // A distinct provider grant authorizes review only. Keep the active
    // binding and its verified credential until the owner approves a switch.
    w.services.bindings.push({id:'replacement',consumer:{...current.consumer},serviceId:next.id,
      contractVersion:next.version,state:'approved'});
  } else if (step==='recheck') {
    const observation=w.services.bindings[0]!.evidence!.find(e=>e.source==='application')!;
    observation.observedAt='2026-12-26T15:25:00Z';
  } else if (step!=='pending' && step!=='verified') return false;
  // The temporary submission or connection confirmation ages out. The
  // pending request and verified binding remain independently readable.
  w.services.observation=step;
  return true;
}

export function migrationMessage(w:World,prefix:string) {
  if (!validVisit(w,'moved') || w.installation.role!=='spoke' ||
      w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
      w.services.requests.length!==1 || w.services.bindings.length!==1 ||
      !w.apps.some(a=>a.teamId==='northline' && a.id==='northline-identity' && a.environments.includes('production')))
    return new Response(null,{status:409});
  const path='/dashboard/teams/northline/apps/northline-identity/environments/production/dependencies?requests=identity&amp;review=workbench';
  return new Response(`<!doctype html><html lang="en"><title>Consumer migrated</title>
    <main><h1>Northline Identity 2 · 2.0.0 verified</h1><p>To adrian@studio.example</p>
    <p>Product Engineering · Workbench · Staging</p><a href="${prefix+path}">Review the Workbench migration</a></main></html>`,{
    headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"},
  });
}
