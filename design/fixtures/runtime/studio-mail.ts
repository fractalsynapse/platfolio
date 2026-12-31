import {connectionMail,connectionNotice,connectionMessage} from './connection-mail.ts';
import {integrationMail,packageNotice,integrationMessage} from './integration-mail.ts';
import {adminMail,adminMessage} from './admin-mail.ts';
import type {World} from '../entities/world.ts';
import {registryMail,registryMessage} from './registry-mail.ts';
import {listingMail,listingMessage} from './listing-mail.ts';

import {reviewerMail,reviewerNotice,reviewerMessage} from './reviewer-mail.ts';
export const studioMail={
  ...reviewerMail,
  ...integrationMail,
  ...connectionMail,
  preferences:{scenario:'spoke',path:'/dashboard/account/notifications',destination:'dashboard-account-notifications-a46cbb3f',
    label:'Review private sign-in alerts in a personal session'} as const,
...registryMail,...listingMail,...adminMail};
export type StudioMail=keyof typeof studioMail;
export function studioMessage(source:World,target:World,event:StudioMail,origin:string) {
  if (reviewerNotice(event)) return reviewerMessage(source,target,event,origin);
  if (connectionNotice(event)) return connectionMessage(source,target,event,origin);
  if (packageNotice(event)) return integrationMessage(source,target,event,origin);
  if (event==='preferences') {
    if (source.scenario!=='admin-federation-ready' || !source.owner || target.owner || target.scenario!=='spoke' ||
        [source,target].some(w=>w.installation.id!=='studio' || w.installation.role!=='spoke' || w.session.installationId!=='studio' ||
          w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' || w.writes.size ||
          w.account.federation.status!=='ready' || w.account.federation.hubAccountLinked ||
          !w.teams.some(t=>t.id==='product-engineering' && t.role==='owner'))) return new Response(null,{status:409});
    const {label,path}=studioMail.preferences;
    return new Response(`<!doctype html><html lang="en"><title>Account notification</title>
      <main><p>To adrian@studio.example</p><h1>Fractal Studio · Account</h1>
      <p>Review account alerts before linking hub sign-in</p><a href="${origin+path}">${label}</a></main></html>`,
      {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
  }
  return event==='initial' || event==='repository' ? registryMessage(source,target,event,origin)
    : event==='checked' || event==='local' || event==='verified'?adminMessage(source,target,event,origin)
    : listingMessage(source,target,event,origin);
}
