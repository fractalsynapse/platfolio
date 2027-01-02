import {isDeepStrictEqual} from 'node:util';
import type {World} from '../entities/world.ts';
import {stagingPins} from '../operations/editions.ts';

export const acquisitionMail=
{
  "field-ended": {
    "source": "dashboard-teams-product-engineering-marketplace-acquisitions-field-notes-021-previously-acquired-ada8b1df",
    "scenario": "edition-ended",
    "destination": "dashboard-teams-product-engineering-marketplace-acquisitions-coverage-ended-53b35aad",
    "path": "/dashboard/teams/product-engineering/marketplace/acquisitions",
    "label": "Open the October coverage archive for PF-1048",
    "record": "Coverage ended 2026-10-01 · Field Notes 0.2.1 retained"
  },
  "field-covered": {
    "source": "dashboard-teams-product-engineering-marketplace-acquisitions-field-notes-021-previously-acquired-ada8b1df",
    "scenario": "edition-covered",
    "destination": "dashboard-teams-product-engineering-marketplace-acquisitions-field-notes-021-update-available-d4d835d0",
    "path": "/dashboard/teams/product-engineering/marketplace/acquisitions",
    "label": "Find the newly covered Field Notes release",
    "record": "PF-1048 · 0.2.2 acquired under coverage through 2027-04-01"
  },
  "field-update": {
    "source": "dashboard-teams-product-engineering-apps-field-notes-paid-environments-staging-deployments-first-deploy-4655a064",
    "scenario": "edition-update",
    "destination": "dashboard-teams-product-engineering-marketplace-acquisitions-coverage-granted-bb556b76",
    "path": "/dashboard/teams/product-engineering/marketplace/acquisitions",
    "label": "Compare the covered update with running Field Notes staging",
    "record": "Staging verified on 0.2.1 · 0.2.2 available"
  },
  "field-pins": {
    "source": "dashboard-teams-product-engineering-marketplace-acquisitions-field-notes-021-update-available-d4d835d0",
    "scenario": "edition-pins",
    "destination": "dashboard-teams-product-engineering-marketplace-acquisitions-field-notes-022-acquired-fc2959de",
    "path": "/dashboard/teams/product-engineering/marketplace/acquisitions",
    "label": "Inspect both verified offline Field Notes images",
    "record": "Local registry verification · field-021 and field-022"
  }
} as const;

type Event=keyof typeof acquisitionMail;
export function acquisitionNotice(kind:string):kind is Event {
  return Object.hasOwn(acquisitionMail,kind);
}
export function acquisitionViews(kind:Event) {
  return (kind==='field-ended'?[kind]:['field-update','field-covered','field-pins'] as const)
    .map(k=>acquisitionMail[k].destination);
}
const team='product-engineering';
function verified(w:World,id:string) {
  const item=w.editions.receipts.find(r=>r.id===id);
  const copy=w.editions.retained.get(id);
  const release=id==='field-021'?'0.2.1':'0.2.2';
  return item?.orderId==='PF-1048' && item.teamId===team && item.platformTitle==='Field Notes' &&
    item.releaseId===release && item.pin.releaseId===release && copy?.status==='verified_offline' &&
    copy.pin?.digest===item.pin.digest && copy.pin.recipeDigest===item.pin.recipeDigest &&
    copy.pin.images?.[0]?.repository==='registry.studio.example/'+id &&
    copy.pin.images[0].digest===item.pin.images?.[0]?.digest &&
    copy.evidence?.some(e=>e.source==='provider' && e.result==='verified' && e.freshness==='current');
}
export function acquisitionMessage(source:World,target:World,event:Event,base:string) {
  const reject=()=>new Response(null,{status:409});
  const {path,label,scenario,record}=acquisitionMail[event];
  const ending=event==='field-ended', pins=event==='field-pins';
  if (source.scenario!==(pins?'edition-covered':event==='field-update'?'app-purchase':'edition-retained') ||
      target.scenario!==scenario) return reject();
  for (const w of [source,target]) {
    const archived=w===target && ending;
    const both=w===target?!ending:pins;
    const grant=w.editions.coverage.get(team);
    if (w.installation.id!=='studio' || w.installation.role!=='spoke' || w.session.installationId!=='studio' ||
        w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
        !w.teams.some(t=>t.id===team && t.role==='owner') || w.editions.teamId!==team || w.writes.size ||
        grant?.teamId!==team || grant.initialReleaseId!=='0.2.1' ||
        grant.state!==(archived?'expired':'active') || grant.endsAt!==(archived?'2026-10-01T00:00:00Z':'2027-04-01T00:00:00Z') ||
        !isDeepStrictEqual(grant.coveredReleaseIds,both?['0.2.2','0.2.1']:['0.2.1']) ||
        !verified(w,'field-021') || (both && !verified(w,'field-022'))) return reject();
  }
  const previous=source.editions.receipts.find(r=>r.id==='field-021')!;
  if (!isDeepStrictEqual(previous.pin,target.editions.receipts.find(r=>r.id==='field-021')?.pin)) return reject();
  if (event==='field-update') {
    const d=source.deployments.entries.find(d=>d.id==='field-notes-staging');
    if (d?.state!=='succeeded' || d.scope.teamId!==team || d.scope.environment!=='staging' ||
        d.scope.appId!=='product-engineering-field-notes' || d.applied?.releaseId!=='0.2.1' ||
        d.applied.digest!==previous.pin.digest || d.applied.images?.[0]?.digest!==previous.pin.images?.[0]?.digest) return reject();
  }
  if (pins && (!stagingPins(target) || !isDeepStrictEqual(source.editions.retained,target.editions.retained))) return reject();
  return new Response(`<!doctype html><html lang="en"><title>Acquisitions</title><main>
    <h1>Product Engineering · Field Notes</h1><p>To adrian@studio.example</p>
    <p>${record}</p>${event==='field-update'?'<p>'+previous.pin.images![0]!.digest+'</p>':''}<a href="${base+path}">${label}</a></main></html>`,{headers:{
    'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
