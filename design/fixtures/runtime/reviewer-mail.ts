import {createHash} from 'node:crypto';
import type {World} from '../entities/world.ts';

const path='/dashboard/administration/integration-reviews';
export const reviewerMail={
  pairing:{scenario:'admin-pairing',path:'/dashboard/teams/fractalsynapse/marketplace-pairings/'+'a'.repeat(43),
    destination:'dashboard-teams-fractalsynapse-marketplace-pairings-workspace-access-0f502aed',
    label:'Review Studio Sandbox marketplace access for Fractal Synapse',artifact:'Fractal Synapse · Studio Sandbox',id:'a'.repeat(43)},
  'review-queue':{scenario:'edition-review-queue',path,
    destination:'dashboard-administration-integration-reviews-store-pending-2462571f',
    label:'Review the pending community package queue',artifact:'@northline/zone-tools@1.0.6',id:'pending'},
  'review-official':{scenario:'edition-review-official',path:path+'?submission=official',
    destination:'dashboard-administration-integration-reviews-store-official-review-0f2333f8',
    label:'Review the staged GitHub integration before publication',artifact:'@platfolio/github@1.0.4',id:'official'},
} as const;
type Review=keyof typeof reviewerMail;
export function reviewerNotice(key:string):key is Review {return Object.hasOwn(reviewerMail,key);}

// The dashboard is only a delivery address. The independent review session
// must already hold the exact submission in its pending queue.
export function reviewerMessage(source:World,target:World,key:Review,origin:string) {
  const {scenario,artifact,id,label,path}=reviewerMail[key];
  if (key==='pairing') {
    const digest='sha256:'+'8'.repeat(64);
    if (source.scenario!=='hub' || target.scenario!==scenario || source===target || [source,target].some(w=>{
      const request=w.admin.pairing;
      return w.session.subjectId!=='adrian' || w.installation.id!=='hub' || w.installation.role!=='hub' ||
        w.session.installationId!=='hub' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' || w.writes.size ||
        request.state!=='pending' || request.id!==id || request.spokeId!=='studio-sandbox' ||
        request.workspaceName!=='Studio Sandbox' || request.hubTeamId!=='fractalsynapse' ||
        request.keyFingerprint!==digest || request.reviewDigest!==digest || request.expiresAt!=='2027-01-25T15:24:00Z' ||
        !w.teams.some(t=>t.id===request.hubTeamId && t.role==='owner');
    })) return new Response(null,{status:409});
    return new Response(`<!doctype html><html lang="en"><title>Marketplace pairing</title>
      <main><h1>Hub · Marketplace access</h1><p>To adrian@studio.example</p>
      <p>${artifact}</p><p>${digest}</p><a href="${origin+path}">${label}</a></main></html>`,
      {headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
  }
  const items=target.editions.submissions.filter(r=>r.status==='in_review');
  const item=items.find(r=>r.id===id);
  if (source.scenario!=='hub' || target.scenario!==scenario || target.editions.mode!==key ||
      [source,target].some(w=>w.installation.id!=='hub' || w.session.installationId!=='hub' ||
        w.installation.role!=='hub' || w.session.subjectId!=='adrian' ||
        w.session.verifiedPrimaryEmail!=='adrian@studio.example' || w.writes.size) ||
      target.editions.historyAvailable!==(id==='official') || items.length!==(id==='official'?2:1) ||
      !item || item.package+'@'+item.version!==artifact || item.releaseId || item.proofStatus!=='verified' ||
      item.bundleDigest!=='sha256:'+createHash('sha256').update(item.package+item.version).digest('hex'))
    return new Response(null,{status:409});
  return new Response(`<!doctype html><html lang="en"><title>Integration review</title>
    <main><h1>Hub · Integration reviews</h1><p>To adrian@studio.example</p>
    <p>${artifact}</p><a href="${origin+path}">${label}</a></main></html>`,
    {headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
}
