import type {World} from '../entities/world.ts';

export const backupMail={
  inventory:{scenario:'admin-inventory',destination:'dashboard-administration-recovery-9fed4866',label:'Inspect verified restore points'},
  overdue:{scenario:'admin-overdue',destination:'dashboard-administration-recovery-backup-overdue-c9c60a4a',label:'Investigate unreachable backup storage'},
  empty:{scenario:'admin-empty',destination:'dashboard-administration-recovery-not-configured-b09ba7ec',label:'Inspect disabled backups'},
} as const;
export type BackupMail=keyof typeof backupMail;

export function backupMessage(hub:World,site:World,kind:BackupMail,base:string) {
  const {backup,points}=site.admin;
  const enabled=kind!=='empty';
  const blocked=kind==='overdue';
  const email='adrian@studio.example';
  if (!Object.hasOwn(backupMail,kind) || hub.installation.role!=='hub' || hub.scenario!=='hub' ||
      hub.session.installationId!==hub.installation.id || hub.session.verifiedPrimaryEmail!==email ||
      !hub.spokes.some(s=>s.id==='fractal-studio' && s.name===site.installation.name &&
        s.state==='succeeded' && s.site==='https://studio.example') ||
      !site.owner || site.installation.id!=='studio' || site.installation.role!=='spoke' ||
      site.session.installationId!==site.installation.id || site.session.verifiedPrimaryEmail!==email ||
      site.scenario!==backupMail[kind].scenario || site.writes.size ||
      backup.policy?.storageConnectionId!=='studio-recovery' || backup.policy.enabled!==enabled ||
      backup.lastVerifiedAt!==(blocked?'2026-12-22T14:00:00Z':enabled?'2026-12-26T15:24:00Z':undefined) ||
      backup.gaps.length!==(blocked?1:0) || blocked && backup.gaps[0]?.code!=='precondition_failed' ||
      points.length!==(enabled?2:0) || !points.every(p=>p.scope.installationId===site.installation.id &&
        p.status==='verified' && p.evidence?.some(e=>e.reference==='studio-recovery' && e.result==='verified')))
    return new Response(null,{status:409});
  return new Response(`<!doctype html><html lang="en"><title>Backup notification</title>
    <main><h1>Fractal Studio backup coverage</h1><p>To ${email}</p>
    <p>studio-recovery · ${blocked?'Storage unreachable':enabled?'Verified':'Disabled'}</p>
    <a href="${base}/dashboard/administration/recovery">${backupMail[kind].label}</a></main></html>`,{
    headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"},
  });
}
