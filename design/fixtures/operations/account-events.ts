import type {World} from '../entities/world.ts';
import {dispatch} from './product.ts';
import {linkState} from './account.ts';

export const accountEvents=['primary-unverified','mail-offline','hub-disabled','link-confirmed'] as const;
export type AccountEvent=typeof accountEvents[number];

export async function observeAccount(w:World,event:AccountEvent) {
  const a=w.account;
  if (event==='primary-unverified') {
    const entry=a.emails.find(e=>e.primary);
    if (w.scenario!=='hub' || w.installation.role!=='hub' || !entry?.verified ||
        entry.address!==w.session.verifiedPrimaryEmail || a.resetSent) return false;
    delete w.session.verifiedPrimaryEmail;
    entry.verified=false;
    return true;
  }
  if (w.scenario!=='spoke' || w.installation.role!=='spoke') return false;
  if (event==='mail-offline') {
    if (!a.relay || a.resetSent) return false;
    a.relay=false;
    return true;
  }
  const {enabled,issuer,status,hubAccountLinked}=a.federation;
  if (!enabled || !issuer || status!=='ready' || hubAccountLinked || a.linkPending) return false;
  if (event==='hub-disabled') {
    a.federation={enabled:false,status:'disabled'};
    return true;
  }
  if (event!=='link-confirmed') return false;
  // A second local session completes a link while this tab is open.
  const post=(path:string,body:object)=>dispatch(w,new Request(w.installation.origin+'/api/v2/account/'+path,{
    method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},
    body:JSON.stringify(body),
  }));
  const continuation=await post('continuations',{routeId:'account-sign-in'});
  if (!continuation.ok || !a.continuation) return false;
  const begin=await post('hub-link',{continuation:a.continuation});
  if (!begin.ok || !a.linkPending) return false;
  const reply=await post('hub-link/confirmation',{state:linkState,issuer,code:'example'});
  return reply.status===204 && a.federation.hubAccountLinked===true && !a.linkPending;
}

// The inbox is accessible only after the account holder requests a link.
// The signed-in fixture confirmation consumes the pending address once.
export async function addressMail(w:World,path:string,base:string) {
  const inbox='/fixtures/address-mail';
  const entry=w.account.emails.find(e=>e.id==='alerts');
  if (w.scenario!=='hub' || w.installation.role!=='hub' || !w.session.verifiedPrimaryEmail ||
      entry?.address!=='alerts@studio.example' || entry.verified || entry.primary || !w.account.pending.has(entry.id))
    return new Response(null,{status:410});
  if (path===inbox)
    return new Response('<!doctype html><html lang="en"><title>Local mail</title><main>'+
      '<h1>Verify your address</h1><p>To '+entry.address+'</p><a href="'+base+inbox+'/confirm">Verify address</a></main></html>',
      {headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
  if (path!==inbox+'/confirm') return new Response(null,{status:404});
  const result=await dispatch(w,new Request(w.installation.origin+'/api/v2/account/emails/'+entry.id+'/confirmation',{
    method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},
    body:JSON.stringify({handoff:'a'.repeat(43),frameNonce:'b'.repeat(43),origin:w.installation.origin,issuer:'hub'}),
  }));
  if (result.status!==200 || !entry.verified || entry.primary || w.account.pending.has(entry.id))
    return new Response(null,{status:409});
  return new Response(null,{status:303,headers:{location:base+'/dashboard/account/emails?verified='+entry.id,
    'cache-control':'no-store'}});
}
