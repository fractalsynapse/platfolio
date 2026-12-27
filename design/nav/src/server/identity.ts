import { identityExample } from '../../../fixtures/scenarios/identity.ts';
import { readFile } from 'node:fs/promises';
import { designRoot, readDesign } from '../../../viewer/catalog/index.ts';

// Keep generated samples offline. No credentials, sessions or identity requests leave the document.
export const templates = {
  '/sign-in':'login', '/identity/register':'register', '/identity/verify-email':'login-verify-email',
  '/identity/forgot-password':'login-reset-password', '/identity/update-password':'login-update-password',
  '/identity/action-result':'info', '/identity/session-expired':'login-page-expired', '/identity/auth-error':'error',
} as const;
const destinations: Record<string,string> = {
  '/sign-in':'/dashboard','/identity/register':'/identity/verify-email',
  '/identity/forgot-password':'/identity/update-password', '/identity/update-password':'/identity/action-result',
  '/identity/verify-email':'/identity/verify-email',
};
const assets = new Map([
  ['css/palette.css','packages/ui/src/styles/palette.css'],
  ['img/workspace-auth.webp','packages/ui/src/assets/home-hero.webp'],
  ['css/brand.css','packages/ui/src/styles/brand.css'],
  ...['favicon.ico','platfolio-wordmark.png'].flatMap(name=>['assets/','img/'].map((path):[string,string]=>[path+name,'packages/ui/src/assets/'+name])),
  ...['css/tokens.css','css/components.css','css/auth.css']
    .map((asset): [string,string]=>[asset,'apps/identity/themes/platfolio/login/resources/'+asset]),
]);
export async function identityAsset(name:string) {
  const file = assets.get(name);
  if (!file) return new Response(null,{status:404});
  const type = file.endsWith('.css') ? 'text/css' : file.endsWith('.ico') ? 'image/x-icon' : file.endsWith('.png') ? 'image/png' : 'image/webp';
  return new Response(await readFile(new URL('../'+file,designRoot)),{headers:{'Content-Type':type}});
}
export function identityPage(path: keyof typeof templates, base: string, link = false, step='', spoke=false, continuation?:string, appEntry?:string) {
  const example = identityExample(step,path);
  const privateForm = spoke && !link && (path==='/sign-in' || path==='/identity/update-password');
  const file = templates[path] + (privateForm ? '-private' : '') + (example?.github ? '-github' : '');
  const next = continuation ?? example?.next ?? destinations[path] ?? '/sign-in';
  const target = base + (link ? '/identity/link/complete' : next);
  // The local handoff sends only a fixed action. Identity inputs are never submitted.
  const action=path==='/sign-in'?'login':path==='/identity/register'?'register':'verify';
  const submit=appEntry ? `fetch(location.href,{method:'POST',body:new URLSearchParams({action:'${action}'})}).then(r=>location.assign(r.url))`
    : link ? `fetch('${target}',{method:'POST'}).then(r=>location.assign('${base}/dashboard/account/sign-in-methods?link='+(r.ok?'linked':'retry')))`
    : `location.assign('${target}')`;
  let html = readDesign('fixtures/identity/'+file+'.html')
    .replace('<head>',`<head><script>document.documentElement.dataset.theme=localStorage.getItem('platfolio.theme')==='dark'?'dark':'light'</script>`)
    .replace(/<input\b[^>]*>/g, tag=>{
      if (/type="(hidden|submit|checkbox)"/.test(tag)) return tag;
      const value = tag.includes('type="password"') ? 'example-only' : tag.includes('id="firstName"') ? 'Alex'
        : tag.includes('id="lastName"') ? 'Example' : 'reviewer@example.test';
      return tag.replace(/\s(?:value|name|autocomplete)="[^"]*"/g,'').replace('<input','<input readonly autocomplete="off" value="'+value+'"');
    })
    .replaceAll('/identity/continue',destinations[path] ?? '/sign-in')
    .replace(/<body([^>]*)>/,'<body$1><main data-region="page"><p role="note" style="text-align:center;font-size:.85rem">Offline preview · Example values only</p>')
    .replace('</body>',`</main><script>
      document.addEventListener('submit', e=>{ e.preventDefault();
        ${submit};
       });
      for (const button of document.querySelectorAll('button[aria-controls]')) {
        button.onclick=()=>{ const field=document.getElementById(button.getAttribute('aria-controls'));
          if (field) field.type=field.type==='password'?'text':'password'; };
      }
    </script></body>`);
  if (appEntry) {
    if (appEntry.endsWith('=create') || appEntry.endsWith('=verify')) {
      html=html.replace('<div id="kc-content-wrapper">', '$&<p class="platfolio-auth-notice" role="status">Use the invited address reviewer@example.test to join Workbench.</p>');
    }
    html=html.replace('Sign in to Platfolio','Sign in to Workbench')
      .replace('>Platfolio</div>','>Northline Identity · Workbench</div>')
      .replace('href="/">Back to Platfolio','href="'+appEntry.replace(/=.*/, '=entry')+'">Back to Workbench')
      .replace('<p class="instruction">','<form method="post"><button class="ui-workspace-primary ui-hit-primary">Verify email</button></form><p class="instruction">')
      .replace('href="/identity/verify-email"', 'href="'+appEntry+'"');
  }
  if (example?.heading) html=html.replace(/(<h1 id="kc-page-title">)[^<]+/, '$1'+example.heading);
  if (example?.message) {
    if (file==='error') html=html.replace(/(<div id="kc-error-message">\s*<p>)[^<]+/,'$1'+example.message);
    else html=html.replace('<div id="kc-content-wrapper">', '$&<p class="platfolio-auth-notice" role="status">'+example.message+'</p>');
  }
  if (example?.action) {
    const anchor='<a class="ui-workspace-primary ui-hit-primary" href="'+next+'">'+example.action+'</a>';
    if (file==='login-verify-email') html=html.replace('<p class="instruction">',anchor+'<p class="instruction">').replace('href="/identity/verify-email"','href="/identity/verify-email?step=verify"');
    else html=html.replace(/<a class="ui-workspace-primary ui-hit-primary" href="\/sign-in">[^<]+<\/a>/,anchor);
  }
  if (example?.hub) html=html.replace('id="platfolio-hub-option" hidden','id="platfolio-hub-option"')
    .replace('id="platfolio-hub-link" class="ui-workspace-primary" href="#"','id="platfolio-hub-link" class="ui-workspace-primary" href="/identity/provider?hub=1"');
  if (spoke) html=html.replace('href="/identity/forgot-password"','href="/identity/auth-error?step=unavailable"');
  return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8'}});
}
