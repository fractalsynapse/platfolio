import {sandboxMail,sandboxNotice,sandboxMessage} from './sandbox-mail.ts';
import {harborMail,harborNotice,harborMessage} from './harbor-mail.ts';
import {releaseMail,releaseNotice,releaseMessage} from './release-mail.ts';
import {acquisitionMail,acquisitionNotice,acquisitionMessage} from './acquisition-mail.ts';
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
  ...sandboxMail,
  ...harborMail,
  ...releaseMail,
  ...acquisitionMail,
  'team-backups':{
    scenario:'admin-backups',path:'/dashboard/teams/product-engineering/backups',
    destination:'dashboard-teams-product-engineering-backups-26e659aa',
    label:'Inspect Workbench backup coverage in Studio',
    record:'Workbench · Staging · 0.3.9'} as const,
  publication:{
    scenario:'app-publication',
    path:'/dashboard/teams/product-engineering/apps/field-notes/environments/staging/deployments/field-notes-staging',
    destination:'dashboard-teams-product-engineering-apps-field-notes-environments-staging-deployments-first-deploy-publishing-entry-9d678b63',
    label:'Review the verified Field Notes Compose build for publication',
    record:'Field Notes · Staging · Compose 381f7ac'} as const,
  'removed-directory':{
    scenario:'admin-removed',path:'/dashboard/teams/fractalsynapse',
    destination:'dashboard-teams-fractalsynapse-workspace-retired-9a00d2cb',
    label:'Inspect the hub administrator directory after Sandbox removal',
    record:'Removal verified · Fractal Studio remains active'} as const,
  'publisher-directory':{
    scenario:'edition-hub',path:'/dashboard/teams/fractalsynapse/publishing',
    destination:'dashboard-teams-fractalsynapse-publishing-2044df54',
    label:'Review the Fractal Synapse publishing queue in Studio',
    record:'Studio · Fractal Synapse · Field Notes 0.2.1'} as const,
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
  if (acquisitionNotice(event)) return acquisitionMessage(source,target,event,origin);
  if (releaseNotice(event)) return releaseMessage(source,target,event,origin);
  if (sandboxNotice(event)) return sandboxMessage(source,target,event,origin);
  if (harborNotice(event)) return harborMessage(source,target,event,origin);
  if (event==='publication') {
    const {label,path,record}=studioMail.publication;
    const deployment=target.deployments.entries.find(d=>d.id==='field-notes-staging');
    const app='product-engineering-field-notes';
    const staging=target.deployments.environments.get(app)?.find(e=>e.name==='staging');
    if (source.scenario!=='edition-list' || target.scenario!=='app-publication' ||
        [source,target].some(w=>w.installation.id!=='studio' || w.installation.role!=='spoke' ||
          w.session.installationId!==w.installation.id || w.session.subjectId!=='adrian' ||
          w.session.verifiedPrimaryEmail!=='adrian@studio.example' || w.writes.size ||
          !w.teams.some(t=>t.id==='product-engineering' && t.role==='owner')) ||
        !source.editions.listings.some(l=>l.slug==='field-notes' && l.status==='published') ||
        deployment?.scope.appId!==app || deployment.scope.environment!=='staging' ||
        deployment.scope.installationId!=='studio' || deployment.scope.teamId!=='product-engineering' ||
        deployment.state!=='succeeded' || deployment.applied?.sourceCommit!=='381f7ac' ||
        deployment.applied.images?.[0]?.digest!=='sha256:'+'d'.repeat(64) ||
        !staging?.applied || staging.applied.digest!==deployment.applied.digest)
      return new Response(null,{status:409});
    return new Response(`<!doctype html><html lang="en"><title>Published source</title><main>
      <h1>Product Engineering · Publishing candidate</h1><p>To adrian@studio.example</p>
      <p>${record}</p><p>${deployment.applied.images[0].digest}</p><a href="${origin+path}">${label}</a></main></html>`,
      {headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
  }
  if (event==='team-backups') {
    const {label,path,scenario,record}=studioMail[event];
    const app='product-engineering-workbench';
    if (source.scenario!=='spoke' || target.scenario!==scenario || !target.owner ||
        [source,target].some(w=>{
          const env=w.deployments.environments.get(app)?.find(e=>e.name==='staging');
          return w.installation.id!=='studio' || w.installation.role!=='spoke' ||
            w.session.installationId!=='studio' || w.session.subjectId!=='adrian' ||
            w.session.verifiedPrimaryEmail!=='adrian@studio.example' || w.writes.size ||
            !w.teams.some(t=>t.id==='product-engineering' && t.role==='owner') ||
            env?.state!=='healthy' || env.applied?.releaseId!=='0.3.9' ||
            env.applied.digest!=='sha256:'+'9'.repeat(64) ||
            !['latest','previous'].every((id,i)=>w.backups.points.some(p=>
              p.id===id && p.scope.installationId==='studio' && p.scope.teamId==='product-engineering' &&
              p.scope.appId===app && p.scope.environment==='staging' && p.status==='verified' &&
              p.capturedAt===['2026-12-25T14:41:00Z','2026-12-23T14:41:00Z'][i] &&
              p.pin?.releaseId===(i?'0.3.8':'0.3.9') && p.pin.digest==='sha256:'+(i?'8':'9').repeat(64)));
        })) return new Response(null,{status:409});
    return new Response(`<!doctype html><html lang="en"><title>Workbench</title><main>
      <h1>Product Engineering · Backups</h1><p>To adrian@studio.example</p>
      <p>${record}</p><a href="${origin+path}">${label}</a></main></html>`,{headers:{
      'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
  }
  if (event==='removed-directory' || event==='publisher-directory') {
    const {label,path,scenario,record}=studioMail[event];
    const removed=event==='removed-directory';
    const rejected=()=>new Response(null,{status:409});
    if (source===target || target.scenario!==scenario || [source,target].some(w=>
        w.installation.id!==(removed?'hub':'studio') || w.installation.role!==(removed?'hub':'spoke') ||
        w.session.installationId!==w.installation.id || w.session.subjectId!=='adrian' ||
        w.session.verifiedPrimaryEmail!=='adrian@studio.example' || w.writes.size ||
        !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner'))) return rejected();
    if (removed) {
      const change=source.change;
      if (source.scenario!=='team-after-removal' || source.owner || !target.owner ||
          change?.plan.id!=='remove-studio-sandbox' || change.plan.scope.spokeId!=='studio-sandbox' ||
          change.plan.scope.teamId!=='fractalsynapse' || change.approval?.digest!==change.plan.digest ||
          change.operation?.state!=='succeeded' || change.operation.planId!==change.plan.id ||
          target.spokes.length!==1 || target.spokes[0]?.id!=='fractal-studio' ||
          !source.spokes.some(s=>s.id==='fractal-studio' && s.site===target.spokes[0]?.site && s.state==='succeeded')) return rejected();
    } else if (source.scenario!=='edition-list' || source.editions.teamId!=='product-engineering' ||
        !source.teams.some(t=>t.id===source.editions.teamId && t.role==='owner') ||
        target.editions.teamId!=='fractalsynapse' ||
        !target.editions.listings.some(l=>l.slug==='field-notes' && l.status==='published' &&
          target.editions.releases.some(r=>r.id==='0.2.1' && r.listingId===l.id && r.status==='published'))) return rejected();
    return new Response(`<!doctype html><html lang="en"><title>Fractal Synapse</title><main>
      <h1>Fractal Synapse · ${removed?'Hub administrator':'Studio publisher'}</h1><p>To adrian@studio.example</p>
      <p>${record}</p><a href="${origin+path}">${label}</a></main></html>`,{headers:{
      'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
  }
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
