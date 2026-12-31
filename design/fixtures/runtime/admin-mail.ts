import type {World} from '../entities/world.ts';
import {entryOutcome} from '../entities/outcome.ts';

const base='/dashboard/administration';
export const adminMail={
  checked:{scenario:'admin-current',path:base,label:'Read the completed Studio package check',destination:'dashboard-administration-workspace-updates-up-to-date-ffd56201'},
  local:{scenario:'admin-federation-disabled',path:base+'?view=sign-in',label:'Review Studio sign-in before hub enrollment',destination:'dashboard-administration-identity-7e61abef'},
  verified:{scenario:'admin-saved',path:base+'/recovery',label:'Read the verified Studio backup policy receipt',destination:'dashboard-administration-recovery-backup-saved-d40f6439'},
} as const;
export type AdminMail=keyof typeof adminMail;
export const adminCaption={
  checked:'Update check complete. Platfolio 0.1.2 is current.',
  local:'Local sign-in · Hub enrollment disabled',
  verified:'Backup policy saved. Storage verified on studio-recovery.',
};
export function adminMessage(source:World,target:World,event:AdminMail,origin:string) {
  const reject=()=>new Response(null,{status:409});
  if (!Object.hasOwn(adminMail,event) || source.scenario!==(event==='verified'?'admin-inventory':'admin-private') ||
      target.scenario!==adminMail[event].scenario) return reject();
  for (const w of [source,target]) {
    if (w.installation.id!=='studio' || w.installation.role!=='spoke' || w.session.subjectId!=='adrian' ||
        w.session.installationId!=='studio' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
        !w.owner || w.writes.size || w.owner.relay.host!=='smtp.studio.example' ||
        !w.teams.some(t=>t.id==='product-engineering' && t.role==='owner')) return reject();
    const {updates,backup,points}=w.admin;
    if (event==='checked' && (updates.deploymentControl!=='hub_managed' || updates.installed?.version!=='0.1.2' ||
        updates.installed.packageDigest!=='sha256:'+'4'.repeat(64) || updates.status!=='up_to_date' ||
        updates.lastCheckedAt!=='2026-12-26T15:24:00Z' || updates.operation)) return reject();
    if (event==='verified' && (!backup.policy?.enabled || backup.policy.storageConnectionId!=='studio-recovery' ||
        backup.gaps.length || backup.lastVerifiedAt!=='2026-12-26T15:24:00Z' || points.length!==2 ||
        points[0]?.capturedAt!==backup.lastVerifiedAt || points.some(p=>p.scope.installationId!=='studio' ||
          p.status!=='verified' || !p.evidence?.some(e=>e.reference==='studio-recovery' && e.result==='verified')))) return reject();
    if (event==='local' && (w.account.federation.enabled!==(w===source) ||
        w.account.federation.status!==(w===source?'ready':'disabled') || w.account.federation.hubAccountLinked)) return reject();
  }
  if (event!=='local' && entryOutcome(target)!==adminCaption[event]) return reject();
  const {path,label}=adminMail[event];
  return new Response(`<!doctype html><html lang="en"><title>Studio operator history</title>
    <main><h1>Fractal Studio · Administration</h1><p>To adrian@studio.example</p>
    <p>${adminCaption[event]}</p><a href="${origin+path}">${label}</a></main></html>`,{
    headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
