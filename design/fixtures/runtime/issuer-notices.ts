// Local installation announcements. No operator session, secrets or external redirects.
export const notices = {
  'hub-github': ['login','Platfolio Hub','GitHub sign-in is available','github'],
  'owner-bootstrap': ['login','Private workspace','Start first owner sign-in','first'],
  'recovery-outage': ['login','Private workspace','Check private password recovery','unavailable'],
  'private-github': ['private','Private workspace','Use private GitHub sign-in','provider'],
  'linked-hub': ['private','Private workspace','Use linked hub sign-in','hub'],
} as const;
export type Notice = keyof typeof notices;
export function noticePath(key:Notice) {
  const step=notices[key][3];
  return (step==='unavailable'?'/identity/auth-error':'/sign-in')+'?step='+step;
}
export function issuerNotice(key:string, challenge:string, prefix:string, broker?:string) {
  if (!Object.hasOwn(notices,key)) return new Response(null,{status:404});
  const event=key as Notice;
  const [required,installation,label]=notices[event];
  if (challenge!==required) return new Response(null,{status:409});
  const query=event==='linked-hub' && broker?'&'+new URLSearchParams({
    platfolio_hub_sign_in:'1',state:'x'.repeat(43),redirect_uri:broker+'/callback',
  }):'';
  return new Response(`<!doctype html><html lang="en"><title>Sign-in notices</title>
    <main><h1>${installation}</h1><p>To reviewer@example.test</p>
    <a href="${prefix+noticePath(event)+query}">${label}</a></main></html>`,{headers:{
    'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'",
  }});
}
