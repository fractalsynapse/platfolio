import type {World} from '../entities/world.ts';
import {begins,ends} from '../entities/commerce.ts';

export const harborMail=
{
  "harbor-ended": {
    "source": "dashboard-teams-harbor-studio-orders-d523ff11",
    "scenario": "commerce-orders-pf-1042-coverage-ended",
    "destination": "dashboard-teams-harbor-studio-orders-pf-1042-coverage-ended-ee33b957",
    "path": "/dashboard/teams/harbor-studio/orders/pf-1042",
    "label": "Open PF-1042 after its coverage expired",
    "record": "PF-1042 · Field Notes 0.2.1 retained after December 1"
  },
  "harbor-checkout": {
    "source": "dashboard-teams-harbor-studio-orders-d523ff11",
    "scenario": "commerce-orders-pf-1042-open",
    "destination": "dashboard-teams-harbor-studio-orders-pf-1042-open-b66ddf69",
    "path": "/dashboard/teams/harbor-studio/orders/pf-1042",
    "label": "Inspect the original PF-1042 checkout",
    "record": "PF-1042 · checkout open · $1.00 outstanding"
  },
  "harbor-canceled": {
    "source": "dashboard-teams-harbor-studio-orders-d523ff11",
    "scenario": "commerce-orders-pf-1051-canceled",
    "destination": "dashboard-teams-harbor-studio-orders-pf-1051-canceled-56ab625e",
    "path": "/dashboard/teams/harbor-studio/orders/pf-1051",
    "label": "Inspect PF-1051 after renewal was stopped",
    "record": "PF-1051 · paid through January 1 · no next charge"
  },
  "harbor-due": {
    "source": "dashboard-teams-harbor-studio-orders-d523ff11",
    "scenario": "commerce-orders-pf-1051-payment-due",
    "destination": "dashboard-teams-harbor-studio-orders-pf-1051-payment-due-ad661015",
    "path": "/dashboard/teams/harbor-studio/orders/pf-1051",
    "label": "Inspect the unpaid December invoice for PF-1051",
    "record": "PF-1051 · December invoice open · $2.00 due"
  },
  "harbor-request": {
    "source": "dashboard-teams-harbor-studio-orders-d523ff11",
    "scenario": "commerce-orders-pf-1062-service-request",
    "destination": "dashboard-teams-harbor-studio-orders-pf-1062-service-request-ee5950ed",
    "path": "/dashboard/teams/harbor-studio/orders/pf-1062",
    "label": "Open the original Workbench service request",
    "record": "PF-1062 · $25.00 pending · no service access"
  },
  "harbor-quote": {
    "source": "dashboard-teams-harbor-studio-orders-d523ff11",
    "scenario": "commerce-orders-review",
    "destination": "dashboard-teams-harbor-studio-orders-review-246bc622",
    "path": "/dashboard/teams/harbor-studio/orders?offerId=field-notes-021",
    "label": "Inspect a first purchase of Field Notes 0.2.1",
    "record": "Only 0.2.0 previously acquired · Field Notes 0.2.1 · $1.00"
  }
} as const;
type Event=keyof typeof harborMail;
export function harborNotice(k:string):k is Event {return Object.hasOwn(harborMail,k);}
export function harborViews(k:Event) {return [harborMail[k].destination];}

export function harborMessage(source:World,target:World,k:Event,base:string) {
  const {record,path,label,scenario}=harborMail[k];
  const reject=()=>new Response(null,{status:409});
  const team='harbor-studio';
  if (source.scenario!=='commerce-buyer-orders' || target.scenario!==scenario ||
      [source,target].some(w=>w.installation.id!=='hub'||w.installation.role!=='hub'||w.writes.size||w.change||
        w.session.subjectId!=='adrian'||w.session.installationId!=='hub'||w.session.verifiedPrimaryEmail!=='adrian@studio.example'||
        w.commerce.teamId!==team||!w.teams.some(t=>t.id===team&&t.role==='owner'))) return reject();
  const id=k==='harbor-request'?'pf-1062':k==='harbor-due'||k==='harbor-canceled'?'pf-1051':'pf-1042';
  const before=source.commerce.orders.get(id);
  const {orders,invoices,settlementsDue}=target.commerce;
  const order=orders.get(id);
  const invoice=invoices.get(id)?.[0];
  if (before?.state!=='fulfilled'||!order||before.teamId!==team||order.teamId!==team||order.id!==id||
      before.price.currency!=='usd'||order.price.currency!=='usd'||before.price.amountMinor!==order.price.amountMinor||
      order.price.amountMinor!==(id==='pf-1062'?2500:id==='pf-1051'?200:100)) return reject();
  if (k==='harbor-quote') {
    if (order.offerId!=='field-notes-020'||order.state!=='fulfilled'||order.coverage?.initialReleaseId!=='0.2.0'||
        order.coverage.state!=='expired'||[...orders.values()].some(o=>o.offerId==='field-notes-021'||
          o.coverage?.coveredReleaseIds?.includes('0.2.1'))) return reject();
  } else if (order.offerId!==before.offerId) return reject();
  else if (k==='harbor-request'||k==='harbor-checkout') {
    if (order.state!==(k==='harbor-request'?'pending':'checkout_open')||order.receiptId||order.serviceDelivery||
        order.coverage||invoice||settlementsDue.has(id)) return reject();
  } else if (k==='harbor-ended') {
    if (order.state!=='fulfilled'||order.receiptId!=='receipt-pf-1042'||order.coverage?.state!=='expired'||
        order.coverage.initialReleaseId!=='0.2.1'||order.coverage.endsAt!==begins||invoice?.state!=='paid') return reject();
  } else {
    const due=k==='harbor-due';
    if (before.renewal?.state!=='renewing'||order.state!=='fulfilled'||order.receiptId!=='receipt-pf-1042'||
        order.renewal?.state!==(due?'past_due':'ending')||order.renewal.nextCharge||order.renewal.nextChargeAt||
        order.renewal.paidThrough!==(due?begins:ends)||order.coverage?.state!==(due?'expired':'active')||
        invoice?.periodStartsAt!==begins||invoice.periodEndsAt!==ends||invoice.state!==(due?'open':'paid')||
        invoice.amount.amountMinor!==200||settlementsDue.has(id)!==due) return reject();
  }
  return new Response(`<!doctype html><html lang="en"><title>Orders</title><main>
    <h1>Harbor Studio · Order archive</h1><p>To adrian@studio.example</p>
    <p>${record}</p><a href="${base+path}">${label}</a></main></html>`,{headers:{
    'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
