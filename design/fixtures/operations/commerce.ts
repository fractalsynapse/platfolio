import {recordDecision} from './decisions.ts';
import { decisions,decisionScenarios } from '../scenarios/decisions.ts';
import { outcomes } from '../../../packages/ui/src/content/outcomes.ts';
import { createHash } from 'node:crypto';
import { creditQuote, ends, usd } from '../entities/commerce.ts';
import type { World } from '../entities/world.ts';
import type { Model } from '../../nav/src/server/contracts.ts';
import type { DecisionSeed } from './decisions.ts';
import { changeFor } from './lifecycle.ts';
import { ok, denied, missing, problem } from './response.ts';

export const orderEvents={
  'checkout-expired':['1042-open','1042-expired','checkout_open','expired'],
  'checkout-pending':['1042-open','1042-processing','checkout_open','pending'],
  'payment-processing':['1042-processing','1042-paid','pending','processing'],
  'service-processing':['1062-service-request','1062-service-processing','pending','processing'],
  'release-refunded':['1042-purchased','1042-refunded','fulfilled','refunded'],
} as const;
export type OrderEvent=keyof typeof orderEvents;

function eventOrder(w:World,event:OrderEvent) {
  if (!Object.hasOwn(orderEvents,event)) return;
  const [source,,state]=orderEvents[event];
  const service=event==='service-processing';
  const id=service?'pf-1062':'pf-1042';
  const {teamId,orders,invoices}=w.commerce;
  const row=orders.get(id);
  if (w.scenario!=='commerce-orders-pf-'+source || w.installation.role!=='hub' ||
      w.session.installationId!==w.installation.id || w.session.subjectId!=='adrian' ||
      teamId!=='harbor-studio' || !w.teams.some(t=>t.id===teamId && t.role==='owner') ||
      !row || row.id!==id || row.teamId!==teamId || row.state!==state || row.offerRevision!==1 ||
      row.offerId!==(service?'workbench-service':'field-notes-021') || row.price.currency!=='usd' ||
      row.price.amountMinor!==(service?2500:100) || row.serviceDelivery) return;
  if (event==='release-refunded') {
    const invoice=invoices.get(id)?.[0];
    if (row.receiptId!=='receipt-pf-1042' || row.coverage?.state!=='active' ||
        row.coverage.teamId!==teamId || row.coverage.listingId!=='field-notes' ||
        !invoice || invoice.id!=='inv-1042' || invoice.state!=='paid' ||
        invoice.amount.amountMinor!==100 || invoice.amount.currency!=='usd') return;
  } else if (row.receiptId || row.coverage || invoices.has(id)) return;
  return row;
}

export function queueOrderEvent(w:World,event:OrderEvent) {
  if (w.commerce.orderEvent || !eventOrder(w,event)) return false;
  w.commerce.orderEvent=event;
  return true;
}

// The processor reports the customer credit and the marketplace fee
// separately. A status poll cannot synthesize either settlement.
export function refundEvent(w:World,event:string) {
  const change=w.change;
  const job=change?.operation;
  const id='refund-pf-1048';
  if (w.installation.role!=='hub' || w.commerce.teamId!=='fractalsynapse' ||
      !w.teams.some(t=>t.id==='fractalsynapse' && t.role==='owner') ||
      !change?.decision || change.plan.id!==id || change.plan.scope.teamId!==w.commerce.teamId ||
      change.plan.scope.installationId!==w.installation.id || change.approval?.planId!==id ||
      change.approval.digest!==change.plan.digest || job?.state!=='uncertain' || job.planId!==id ||
      job.id!==id || job.action!=='review_seller_refund' || job.blockers.length!==1 ||
      w.commerce.pending && w.commerce.pending.id!==id) return false;
  const entries=w.commerce.settlements;
  const rows=entries.filter(s=>s.orderId==='pf-1048');
  const sale=rows.find(s=>s.kind==='sale' && s.state==='paid');
  const fee=rows.find(s=>s.kind==='fee' && s.state==='paid');
  if (sale?.amount.amountMinor!==100 || sale.amount.currency!=='usd' ||
      fee?.amount.amountMinor!==10 || fee.amount.currency!=='usd') return false;
  const received=decisionScenarios['job-refund-pf-1048-fee-pending'].note;
  const expected=job.blockers[0]!.message;
  if (event==='customer-refunded' && expected===decisionScenarios['job-refund-pf-1048'].note && rows.length===2) {
    entries.push({...sale,id:'refund-pf-1048',kind:'refund'});
    recordDecision(change,change.decision,'uncertain',received);
    return true;
  }
  if (event!=='fee-reversed' || expected!==received || rows.length!==3 ||
      !rows.some(s=>s.kind==='refund' && s.state==='paid' && s.amount.currency==='usd' && s.amount.amountMinor===100)) return false;
  entries.push({...fee,id:'returned-pf-1048',state:'reversed'});
  w.commerce.pending=undefined;
  recordDecision(change,change.decision,'succeeded');
  return true;
}

