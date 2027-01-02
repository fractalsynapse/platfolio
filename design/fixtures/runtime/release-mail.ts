import type {World} from '../entities/world.ts';
import {fieldHistory} from './listing-mail.ts';

export const releaseMail=
{
  "oci-unavailable": {
    "source": "dashboard-teams-product-engineering-publishing-d39e0da2",
    "scenario": "edition-unavailable",
    "destination": "dashboard-teams-product-engineering-publishing-field-notes-artifact-unverified-9c7ccbd3",
    "path": "/dashboard/teams/product-engineering/publishing/field-notes?deployment=verified-release",
    "label": "Review a failed Field Notes registry probe",
    "record": "Registry probe failed · verified-release · no image could be read"
  },
  "oci-private": {
    "source": "dashboard-teams-product-engineering-publishing-d39e0da2",
    "scenario": "edition-ineligible",
    "destination": "dashboard-teams-product-engineering-publishing-field-notes-public-delivery-unavailable-7d36661f",
    "path": "/dashboard/teams/product-engineering/publishing/field-notes?deployment=verified-release",
    "label": "Check the private Field Notes image against public delivery",
    "record": "Private image · public upstream prohibited · verified-release"
  },
  "oci-pinned": {
    "source": "dashboard-teams-product-engineering-publishing-d39e0da2",
    "scenario": "edition-deployment",
    "destination": "dashboard-teams-product-engineering-publishing-field-notes-choose-build-9cf94f67",
    "path": "/dashboard/teams/product-engineering/publishing/field-notes?deployment=verified-release&pinned=1",
    "label": "Prepare the pinned Field Notes deployment for release",
    "record": "Verified Field Notes images · hub retention required"
  },
  "oci-choice": {
    "source": "dashboard-teams-product-engineering-publishing-d39e0da2",
    "scenario": "edition-delivery",
    "destination": "dashboard-teams-product-engineering-publishing-field-notes-oci-delivery-b691efc2",
    "path": "/dashboard/teams/product-engineering/publishing/field-notes?deployment=verified-release",
    "label": "Prepare public image delivery for Field Notes",
    "record": "Verified Field Notes deployment · public upstream available"
  },
  "oci-mixed": {
    "source": "dashboard-teams-product-engineering-publishing-d39e0da2",
    "scenario": "edition-upstream",
    "destination": "dashboard-teams-product-engineering-publishing-field-notes-oci-private-upstream-7f2ba9b8",
    "path": "/dashboard/teams/product-engineering/publishing/field-notes?deployment=verified-release",
    "label": "Prepare mixed delivery for private Field Notes images",
    "record": "Verified Field Notes deployment · private proxy required"
  },
  "oci-identity": {
    "source": "dashboard-teams-product-engineering-publishing-d39e0da2",
    "scenario": "edition-identity-release",
    "destination": "dashboard-teams-product-engineering-publishing-shared-identity-oci-public-upstream-4a733176",
    "path": "/dashboard/teams/product-engineering/publishing/shared-identity?deployment=verified-release",
    "label": "Review Shared Identity public image delivery",
    "record": "Shared Identity · verified public upstream"
  },
  "grant-buyer": {
    "source": "dashboard-teams-product-engineering-publishing-field-notes-manage-listing-c842a379",
    "scenario": "edition-buyer",
    "destination": "dashboard-teams-product-engineering-publishing-field-notes-grant-buyer-coverage-9882bec1",
    "path": "/dashboard/teams/product-engineering/publishing/field-notes?view=coverage",
    "label": "Choose the recipient for a Field Notes grant",
    "record": "Product Engineering · blank coverage form"
  },
  "grant-expired": {
    "source": "dashboard-teams-product-engineering-publishing-field-notes-manage-listing-c842a379",
    "scenario": "edition-expired",
    "destination": "dashboard-teams-product-engineering-publishing-field-notes-grant-ended-c41667de",
    "path": "/dashboard/teams/product-engineering/publishing/field-notes?view=coverage",
    "label": "Inspect the October Field Notes grant expiry",
    "record": "Product Engineering · coverage expired October 1, 2026"
  },
  "compare-public": {
    "source": "dashboard-teams-product-engineering-publishing-field-notes-edit-listing-d4ffe5ed",
    "scenario": "edition-preview",
    "destination": "dashboard-teams-product-engineering-publishing-field-notes-preview-f1f5dc7d",
    "path": "/marketplace/field-notes",
    "label": "Compare the private draft with the published Field Notes listing",
    "record": "Draft remains private · view the public release history on the hub"
  },
  "workbench-listing": {
    "source": "dashboard-teams-product-engineering-publishing-from-app-9a7793ca",
    "scenario": "edition-create",
    "destination": "dashboard-teams-product-engineering-publishing-new-from-deployment-eb29b8c6",
    "path": "/dashboard/teams/product-engineering/publishing?app=product-engineering-workbench&create=1&deployment=verified-release&pinned=1",
    "label": "Open the verified Workbench listing draft",
    "record": "Workbench · verified staging deployment · pinned images"
  }
} as const;

