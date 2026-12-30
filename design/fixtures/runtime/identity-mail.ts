import {identityStudies} from '../scenarios/identity.ts';

// One disposable inbox per local issuer session. Only the rendered email
// challenge can deliver a message. No account, credentials or SMTP transport.
export interface IdentityMailbox {
  resetAge?:number;
  verificationMail?: 'delivered'|'consumed';
}
export function deliverVerification(box:IdentityMailbox) {
  box.verificationMail='delivered';
}
export function deliverReset(box:IdentityMailbox) {
  box.resetAge=0;
}
export function readReset(box:IdentityMailbox,path:string,base:string):Response|undefined {
  const inbox='/fixtures/reset-mail';
  if (path!==inbox && path!==inbox+'/open') return;
  if (box.resetAge===undefined) return new Response(null,{status:410});
  if (path===inbox) return new Response('<!doctype html><html lang="en"><title>Local mail</title><main>'+
    '<h1>Reset your password</h1><p>This link expires in 15 minutes.</p>'+
    '<a href="'+base+inbox+'/open">Reset password</a></main></html>',
    {headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
  const expired=box.resetAge>=15;
  delete box.resetAge;
  return new Response(null,{status:303,headers:{location:base+(expired?identityStudies.expired.path+'?step=expired':identityStudies.sent.next),
    'cache-control':'no-store'}});
}
export function advanceReset(box:IdentityMailbox) {
  if (box.resetAge!==0) return new Response(null,{status:409});
  box.resetAge+=15;
  return new Response(null,{status:204});
}
export const verificationCookie='local_verification=active';
export function readVerification(box:IdentityMailbox,path:string,base:string,cookie:string):Response|undefined {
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
  return new Response(null,{status:303,headers:{location:base+(cookie.split(/; */).includes(verificationCookie)?
    identityStudies.verify.next:identityStudies.separate.path+'?step=separate'),'cache-control':'no-store'}});
}
