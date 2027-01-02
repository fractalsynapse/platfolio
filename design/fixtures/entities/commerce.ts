import type { Model } from '../../nav/src/server/contracts.ts';
import { commerceScenarios } from '../scenarios/commerce.ts';

export const usd = (amountMinor:number):Model['Price'] => ({amountMinor,currency:'usd'});
export const begins='2026-12-01T00:00:00Z';
export const ends='2027-01-01T00:00:00Z';
export const creditQuote = (quantity:number):Model['DevelopmentCreditQuote'] => ({
  paidCreditQuantity:quantity,unitAmountMinor:50,monthlyPrice:usd(quantity*50),effectiveAt:ends,
});

export function commerce(scenario:string,origin:string) {
  const context = commerceScenarios[scenario as keyof typeof commerceScenarios];
  const teamId:string = scenario==='priorities-northstar'?'northstar-studio':
    scenario.startsWith('priorities-')?'harbor-studio':context?.team ?? 'fractalsynapse';
  const mode = scenario==='checkout-paused' ? scenario : context ? scenario.slice('commerce-'.length) : '';
  const due = mode.endsWith('payment-due');
  const ending = mode.endsWith('-ending') || mode==='development-credits-resume';
  const canceled = mode.endsWith('canceled');
  // A subscription refund does not refund unrelated marketplace orders.
  const refunded = mode.endsWith('refunded') && !mode.startsWith('development-');
  const newPlan = ['new','choose-plan','credits-purchase','credits-quantity'].some(k=>mode==='development-'+k);
  const pending = mode==='development-scheduled-review' || mode.endsWith('scheduled') || mode.endsWith('credits-pending');
  const paid = newPlan || due || mode.endsWith('refunded') || pending ? 0 : 50;
  const quantity = ending ? 0 : (mode.endsWith('changed') || mode==='development-fractal-review-100') ? 100 : 50;
  const budget:Model['Credits'] = {periodId:'december-2026',projectId:'platfolio',freeCredits:100,paidCredits:paid,
    usable:100+paid,allocated:0,reserved:0,supportUsed:0,revision:1,startsAt:begins,endsAt:ends};
  const invoice = (id:string,amount:number,unpaid=false):Model['OrderInvoice'] => ({
    id,amount:usd(amount),state:unpaid?'open':refunded?'refunded':'paid',periodStartsAt:begins,periodEndsAt:ends,
    ...(unpaid && {paymentRecovery:{rel:'payment',href:origin+'/payments/'+id}}),
  });
  const subscriptions:Model['Subscription'][] = newPlan?[]:[{
    id:'development',projectId:'platfolio',status:ending?'ending':pending?'pending':due?'past_due':'active',
    capacity:paid,nextCapacity:quantity,renewsAt:ends,revision:1,cycleId:budget.periodId,
    ...(due && {outstandingInvoice:invoice('development',2500,true)}),
    ...(quantity && {nextCreditTerms:creditQuote(quantity)}),
  }];
  const contributor:Model['ContributorWrite'] = {listed:mode.endsWith('contributor-published'),
    profile:{handle:teamId,displayName:teamId==='harbor-studio'?'Harbor Studio':'Fractal Synapse',public:true,bio:'We build and maintain open platforms.'}};
  const orders = new Map<string, Model['Order']>();
  const invoices = new Map<string, Model['OrderInvoice'][]>();
  function put(id:string,offerId:string,price:number,state:Model['Order']['state']) {
    const order:Model['Order']={teamId,id,offerRevision:1,state,price:usd(price),offerId};
    orders.set(id,order);
    return order;
  }
  if (['development-credits-payment-due','development-credits-payment-recovered','development-credits-invoice-refunded'].includes(mode)) {
    const order=put('development','development-platfolio',2500,'fulfilled');
    const entry=subscriptions[0]!.outstandingInvoice ?? invoice(order.id,2500);
    if (mode==='development-credits-invoice-refunded') entry.state='refunded';
    invoices.set(order.id,[entry]);
  }
  if (mode.startsWith('development-invoice') || mode==='development-payment-due') {
    const recovered=mode==='development-invoice-recovered';
    const january=mode==='development-invoices'||recovered||due;
    const current=mode==='development-invoice-refunded'?'INV-1101':january?'INV-1301':'INV-1201';
    const subscription=subscriptions[0]!;
    const order=put('development','development-platfolio',2500,'fulfilled');
    const records:Model['OrderInvoice'][]=[
      {...invoice('INV-1301',2500),periodStartsAt:ends,periodEndsAt:'2027-02-01T00:00:00Z',state:recovered?'paid':'open'},
      {...invoice('INV-1201',2500),state:'paid'},
      {...invoice('INV-1101',2500),periodStartsAt:'2026-11-01T00:00:00Z',periodEndsAt:begins,state:'refunded'},
    ];
    const cycle=records.findIndex(row=>row.id===current);
    const active=records[cycle]!;
    invoices.set(order.id,records.slice(cycle));
    budget.periodId=['january-2027','december-2026','november-2026'][cycle]!;
    budget.startsAt=active.periodStartsAt!;
    budget.endsAt=active.periodEndsAt!;
    budget.paidCredits=active.state==='paid'?50:0;
    budget.usable=budget.freeCredits+budget.paidCredits;
    subscription.cycleId=budget.periodId;
    subscription.renewsAt=budget.endsAt;
    subscription.capacity=budget.paidCredits;
    if (subscription.nextCreditTerms) subscription.nextCreditTerms.effectiveAt=budget.endsAt;
    if (active.state==='open') {
      active.paymentRecovery={rel:'payment',href:origin+'/payments/development'};
      subscription.status='past_due';
      subscription.outstandingInvoice=active;
    }
  }
  // Provider facts that have arrived but have not yet been reconciled into
  // the buyer's order. They are never inferred from a browser redirect.
  const settlementsDue = new Map<string, {offerId:string; invoice?:Model['OrderInvoice']; service?:string}>();
  const release = put('pf-1042','field-notes-021',100,
    mode.endsWith('-open')?'checkout_open':mode.endsWith('-expired')?'expired':mode.endsWith('1042-refunded')?'refunded':
    mode.endsWith('1042-paid')?'processing':mode.endsWith('1042-processing')?'pending':'fulfilled');
  if (release.state==='pending' || release.state==='processing')
    settlementsDue.set(release.id,{offerId:release.offerId, invoice:invoice('inv-1042',100)});
  if (release.state==='fulfilled' || release.state==='refunded') {
    release.receiptId='receipt-pf-1042';
    release.coverage={teamId,listingId:'field-notes',state:release.state==='refunded'?'revoked':mode.endsWith('coverage-ended')?'expired':'active',
      endsAt:mode.endsWith('coverage-ended')?begins:ends,initialReleaseId:'0.2.1'};
    invoices.set(release.id,[invoice('inv-1042',100)]);
  }
  const renewal = put('pf-1051','field-notes-monthly',200,'fulfilled');
  const late = due && mode.startsWith('orders');
  if (late) settlementsDue.set(renewal.id,{offerId:renewal.offerId,invoice:invoice(renewal.id,200)});
  renewal.receiptId='receipt-pf-1042';
  renewal.renewal={state:late?'past_due':canceled?'ending':'renewing',paidThrough:late?begins:ends,
    ...(!late && !canceled && {nextCharge:usd(200),nextChargeAt:ends})};
  renewal.coverage={teamId,listingId:'field-notes',state:late?'expired':'active',endsAt:late?begins:ends};
  invoices.set(renewal.id,[invoice(renewal.id,200,late)]);
  const renewed=put('pf-1059','coverage-90',500,'fulfilled');
  renewed.coverage={teamId,listingId:'field-notes',state:'active',endsAt:'2027-04-01T00:00:00Z'};
  const service=put('pf-1062','workbench-service',2500,mode.endsWith('service-processing')?'processing':mode.endsWith('service-request')?'pending':'fulfilled');
  if (service.state==='processing')
    settlementsDue.set(service.id,{offerId:service.offerId,service:origin+'/payments/service'});
  if (service.state==='fulfilled') service.serviceDelivery={rel:'service',href:origin+'/payments/service'};
  // Alternate pre-upgrade statement. An earlier purchase is retained, but
  // its expired maintenance never covered the quoted 0.2.1 release.
  if (mode==='orders-review') {
    release.offerId='field-notes-020';
    for (const row of [release,renewal,renewed]) {
      row.coverage={teamId,listingId:'field-notes',state:'expired',endsAt:begins,
        initialReleaseId:'0.2.0',coveredReleaseIds:['0.2.0']};
    }
    renewal.renewal={state:'ending',paidThrough:begins};
    for (const id of [release.id,renewal.id]) {
      for (const bill of invoices.get(id)??[]) {
        bill.periodStartsAt='2026-11-01T00:00:00Z';
        bill.periodEndsAt=begins;
      }
    }
  }
  if (pending) put('development-inv-1042','development-platfolio',2500,'processing');
  const sellerStatus:Model['Seller']['status'] = mode.endsWith('requirements-due')?'requirements_due':
    mode.endsWith('disconnected')?'disconnected':mode.endsWith('restricted')?'restricted':
    ['seller-not-connected','seller-connect'].includes(mode)?'not_connected':'ready';
  const seller:Model['Seller'] = {status:sellerStatus,commerceMode:'sandbox',chargesEnabled:sellerStatus==='ready',
    payoutsEnabled:sellerStatus==='ready',...(sellerStatus==='requirements_due' && {requirements:['Verify the representative and bank account.']}),
    ...(sellerStatus==='restricted' && {requirements:['Payment processing is paused pending verification.']})};
  const publisher:Model['Profile']={displayName:'Fractal Synapse',handle:'fractalsynapse',public:true};
  const offers:Model['Offer'][] = [];
  const state=mode.includes('paused')?'inactive':mode.endsWith('draft-saved') || mode==='seller-ready'?'draft':'active';
  if (!['not_connected','disconnected'].includes(sellerStatus)) {
    offers.push({id:'field-notes-021',listingId:'field-notes',kind:'release',releaseId:'0.2.1',revision:1,state,
      seller:publisher,price:usd(100),interval:'once',terms:'Field Notes 0.2.1 · One-time purchase',benefit:'release_access'});
    if (state!=='draft' && mode!=='seller-active-offer') offers.push({id:'field-notes-monthly',listingId:'field-notes',
      kind:'release',revision:1,state,seller:publisher,price:usd(200),interval:'month',benefit:'maintenance_coverage',
      terms:'Field Notes · Monthly updates. Cancel before the next charge.'});
  }
  const releaseDraft=mode==='seller-saved-release';
  const serviceDraft=mode==='seller-saved-service';
  if (releaseDraft || serviceDraft) {
    const draft={id:'draft-2',revision:1,state:'draft',seller:publisher,interval:'once'} as const;
    offers.unshift(releaseDraft ? {...draft,listingId:'field-notes',kind:'release',releaseId:'0.2.1',
      benefit:'release_access',price:usd(100),terms:'Field Notes 0.2.1 · Exact release access'} :
      {...draft,listingId:'workbench',kind:'service',benefit:'service_delivery',price:usd(2500),
        terms:'Workbench · One service delivery'});
  }
  const settlements:Model['Settlement'][]=[];
  const add = (kind:Model['Settlement']['kind'],amount:number,status:Model['Settlement']['state'],orderId?:string) =>
    settlements.push({id:kind+'-'+(orderId??'231'),amount:usd(amount),observedAt:begins,kind,state:status,...(orderId && {orderId})});
  if (['review-refund-pf-1048','job-refund-pf-1048','job-refund-pf-1048-fee-pending'].includes(scenario)) {
    add('sale',100,'paid','pf-1048');
    add('fee',10,'paid','pf-1048');
    if (scenario.endsWith('-fee-pending')) add('refund',100,'paid','pf-1048');
  }
  if (mode.startsWith('seller-') && !releaseDraft && !serviceDraft && !['seller-connect','seller-not-connected','seller-new-offer','seller-new-service-offer'].includes(mode)) {
    const partial=mode.includes('partial');
    const order=partial?'pf-1064':mode.includes('pf-1048')?'pf-1048':'pf-1042';
    add('sale',100,'paid',order);
    add('fee',10,'paid',order);
    if (mode.includes('disputed') || mode.includes('exceptions')) add('dispute',100,'open',order);
    if (mode.includes('exceptions')) add('payout',90,'failed');
    if (mode.includes('payouts')) add('payout',90,'paid');
    if (refunded || partial) {
      add('refund',partial?40:100,mode.endsWith('pending')?'pending':'paid',order);
      add('fee',partial?4:10,mode.endsWith('pending')?'pending':'reversed',order);
    }
  }
  return {statement:undefined as {event:import('../operations/seller-notice.ts').SellerEvent;before:string;after:string}|undefined,
    orderEvent:undefined as import('../operations/commerce.ts').OrderEvent|undefined,teamId,checkoutPaused:mode==='checkout-paused',paymentResult:undefined as Model['Event']|undefined,settlementsDue,budget,subscriptions,contributor,orders,invoices,offers,settlements,seller,publisher,mode,
    pending:undefined as undefined | {id:string; complete:()=>void}};
}
