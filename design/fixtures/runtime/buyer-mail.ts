import {isDeepStrictEqual} from 'node:util';
import type {World} from '../entities/world.ts';

export const buyerStatement={
  scenario:'commerce-buyer-orders',path:'/dashboard/teams/harbor-studio/orders',
  destination:'dashboard-teams-harbor-studio-orders-d523ff11',
  label:'Open the Harbor Studio owner statement for four fulfilled orders',
  record:'Harbor Studio · PF-1042, PF-1051, PF-1059 and PF-1062',
} as const;

export function statementMessage(source:World,target:World,base:string) {
  const reject=()=>new Response(null,{status:409});
  if (source.scenario!=='hub' || target.scenario!==buyerStatement.scenario ||
      source.teams.some(t=>t.id==='harbor-studio') || target.commerce.teamId!=='harbor-studio' ||
      !target.teams.some(t=>t.id==='harbor-studio' && t.role==='owner') ||
      !isDeepStrictEqual(source.teams,target.teams.filter(t=>t.id!=='harbor-studio'))) return reject();
  for (const w of [source,target])
    if (w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
        w.installation.role!=='hub' || w.installation.id!=='hub' || w.session.installationId!=='hub' ||
        w.writes.size || w.change) return reject();
  const {orders}=target.commerce;
  const amounts=[...orders.values()].map(row=>[row.id,row.offerId,row.price.amountMinor]);
  if (!isDeepStrictEqual(amounts,[['pf-1042','field-notes-021',100],['pf-1051','field-notes-monthly',200],
      ['pf-1059','coverage-90',500],['pf-1062','workbench-service',2500]]) ||
      [...orders.values()].some(row=>row.state!=='fulfilled' || row.teamId!=='harbor-studio' || row.price.currency!=='usd') ||
      orders.get('pf-1051')?.renewal?.state!=='renewing') return reject();
  const {record,label,path}=buyerStatement;
  return new Response(`<!doctype html><html lang="en"><title>Buyer statement</title>
    <main><p>To adrian@studio.example</p><h1>Harbor Studio · Owner statement</h1>
    <p>${record}</p><a href="${base+path}">${label}</a></main></html>`,
    {headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}

const orders='/dashboard/teams/harbor-studio/orders';
export const buyerMail={
  'orders-already-acquired':{
    scenario:'commerce-orders-already-acquired',destination:'dashboard-teams-harbor-studio-orders-already-acquired-171bfb70',
    path:orders+'?offerId=field-notes-021',offer:'field-notes-021',amount:100,
    label:'Inspect duplicate protection for the Field Notes 0.2.1 receipt',
  },
  'orders-renewal':{
    scenario:'commerce-orders-renewal',destination:'dashboard-teams-harbor-studio-orders-renewal-f4c7231a',
    path:orders+'?offerId=coverage-90',offer:'coverage-90',amount:500,
    label:'Review a 90-day extension for Field Notes',
  },
  'orders-review-renewing':{
    scenario:'commerce-orders-review-renewing',destination:'dashboard-teams-harbor-studio-orders-review-renewing-77e0f208',
    path:orders+'?offerId=field-notes-monthly',offer:'field-notes-monthly',amount:200,
    label:'Review monthly Field Notes pricing without starting checkout',
  },
  'orders-review-workbench-service':{
    scenario:'commerce-orders-review-workbench-service',destination:'dashboard-teams-harbor-studio-orders-review-workbench-service-4debdba1',
    path:orders+'?offerId=workbench-service',offer:'workbench-service',amount:2500,
    label:'Inspect the one-time Workbench service price',
  },
} as const;
type BuyerNotice=keyof typeof buyerMail;
export function buyerNotice(kind:string):kind is BuyerNotice {
  return Object.hasOwn(buyerMail,kind);
}
export function buyerRecord(kind:BuyerNotice) {
  const {offer,amount}=buyerMail[kind];
  const terms=offer==='field-notes-monthly'?'monthly':'one time';
  return offer+' · $'+(amount/100).toFixed(2)+' USD · '+terms;
}

export function buyerMessage(source:World,target:World,kind:BuyerNotice,base:string) {
  const reject=()=>new Response(null,{status:409});
  const {scenario,label,path}=buyerMail[kind];
  if (source.scenario!=='commerce-buyer-orders' || target.scenario!==scenario) return reject();
  for (const w of [source,target]) {
    const order=w.commerce.orders.get('pf-1042');
    if (w.session.subjectId!=='adrian' || w.session.verifiedPrimaryEmail!=='adrian@studio.example' ||
        w.installation.role!=='hub' || w.installation.id!=='hub' || w.session.installationId!=='hub' ||
        w.writes.size || w.change || w.commerce.teamId!=='harbor-studio' ||
        !w.teams.some(t=>t.id==='harbor-studio' && t.role==='owner') ||
        order?.teamId!=='harbor-studio' || order.state!=='fulfilled' || order.offerId!=='field-notes-021' ||
        order.receiptId!=='receipt-pf-1042' || order.coverage?.state!=='active' ||
        order.coverage.initialReleaseId!=='0.2.1') return reject();
  }
  // The same buyer opens a quote. Only the local service origin can differ.
  function history(w:World) {
    return Array.from(w.commerce.orders.values(),row=>{
      if (!row.serviceDelivery) return row;
      const url=new URL(row.serviceDelivery.href);
      if (url.origin!==w.installation.origin) throw Error('Unexpected service origin');
      return {...row,serviceDelivery:{...row.serviceDelivery,href:url.pathname+url.search+url.hash}};
    });
  }
  if (!isDeepStrictEqual(history(source),history(target))) return reject();
  return new Response(`<!doctype html><html lang="en"><title>Offer notice</title>
    <main><p>To adrian@studio.example</p><h1>Harbor Studio · Purchase review</h1>
    <p>${buyerRecord(kind)}</p><a href="${base+path}">${label}</a></main></html>`,
    {headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'"}});
}
