import {identityStudies} from '../scenarios/identity.ts';

// One disposable inbox per local issuer session. Only the rendered email
// challenge can deliver a message. No account, credentials or SMTP transport.
export interface IdentityMailbox {
  verificationMail?: 'delivered'|'consumed';
}
export function deliverVerification(box:IdentityMailbox) {
  box.verificationMail='delivered';
}
export function readVerification(box:IdentityMailbox,path:string,base:string):Response|undefined {
  const inbox='/fixtures/mail';
  if (path!==inbox && path!==inbox+'/verify') return;
  if (box.verificationMail!=='delivered') return new Response(null,{status:410});
  if (path===inbox) {
    return new Response('<!doctype html><html lang="en"><title>Local mail</title><main>'+
      '<h1>Verify your email</h1><p>To reviewer@example.test</p>'+
      '<a href="'+base+inbox+'/verify">Verify email</a></main></html>',
      {headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
  }
  box.verificationMail='consumed';
  return new Response(null,{status:303,headers:{location:base+identityStudies.verify.next,'cache-control':'no-store'}});
}