export function settle(w:World) {
  const pending=w.commerce.pending;
  if (pending && pending.id===w.change?.operation?.id && w.change.operation.state==='succeeded') {
    pending.complete();
    w.commerce.pending=undefined;
  }
}

export function commerceOperation(w:World, operation:string, path:Record<string,string>, body:Record<string,string>, query:URLSearchParams) {
  const book=w.commerce;
  const {teamId,orders,subscriptions,offers,settlements} = book;
  const {origin} = w.installation;
  const sellerUrl = origin+'/dashboard/teams/'+teamId+'/seller';
  const order=orders.get(path.orderId??'');
  const offerId=path.offerId ?? body.offerId ?? '';
  const item=offers.find(offer=>offer.id===offerId);
  const subscription=subscriptions[0];
  const knownOffer = ['development-platfolio','workbench-service','coverage-90','field-notes-monthly','field-notes-021'].includes(offerId);
  const stale=problem(409,'The offer or current period has changed. Review it again.');
  const owner=w.installation.role==='hub' && path.teamId===teamId && w.teams.some(t=>t.id===teamId && t.role==='owner');
  function review(id:DecisionSeed['id'],details:string[],complete:()=>void) {
    const change=changeFor('review-'+id,w.installation,'2026-12-26T15:24:00Z');
    if (!change || !owner) return denied;
    change.plan.scope.teamId=teamId;
    change.plan.changes=details;
    if (id!=='refund-pf-1048' && id!=='resume-development-renewal' ||
        details[0]!==decisions[id].changes[0]) change.summary=details[0]!;
    change.plan.digest='sha256:'+createHash('sha256').update(JSON.stringify([teamId,id,details,w.revision])).digest('hex');
    book.pending={id,complete};
    w.change=change;
    return ok(change.plan,201);
  }
  function quote(quantity:number):Model['OfferPreview'] {
    const credits=offerId==='development-platfolio';
    const service=offerId==='workbench-service';
    const covered=offerId==='field-notes-021' && [...orders.values()].some(row=>
      row.teamId===teamId && row.state==='fulfilled' && row.receiptId &&
      (row.coverage?.initialReleaseId==='0.2.1' || row.coverage?.coveredReleaseIds?.includes('0.2.1')));
    return {teamId,offerId,offerRevision:1,price:credits?usd(quantity*50):service?usd(2500):offerId==='coverage-90'?usd(500):
      offerId==='field-notes-monthly'?usd(200):usd(100),eligibility:covered?'already_covered':'eligible',
      billingInterval:credits || offerId==='field-notes-monthly'?'month':'once',
      ...(covered && {blockers:[{code:'precondition_failed',message:'Your team already acquired this release.'}]}),
      ...(credits?{developmentCredits:creditQuote(quantity)}:service?{}:{initialReleaseId:'0.2.1'})};
  }
  switch(operation) {
    case 'listOrders': return owner?ok({items:[...orders.values()]}):denied;
    case 'getOrder':return owner?ok(order):denied;
    case 'listOrderInvoices':return owner && order?ok({items:book.invoices.get(order.id)??[]}):missing;
    case 'quoteOffer':return !knownOffer?missing:owner?ok(quote(Number(query.get('paidCreditQuantity')??50))):denied;
    case 'startCheckout': {
      if (!owner) return denied;
      if (!knownOffer) return missing;
      const terms=quote(Number(body.paidCreditQuantity??50));
      const price=body.expectedPrice as unknown as Model['Price'];
      if (terms.eligibility!=='eligible' || Number(body.offerRevision)!==terms.offerRevision ||
        price.amountMinor!==terms.price.amountMinor || price.currency!==terms.price.currency) return stale;
      const id=terms.developmentCredits && !orders.has('development-inv-1042')
        ? 'development-inv-1042' : 'pf-'+(1100+orders.size);
      const created:Model['Order']={teamId,id,offerId,offerRevision:1,state:'checkout_open',price,
        checkout:{rel:'checkout',href:'https://checkout.stripe.com/pay/'+id},
        ...(terms.developmentCredits && {developmentCredits:terms.developmentCredits})};
      orders.set(id,created);
      return ok(created);
    }
    case 'reconcileOrder': {
      if (!owner || !order) return missing;
      if (book.orderEvent) {
        const event=book.orderEvent;
        if (eventOrder(w,event)!==order) return stale;
        if (event==='release-refunded') {
          order.coverage!.state='revoked';
          book.invoices.get(order.id)![0]!.state='refunded';
        }
        // An intermediate observation cannot also deliver a paid receipt.
        order.state=orderEvents[event][3];
        book.orderEvent=undefined;
        return ok(order);
      }
      const fact=book.settlementsDue.get(order.id);
      if (fact) {
        const paid=fact.invoice;
        if (fact.offerId!==order.offerId || order.teamId!==teamId ||
            paid && (paid.state!=='paid' || paid.amount.amountMinor!==order.price.amountMinor ||
              paid.amount.currency!==order.price.currency)) return stale;
        if (order.renewal?.state==='past_due') {
          const open=book.invoices.get(order.id)?.find(item=>item.id===paid?.id);
          if (!paid || !open || open.state!=='open' || !order.coverage || !order.receiptId) return stale;
          const team=w.teams.find(t=>t.id===teamId);
          if (!team) return missing;
          delete open.paymentRecovery;
          Object.assign(open,paid);
          order.renewal={state:'renewing',paidThrough:ends,nextCharge:order.price,nextChargeAt:ends};
          Object.assign(order.coverage,{state:'active',endsAt:ends});
          const recordedAt='2026-12-26T15:24:00Z';
          const id='payment-recovered-'+paid.id;
          book.paymentResult={
            id,recordedAt,type:'action_completed',actor:w.session.subjectId,
            target:{teamId,installationId:w.installation.id},summary:outcomes.payment(order.id),
            link:{rel:'result',href:origin+'/dashboard/teams/'+encodeURIComponent(team.slug)+'/orders/'+encodeURIComponent(order.id)},
            evidence:{source:'platfolio',result:'verified',freshness:'current',observedAt:recordedAt},
          };
          w.session.recentResult={teamId,eventId:id};
        } else {
          if (!['pending','processing'].includes(order.state)) return stale;
          if (fact.service && order.offerId==='workbench-service')
            order.serviceDelivery={rel:'service',href:fact.service};
          else if (paid && order.offerId==='field-notes-021') {
            order.receiptId='receipt-'+order.id;
            order.coverage={teamId,listingId:'field-notes',state:'active',endsAt:ends,initialReleaseId:'0.2.1'};
            book.invoices.set(order.id,[paid]);
          } else return stale;
          order.state='fulfilled';
        }
        book.settlementsDue.delete(order.id);
        return ok(order);
      }
      // An open checkout or service request has no settlement until the
      // processor reports one, even if the buyer checks more than once.
      if ((w.scenario==='commerce-orders-pf-1042-open' && order.id==='pf-1042') ||
          (w.scenario==='commerce-orders-pf-1062-service-request' && order.id==='pf-1062')) return ok(order);
      if (order.state==='processing' || order.state==='pending') {
        order.state='fulfilled';
        if (order.offerId==='workbench-service') order.serviceDelivery={rel:'service',href:origin+'/payments/service'};
        else if (order.offerId==='development-platfolio') {
          const quantity=order.developmentCredits?.paidCreditQuantity??50;
          book.budget.paidCredits=quantity;
          book.budget.usable=book.budget.freeCredits+quantity-book.budget.reserved-book.budget.allocated-book.budget.supportUsed;
          subscriptions.splice(0,subscriptions.length,{id:'development',projectId:'platfolio',status:'active',
            capacity:quantity,nextCapacity:quantity,nextCreditTerms:creditQuote(quantity),renewsAt:ends,revision:1});
        } else {
          order.receiptId='receipt-'+order.id;
          order.coverage={teamId,listingId:'field-notes',state:'active',endsAt:ends};
          if (order.offerId==='field-notes-monthly') order.renewal={state:'renewing',nextCharge:order.price,nextChargeAt:ends};
        }
        book.invoices.set(order.id,[{id:'inv-'+order.id,state:'paid',amount:order.price,periodStartsAt:'2026-12-26T15:24:00Z'}]);
      }
      return ok(order);
    }
    case 'planCoverageRenewal':
      if (!order?.renewal) return missing;
      return review('cancel-field-notes-renewal',['Stop renewal for '+order.id+'.','Keep all releases acquired before the end of the term.'],
        ()=>{order.renewal={state:'ending',paidThrough:ends};});
    case 'listSubscriptions':return owner?ok({items:subscriptions}):denied;
    case 'planSubscription': {
      if (!subscription || subscription.id!==path.subscriptionId || Number(body.expectedRevision)!==subscription.revision) return stale;
      const stop=body.action==='stop_renewal';
      const count=stop?0:Number(body.paidCreditQuantity);
      if (body.action==='resume_renewal' && subscription.status!=='ending') return stale;
      const resume=body.action==='resume_renewal' && count===subscription.capacity;
      return review(stop?'stop-development-renewal':body.action==='resume_renewal'?'resume-development-renewal':'change-development-capacity',
        resume?[...decisions['resume-development-renewal'].changes]:[count+' paid credits next month · $'+(count/2).toFixed(2),'Current credits remain available until '+book.budget.endsAt.slice(0,10)+'.'],
        ()=>{subscription.nextCapacity=count;subscription.status=stop?'ending':'active';subscription.revision=(subscription.revision??0)+1;
          if (stop) delete subscription.nextCreditTerms;else subscription.nextCreditTerms=creditQuote(count);});
    }
    case 'getTeamCredits':return owner && path.projectId===book.budget.projectId?ok(book.budget):denied;
    case 'getContributorPreference':return owner?ok(book.contributor):denied;
    case 'setContributor':
      if (!owner) return denied;
      book.contributor=body as unknown as Model['ContributorWrite'];
      w.contributors=w.contributors.filter(row=>row.team!==teamId);
      if (book.contributor.listed && book.contributor.profile) w.contributors.push({team:teamId,tier:1,profile:book.contributor.profile});
      return ok(book.contributor);
    case 'getSeller':return owner?ok(book.seller):denied;
    case 'beginSellerOnboarding':return owner?ok({id:'onboard',href:'https://connect.stripe.com/setup/s/onboard',expiresAt:'2099-01-01T00:00:00Z'}):denied;
    case 'listSellerSettlements':return owner?ok({items:settlements}):denied;
    case 'listSellerOffers':return owner?ok({items:offers}):denied;
    case 'draftOffer': {
      if (!owner || book.seller.status!=='ready') return denied;
      const {serviceDelivery:_,...fields}=body;
      const offer:Model['Offer']={...fields as unknown as Model['OfferTerms'],id:'draft-'+offers.length,revision:1,state:'draft',seller:book.publisher};
      offers.unshift(offer);
      return ok(offer,201);
    }
    case 'planOfferChange': {
      if (!item || Number(body.revision)!==item.revision) return stale;
      const active=body.action==='activate';
      return review(active?'activate-field-notes-021':'pause-field-notes-offers',
        [item.terms,active?'Open this price for new orders.':'Pause checkout and retain existing receipts.'],
        ()=>{item.state=active?'active':'inactive';item.revision++;});
    }
    case 'planSellerDisconnect':return review('disconnect-stripe-seller',['Disconnect the sandbox seller.',sellerUrl],
      ()=>{book.seller.status='disconnected';book.seller.chargesEnabled=false;offers.forEach(o=>o.state='inactive');});
    case 'planRefund': {
      const payment=settlements.find(row=>row.kind==='sale' && row.orderId===body.orderId);
      if (!payment) return missing;
      const amount=Number(body.amountMinor??payment.amount.amountMinor);
      if (amount>payment.amount.amountMinor || settlements.some(row=>row.kind==='refund' && row.orderId===body.orderId)) return stale;
      return review(amount<payment.amount.amountMinor?'partially-refund-pf-1064':'refund-pf-1048',
        payment.orderId==='pf-1048' && amount===payment.amount.amountMinor
          ? [...decisions['refund-pf-1048'].changes]
          : ['Return $'+(amount/100).toFixed(2)+' on '+body.orderId+'.','Confirm the matching fee reversal.'],()=>{
          settlements.unshift({...payment,id:'refund-'+payment.id,kind:'refund',amount:usd(amount)},
            {...payment,id:'returned-'+payment.id,kind:'fee',state:'reversed',amount:usd(Math.round(amount/10))});
        });
    }
  }
}
