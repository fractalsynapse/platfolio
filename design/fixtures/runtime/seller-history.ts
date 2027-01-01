import type {World} from '../entities/world.ts';
import {isDeepStrictEqual} from 'node:util';

const path='/dashboard/teams/fractalsynapse/seller';
export const onboardingViews=['dashboard-teams-fractalsynapse-seller-connect-c977e3c3',
  'dashboard-teams-fractalsynapse-seller-not-connected-f722934f'] as const;
export const sellerHistory={
  'seller-not-connected':{label:'Fractal Synapse · First Stripe account invitation',path,
    scenario:'commerce-seller-not-connected',destination:onboardingViews[1]},
  'seller-ready':{label:'Fractal Synapse · Verified Stripe account and first offer',path,scenario:'commerce-seller-ready',
    destination:'dashboard-teams-fractalsynapse-seller-ready-9ceb5435'},
  'seller-draft-saved':{label:'Fractal Synapse · Field Notes draft receipt',path,scenario:'commerce-seller-draft-saved',
    destination:'dashboard-teams-fractalsynapse-seller-draft-saved-4eb7af27'},
  'seller-active-offer':{label:'Fractal Synapse · Active Field Notes one-time offer',path,scenario:'commerce-seller-active-offer',
    destination:'dashboard-teams-fractalsynapse-seller-active-offer-56e1a375'},
  'seller-disconnected':{label:'Fractal Synapse · Settlement history after Stripe disconnection',path,scenario:'commerce-seller-disconnected',
    destination:'dashboard-teams-fractalsynapse-seller-disconnected-0e60dc85'},
} as const;
type Entry=keyof typeof sellerHistory;
export function sellerHistoryNotice(key:string):key is Entry {return Object.hasOwn(sellerHistory,key);}
export const ledger='PF-1042 · Sale $1.00 · Fee $0.10';

// Historical owner mail opens a separate statement without changing the current seller account.
export function sellerHistoryMessage(source:World,target:World,key:Entry,origin:string) {
  const {scenario,label}=sellerHistory[key];
  const {teamId,publisher,seller,offers,settlements,mode}=target.commerce;
  const first=key==='seller-not-connected';
  const ready=!first && key!=='seller-disconnected';
  const offer=offers[0];
  const entries=settlements.map(t=>[t.orderId,t.kind,t.amount.amountMinor,t.amount.currency,t.state]);
  if (source===target || source.scenario!=='hub' || target.scenario!==scenario || mode!==key ||
      teamId!=='fractalsynapse' || publisher.handle!==teamId || [source,target].some(w=>
        w.installation.role!=='hub' || w.installation.id!=='hub' || w.session.installationId!=='hub' ||
        w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
        !w.teams.some(t=>t.id===teamId && t.role==='owner') || w.writes.size) ||
      !isDeepStrictEqual(entries,first?[]:[['pf-1042','sale',100,'usd','paid'],['pf-1042','fee',10,'usd','paid']]) ||
      seller.status!==(ready?'ready':first?'not_connected':'disconnected') || seller.commerceMode!=='sandbox' ||
      seller.chargesEnabled!==ready || seller.payoutsEnabled!==ready || offers.length!==(ready?1:0) ||
      (ready && (offer?.id!=='field-notes-021' || offer.seller.handle!==teamId || offer.revision!==1 ||
        offer.kind!=='release' || offer.releaseId!=='0.2.1' || offer.listingId!=='field-notes' ||
        offer.interval!=='once' || offer.terms!=='Field Notes 0.2.1 · One-time purchase' ||
        offer.state!==(key==='seller-active-offer'?'active':'draft') ||
        offer.price.currency!=='usd' || offer.price.amountMinor!==100))) return new Response(null,{status:409});
  return new Response(`<!doctype html><html lang="en"><title>Seller statement</title><main>
    <h1>Fractal Synapse · Seller history</h1><p>To adrian@studio.example</p>
    <p>${first?'No offers or settlements':ledger}</p><a href="${origin+path}">${label}</a></main></html>`,
    {headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}});
}
