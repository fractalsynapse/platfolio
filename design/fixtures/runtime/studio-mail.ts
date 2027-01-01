import {activeGrant,grantReceipt} from '../operations/agent-notices.ts';
import {tagMail,tagMessage} from './tagged-mail.ts';
import {buyerStatement,statementMessage,buyerMail,buyerNotice,buyerMessage} from './buyer-mail.ts';
import {eligibilityMail,eligibilityNotice,eligibilityMessage} from './eligibility-mail.ts';
import {sellerHistory,sellerHistoryMessage,sellerHistoryNotice} from './seller-history.ts';
import {fleetMail,fleetMessage,fleetNotice} from './fleet-mail.ts';
import {launchMail,launchMessage,launchNotice} from './launch-mail.ts';
import {billingMail,billingMessage,billingNotice} from './billing-mail.ts';
import {supportMail,supportNotice,supportMessage} from './support-mail.ts';
import {domainMail,domainNotice,domainMessage} from './domain-mail.ts';
import {connectionMail,connectionNotice,connectionMessage} from './connection-mail.ts';
import {integrationMail,packageNotice,integrationMessage} from './integration-mail.ts';
import {adminMail,adminMessage} from './admin-mail.ts';
import type {World} from '../entities/world.ts';
import {registryMail,registryMessage} from './registry-mail.ts';
import {listingMail,listingMessage} from './listing-mail.ts';

import {reviewerMail,reviewerNotice,reviewerMessage} from './reviewer-mail.ts';
export const studioMail={
  'active-grant':activeGrant,
  treedx:tagMail,
  'buyer-statement':buyerStatement,
  ...buyerMail,
  ...eligibilityMail,
  ...sellerHistory,
  ...fleetMail,
  ...launchMail,
  ...billingMail,
  ...supportMail,
  ...domainMail,
  ...reviewerMail,
  'owner-invitation':{scenario:'setup-mail',path:'/setup/server-owner',destination:'server-spoke-owner-setup-preview',
    label:'Open the original Fractal Studio owner invitation'} as const,
  ...integrationMail,
  ...connectionMail,
  preferences:{scenario:'spoke',path:'/dashboard/account/notifications',destination:'dashboard-account-notifications-a46cbb3f',
    label:'Review private sign-in alerts in a personal session'} as const,
...registryMail,...listingMail,...adminMail};
export type StudioMail=keyof typeof studioMail;
export function studioMessage(source:World,target:World,event:StudioMail,origin:string) {
  if (event==='active-grant') return grantReceipt(source,target,origin);
  if (event==='treedx') return tagMessage(source,target,origin);
  if (event==='buyer-statement') return statementMessage(source,target,origin);
  if (buyerNotice(event)) return buyerMessage(source,target,event,origin);
  if (eligibilityNotice(event)) return eligibilityMessage(source,target,event,origin);
  if (sellerHistoryNotice(event)) return sellerHistoryMessage(source,target,event,origin);
  if (fleetNotice(event)) return fleetMessage(source,target,event,origin);
  if (launchNotice(event)) return launchMessage(source,target,event,origin);
  if (billingNotice(event)) return billingMessage(source,target,event,origin);
  if (supportNotice(event)) return supportMessage(source,target,event,origin);
  if (domainNotice(event)) return domainMessage(source,target,event,origin);
  if (event==='owner-invitation') {
    const setup=target.owner?.setup;
    const records=[source,target].map(w=>w.spokes.find(row=>row.id==='fractal-studio'));
    if (source.scenario!=='hub' || source.installation.role!=='hub' || source.installation.id!=='hub' ||
        target.scenario!=='setup-mail' || target.installation.role!=='spoke' || target.installation.id!=='studio' ||
        !setup?.required || setup.currentStep!=='verify_mail' || setup.mail!=='unconfigured' ||
        setup.vault!=='uninitialized' || setup.marketplace!=='unconnected' ||
        [source,target].some(w=>w.writes.size || w.session.subjectId!=='adrian' ||
          w.session.installationId!==w.installation.id || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
          !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner')) ||
        records.some(site=>site?.state!=='succeeded' || site.name!=='Fractal Studio' ||
          site.site!=='https://studio.example' || site.packageReleaseId!=='studio-release')) return new Response(null,{status:409});
    const {label,path}=studioMail[event];
    return new Response(`<!doctype html><html lang="en"><title>Workspace invitation</title>
      <main><h1>Fractal Studio · Owner setup</h1><p>To adrian@studio.example</p>
      <p>Initial access · studio.example</p><a href="${origin+path}">${label}</a></main></html>`,
      {headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
  }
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
