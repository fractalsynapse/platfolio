import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import type {World} from '../entities/world.ts';
import {begins,usd,commerce} from '../entities/commerce.ts';
import {outcomes} from '../../../packages/ui/src/content/outcomes.ts';

const manage='commerce-seller-manage-platform-offers';
const sales='commerce-seller-sales';
const base='commerce-seller';
export const sellerPath='/dashboard/teams/fractalsynapse/seller';
export const sellerViews=['dashboard-teams-fractalsynapse-seller-manage-platform-offers-682ff420',
  'dashboard-teams-fractalsynapse-seller-sales-04692dee'];
export const sellerEvents={
  'seller-pricing':['hub',base,'Review both Field Notes pricing plans','Fractal Synapse · Field Notes pricing'],
  'cedar-sale':[base,'commerce-seller-sales-pf-1048','Inspect the Cedar Studio sale','PF-1048 · $1.00 less $0.10'],
  'partial-requested':[base,'commerce-seller-partial-pending','Inspect the pending partial return','PF-1064 · $0.40 refund and $0.04 fee pending'],
  'release-form':[base,'commerce-seller-new-offer','Open the Field Notes pricing request','Field Notes · Release 0.2.1'],
  'service-form':[base,'commerce-seller-new-service-offer','Open the Workbench service pricing request','Workbench · Service delivery'],
  'monthly-active':['commerce-seller-active-offer',manage,'Inspect active monthly pricing','field-notes-monthly · $2.00 per month'],
  'sale-posted':[base,sales,'Inspect the new sale and fee','PF-1042 · $1.00 less $0.10'],
  'sale-breakdown':[sales,'commerce-seller-sales-pf-1042','Read the PF-1042 breakdown','PF-1042 · sale and processing fee'],
  'sale-disputed':[sales,'commerce-seller-disputed-sale','Inspect the open dispute','PF-1042 · $1.00 disputed'],
  'payout-failed':['commerce-seller-disputed-sale','commerce-seller-financial-exceptions','Inspect the failed payout with the open dispute','Payout 231 · $0.90 failed'],
  'payout-paid':[sales,'commerce-seller-payouts','Inspect the settled payout','Payout 231 · $0.90 paid'],
  'payout-detail':['commerce-seller-payouts','commerce-seller-payouts-231','Inspect the payout reconciliation','Payout 231 · PF-1042'],
  'stripe-due':[manage,'commerce-seller-requirements-due','Inspect outstanding account requirements','Stripe · Representative and bank account'],
  'stripe-limited':['commerce-seller-requirements-due','commerce-seller-restricted','Inspect paused processing','Stripe · Verification pending'],
  'stripe-cleared':['commerce-seller-restricted','commerce-seller-reverified','Inspect completed verification','Stripe · Charges and payouts enabled'],
  'offers-paused':[manage,'commerce-seller-manage-paused-offers','Inspect offers after the publisher paused sales','Field Notes · Both plans inactive'],
  'pause-detail':['commerce-seller-manage-paused-offers','commerce-seller-offer-paused','Read the pause confirmation','Field Notes · Existing orders retained'],
  'partial-paid':['commerce-seller-partial-pending','commerce-seller-partial-confirmed','Inspect the partial refund settlement','PF-1064 · $0.40 returned and $0.04 fee reversed'],
} as const;
export type SellerEvent=keyof typeof sellerEvents;
export function statementPath(event:SellerEvent) {
  return sellerPath+(event==='release-form'?'?listingId=field-notes':event==='service-form'?'?listingId=workbench':'');
}
const teamId='fractalsynapse';
export const sellerScope='Fractal Synapse · Stripe sandbox';
const recordedAt='2026-12-26T15:24:00Z';
function authorized(w:World,event:SellerEvent) {
  return Object.hasOwn(sellerEvents,event) && w.scenario===sellerEvents[event][0] &&
    w.installation.role==='hub' && w.installation.id==='hub' && w.session.installationId==='hub' &&
    w.session.subjectId==='adrian' && w.session.verifiedPrimaryEmail==='adrian@studio.example' &&
    w.teams.some(t=>t.id===teamId && t.role==='owner') && w.commerce.teamId===teamId &&
    w.commerce.publisher.handle===teamId && !w.writes.size && !w.commerce.pending;
}
// Compare each observed statement with the independent catalog ledger, including
// the source ledger when two different histories end at the same presentation.
export function expectedStatement(event:SellerEvent) {
  const [from,to]=sellerEvents[event];
  return [from,to].map(key=>snapshot(commerce(key,'http://127.0.0.1'))).join('/');
}
function snapshot({seller,offers,settlements}:World['commerce']) {
  return createHash('sha256').update(JSON.stringify({seller,offers,settlements})).digest('hex');
}
export function notifySeller(w:World,event:SellerEvent) {
  if (!authorized(w,event) || w.commerce.statement || w.commerce.paymentResult || w.session.recentResult) return false;
  const book=w.commerce;
  const {seller,offers,settlements}=book;
  const paused=event==='pause-detail';
  const status=event==='stripe-limited'?'requirements_due':event==='stripe-cleared'?'restricted':'ready';
  const partial=event==='partial-paid';
  const order=partial || event==='partial-requested'?'pf-1064':event==='cedar-sale'?'pf-1048':'pf-1042';
  const row=(kind:'sale'|'fee'|'refund'|'dispute'|'payout',amount:number,state:'paid'|'open'|'pending'|'failed'|'reversed')=>({
    id:kind+'-'+(kind==='payout'?'231':order),amount:usd(amount),observedAt:begins,kind,state,...(kind==='payout'?{}:{orderId:order})});
  const expected=w.scenario===base || event==='seller-pricing'?[]:[row('sale',100,'paid'),row('fee',10,'paid')];
  if (event==='payout-failed') expected.push(row('dispute',100,'open'));
  if (event==='payout-detail') expected.push(row('payout',90,'paid'));
  if (partial) expected.push(row('refund',40,'pending'),row('fee',4,'pending'));
  if (!isDeepStrictEqual(settlements,expected) || seller.status!==status || seller.commerceMode!=='sandbox' ||
      seller.chargesEnabled!==(status==='ready') || seller.payoutsEnabled!==(status==='ready') ||
      offers.length!==(event==='monthly-active'?1:2) || offers.some((o,i)=>o.seller.handle!==teamId ||
        o.listingId!=='field-notes' || o.kind!=='release' || o.state!==(paused?'inactive':'active') ||
        o.id!==(i?'field-notes-monthly':'field-notes-021') || o.interval!==(i?'month':'once') ||
        o.price.currency!=='usd' || o.price.amountMinor!==(i?200:100))) return false;
  const before=snapshot(w.commerce);
  let summary:string|undefined;
  switch (event) {
    case 'seller-pricing': break;
    case 'cedar-sale':
      settlements.push(row('sale',100,'paid'),row('fee',10,'paid'));
      summary=outcomes.sale(order);
      break;
    case 'partial-requested':
      settlements.push(row('sale',100,'paid'),row('fee',10,'paid'),row('refund',40,'pending'),row('fee',4,'pending'));
      break;
    case 'release-form':
    case 'service-form': {
      const listingId=event==='release-form'?'field-notes':'workbench';
      if (!w.listings.some(l=>l.id===listingId && l.status==='published') ||
          (event==='release-form' && !w.releases.some(r=>r.listingId===listingId && r.version==='0.2.1' && r.status==='published'))) return false;
      break;
    }
    case 'monthly-active':
      offers.push({id:'field-notes-monthly',listingId:'field-notes',kind:'release',revision:1,state:'active',
        seller:book.publisher,price:usd(200),interval:'month',benefit:'maintenance_coverage',
        terms:'Field Notes · Monthly updates. Cancel before the next charge.'});
      break;
    case 'sale-posted': settlements.push(row('sale',100,'paid'),row('fee',10,'paid'));break;
    case 'sale-breakdown': summary=outcomes.sale(order);break;
    case 'sale-disputed': settlements.push(row('dispute',100,'open'));break;
    case 'payout-failed': settlements.push(row('payout',90,'failed'));break;
    case 'payout-paid': settlements.push(row('payout',90,'paid'));break;
    case 'payout-detail': summary=outcomes.payout('231',[order]);break;
    case 'stripe-due':
    case 'stripe-limited':
      seller.status=event==='stripe-due'?'requirements_due':'restricted';
      seller.chargesEnabled=seller.payoutsEnabled=false;
      seller.requirements=[event==='stripe-due'?'Verify the representative and bank account.':'Payment processing is paused pending verification.'];
      break;
    case 'stripe-cleared':
      seller.status='ready';
      seller.chargesEnabled=seller.payoutsEnabled=true;
      delete seller.requirements;
      summary=outcomes.seller;
      break;
    case 'offers-paused': for (const offer of offers) offer.state='inactive';break;
    case 'pause-detail': summary=outcomes.paused(offers.length);break;
    case 'partial-paid': settlements[2]!.state='paid';settlements[3]!.state='reversed';break;
  }
  if (summary) {
    const id='result-'+sellerEvents[event][1];
    book.paymentResult={id,recordedAt,type:'action_completed',actor:w.session.subjectId,target:{teamId,installationId:'hub'},
      summary,link:{rel:'result',href:w.installation.origin+sellerPath},
      evidence:{source:'platfolio',result:'verified',freshness:'current',observedAt:recordedAt}};
    w.session.recentResult={teamId,eventId:id};
  }
  book.statement={event,before,after:snapshot(w.commerce)};
  return true;
}
export function sellerReceipt(w:World,event:SellerEvent) {
  const receipt=w.commerce.statement;
  if (!authorized(w,event) || receipt?.event!==event || receipt.after!==snapshot(w.commerce)) return;
  const [,,label,reference]=sellerEvents[event];
  return {label,reference,scope:sellerScope,subject:'Seller activity',summary:'Review the recorded provider and publisher activity.',
    digest:receipt.before+'/'+receipt.after,path:statementPath(event)};
}
