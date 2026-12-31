import type {World} from '../entities/world.ts';
import {isDeepStrictEqual} from 'node:util';

export const listingPath='/dashboard/teams/product-engineering/publishing/field-notes';
export const listingMail={
  draft:{scenario:'edition-edit',path:listingPath+'?edit=1',label:'Edit the original Field Notes draft before publication',
    destination:'dashboard-teams-product-engineering-publishing-field-notes-edit-listing-d4ffe5ed'},
  retired:{scenario:'edition-retired',path:listingPath,label:'Inspect the retired Field Notes record with existing pins',
    destination:'dashboard-teams-product-engineering-publishing-field-notes-retired-135bfe9c'},
  unlisted:{scenario:'edition-unlisted',path:listingPath,label:'Inspect the unlisted Field Notes record with existing pins',
    destination:'dashboard-teams-product-engineering-publishing-field-notes-unlisted-a3e85a29'},
} as const;
export type ListingMail=keyof typeof listingMail;
export function fieldHistory(w:World,status:'published'|ListingMail) {
  const team='product-engineering';
  const listing=w.editions.listings.find(l=>l.id==='field-notes');
  const releases=w.editions.releases.filter(r=>r.listingId==='field-notes');
  if (w.installation.id!=='studio' || w.installation.role!=='spoke' || w.session.subjectId!=='adrian' ||
      w.session.installationId!=='studio' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
      w.editions.teamId!==team || !w.teams.some(t=>t.id===team && t.role==='owner') ||
      listing?.slug!=='field-notes' || listing.title!=='Field Notes' || listing.status!==status ||
      listing.publisher.displayName!=='Fractal Synapse' || releases.length!==3 ||
      releases.some((r,i)=>r.id!==['0.2.3','0.2.1','0.2.0'][i] || r.status!==(status==='draft'?'draft':'published') ||
        !r.pin.digest || !r.pin.images?.length || r.pin.images.some(image=>!image.digest))) return;
  return {listing,releases};
}
export function listingMessage(source:World,target:World,event:ListingMail,origin:string) {
  const reject=()=>new Response(null,{status:409});
  if (!Object.hasOwn(listingMail,event) || source.scenario!=='edition-manage' ||
      target.scenario!==listingMail[event].scenario || source.writes.size || target.writes.size) return reject();
  const live=fieldHistory(source,'published');
  const snapshot=fieldHistory(target,event);
  if (!live || !snapshot || !isDeepStrictEqual(live.releases.map(r=>r.pin),snapshot.releases.map(r=>r.pin))) return reject();
  const {path,label}=listingMail[event];
  return new Response(`<!doctype html><html lang="en"><title>Publishing history</title>
    <main><h1>Product Engineering · Field Notes</h1><p>To adrian@studio.example</p>
    <p>${event} · 0.2.3 · 0.2.1 · 0.2.0</p><a href="${origin+path}">${label}</a></main></html>`,{
    headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