type Event=keyof typeof releaseMail;
export function releaseNotice(k:string):k is Event {return Object.hasOwn(releaseMail,k);}
export function releaseViews(k:Event) {
  if (k==='oci-unavailable'||k==='oci-private') return [releaseMail['oci-unavailable'].destination,releaseMail['oci-private'].destination];
  if (k==='grant-buyer') return ['dashboard-teams-product-engineering-publishing-field-notes-buyer-coverage-ea2b6bd4',releaseMail[k].destination];
  if (k==='compare-public') return [releaseMail[k].destination,'marketplace-field-notes-9cb3a33f'];
  return [releaseMail[k].destination];
}

export function releaseMessage(source:World,target:World,k:Event,base:string) {
  const {record,path,label,scenario}=releaseMail[k];
  const reject=()=>new Response(null,{status:409});
  const compare=k==='compare-public';
  const grant=k==='grant-buyer'||k==='grant-expired';
  const workbench=k==='workbench-listing';
  if (source.scenario!==(compare?'edition-edit':grant?'edition-manage':workbench?'edition-from-app':'edition-list') ||
      !fieldHistory(source,compare?'draft':'published') || source.writes.size || target.writes.size ||
      target.scenario!==scenario || target.editions.mode!==scenario.slice(8)) return reject();
  if (compare) {
    if (target.installation.role!=='hub' || target.installation.id!=='hub' ||
        !target.listings.some(l=>l.id==='field-notes' && l.status==='published')) return reject();
  } else {
    const history=fieldHistory(target,'published');
    if (!history) return reject();
    if (grant) {
      const coverage=target.editions.coverage.get('product-engineering');
      if (coverage?.listingId!==history.listing.id || coverage.state!==(k==='grant-expired'?'expired':'active') ||
          coverage.endsAt!==(k==='grant-expired'?'2026-10-01T00:00:00Z':'2027-04-01T00:00:00Z')) return reject();
    } else if (workbench) {
      const app='product-engineering-workbench';
      for (const w of [source,target]) {
        const current=w.deployments.environments.get(app)?.find(e=>e.name==='staging');
        if (current?.state!=='healthy' || current.applied?.releaseId!=='0.3.9' ||
            !w.deployments.entries.some(d=>d.state==='succeeded' && d.scope.appId===app && d.scope.environment==='staging' &&
              d.applied?.digest===current.applied?.digest)) return reject();
      }
    } else if (k==='oci-identity') {
      if (!target.editions.listings.some(l=>l.slug==='shared-identity' && l.kind==='shared_service' && l.status==='published')) return reject();
    } else if (history.releases.some(r=>k==='oci-mixed'?r.delivery!=='private_proxy':r.delivery==='private_proxy')) return reject();
  }
  return new Response(`<!doctype html><html lang="en"><title>Publishing</title><main>
    <h1>Product Engineering · Release desk</h1><p>To adrian@studio.example</p>
    <p>${record}</p><a href="${base+path}">${label}</a></main></html>`,{headers:{
    'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
