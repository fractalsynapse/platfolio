import type {World} from '../entities/world.ts';
import {isDeepStrictEqual} from 'node:util';

const base='/dashboard/teams/product-engineering/connections/registry';
export const registryMail={
  initial:{scenario:'access-registry',path:base,label:'Inspect initial registry provisioning before any keys were issued',
    destination:'dashboard-teams-product-engineering-connections-registry-e5f6779f'},
  repository:{scenario:'access-issue',path:base+'?repository=workbench%2Fweb',label:'Prepare another Workbench key without revoking the pull key',
    destination:'dashboard-teams-product-engineering-connections-registry-create-key-c7ebc1f0'},
} as const;
export type RegistryMail=keyof typeof registryMail;

// The provisioning snapshot is an independent earlier session. Never clear live fixture keys.
export function registryMessage(source:World,target:World,event:RegistryMail,origin:string) {
  const reject=()=>new Response(null,{status:409});
  if (!Object.hasOwn(registryMail,event) || source===target || source.scenario!=='access-included' ||
      target.scenario!==registryMail[event].scenario) return reject();
  const team='product-engineering';
  for (const w of [source,target]) {
    const registry=w.access.registries.get(team);
    if (w.installation.id!=='studio' || w.installation.role!=='spoke' || w.session.subjectId!=='adrian' ||
        w.session.installationId!=='studio' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
        !w.teams.some(t=>t.id===team && t.role==='owner') || w.writes.size || registry?.mode!=='included' ||
        registry.origin!=='https://registry.studio.example' || registry.status!=='verified' ||
        !registry.evidence?.some(e=>e.source==='provider' && e.result==='verified' && e.freshness==='current' &&
          e.reference==='Registry storage endpoint') ||
        !isDeepStrictEqual(w.access.keys.get(team),w===target && event==='initial'?[]:
          [{id:'build-key',repository:'workbench/web',access:'pull',expiresAt:'2099-01-01T00:00:00Z'}])) return reject();
  }
  const {path,label}=registryMail[event];
  return new Response(`<!doctype html><html lang="en"><title>Registry history</title>
    <main><h1>Product Engineering · registry.studio.example</h1><p>To adrian@studio.example</p>
    <p>${event==='initial'?'Provisioning verified · No keys issued':'workbench/web · build-key · Pull only'}</p>
    <a href="${origin+path}">${label}</a></main></html>`,{headers:{'content-type':'text/html;charset=utf-8',
      'cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
