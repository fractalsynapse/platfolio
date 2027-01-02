import { identityExample, formContext } from '../../../fixtures/scenarios/identity.ts';
import { readFile } from 'node:fs/promises';
import { designRoot, readDesign } from '../../../viewer/catalog/index.ts';

// Keep generated samples offline. No credentials, sessions or identity requests leave the document.
export const templates = {
  '/sign-in': 'login',
  '/identity/register': 'register',
  '/identity/verify-email': 'login-verify-email',
  '/identity/forgot-password': 'login-reset-password',
  '/identity/update-password': 'login-update-password',
  '/identity/action-result': 'info',
  '/identity/session-expired': 'login-page-expired',
  '/identity/auth-error': 'error',
} as const;
const destinations: Record<string, string> = {
  '/sign-in': '/dashboard',
  '/identity/verify-email': '/identity/verify-email',
};
const assets = new Map([
  ['css/palette.css', 'packages/ui/src/styles/palette.css'],
  ['img/workspace-auth.webp', 'packages/ui/src/assets/home-hero.webp'],
  ['css/brand.css', 'packages/ui/src/styles/brand.css'],
  ...['favicon.ico', 'platfolio-wordmark.png'].flatMap((name) =>
    ['assets/', 'img/'].map((path): [string, string] => [path + name, 'packages/ui/src/assets/' + name]),
  ),
  ...['css/tokens.css', 'css/components.css', 'css/auth.css'].map((asset): [string, string] => [
    asset,
    'apps/identity/themes/platfolio/login/resources/' + asset,
  ]),
]);
export async function identityAsset(name: string) {
  const file = assets.get(name);
  if (!file) return new Response(null, { status: 404 });
  const type = file.endsWith('.css')
    ? 'text/css'
    : file.endsWith('.ico')
      ? 'image/x-icon'
      : file.endsWith('.png')
        ? 'image/png'
        : 'image/webp';
  return new Response(await readFile(new URL('../' + file, designRoot)), {
    headers: { 'Content-Type': type },
  });
}
export function identityPage(
  path: keyof typeof templates,
  base: string,
  link = false,
  step = '',
  spoke = false,
  continuation?: string,
  appEntry?: string,
) {
  const example = identityExample(formContext(path, step), path);
  const file = !step && spoke && !link && path === '/sign-in' ? 'private' : formContext(path, step);
  const next = continuation ?? example?.next ?? destinations[path] ?? '/sign-in';
  const target = base + (link ? '/identity/link/complete' : next);
  // The local handoff sends only a fixed action. Identity inputs are never submitted.
  const action = path === '/sign-in' ? 'login' : path === '/identity/register' ? 'register' : 'verify';
  const submit = appEntry
    ? `fetch(location.href,{method:'POST',body:new URLSearchParams({action:'${action}'})}).then(r=>location.assign(r.url))`
    : link
      ? `fetch('${target}',{method:'POST'}).then(r=>location.assign('${base}/dashboard/account/sign-in-methods?link='+(r.ok?'linked':'retry')))`
      : `location.assign('${target}')`;
  let html = readDesign('fixtures/identity/' + file + '.html')
    .replace(
      '<head>',
      `<head><script>
      // Install before any stylesheets or form fields. A slow asset can
      // block the trailing script while a parsed input is already usable.
      document.addEventListener('beforeinput', event => event.preventDefault(), true);
      document.addEventListener('submit', event => event.preventDefault(), true);
      document.documentElement.dataset.theme=localStorage.getItem('platfolio.theme')==='dark'?'dark':'light'</script>`,
    )
    .replace(
      '</body>',
      `<script>
      // This document cannot submit or store credentials. Activate the intended
      // transition with sample values, even when a real form requires input.
      for (const form of document.forms) form.noValidate = true;
      document.addEventListener('submit', e=>{ e.preventDefault();
        ${submit};
      });
      const destinations = {
        'reset-credentials': '/identity/forgot-password?step=recovery',
        registration: '/identity/register?step=register',
        authenticate: '/sign-in', restart: '/sign-in'
      };
      document.addEventListener('click',event=>{
        const a=event.target.closest('a');
        if(!a) return;
        const url = new URL(a.getAttribute('href'),location.origin);
        const action = url.pathname.split('/').pop();
        const path = url.pathname.endsWith('/identity/continue') ? '/identity/verify-email?step=verify'
          : url.pathname.includes('/login-actions/') ? destinations[action]
          : a.id==='platfolio-hub-link' ? '/identity/provider?hub=1' : undefined;
        if(path){ event.preventDefault(); location.assign('${base}'+path); }
      });
      for (const button of document.querySelectorAll('button[aria-controls]')) {
        button.onclick=()=>{ const field=document.getElementById(button.getAttribute('aria-controls'));
          if (field) field.type=field.type==='password'?'text':'password'; };
      }
      ${example?.hub ? "document.getElementById('platfolio-hub-option').hidden=false; document.getElementById('platfolio-hub-link').href='/sign-in?method=hub&state=" + 'x'.repeat(43) + "';" : ''}
    </script></body>`,
    );
  if (appEntry) {
    if (appEntry.endsWith('=create') || appEntry.endsWith('=verify')) {
      html = html.replace(
        '<div id="kc-content-wrapper">',
        '$&<p class="platfolio-auth-notice" role="status">Use the invited address reviewer@example.test to join Workbench.</p>',
      );
    }
    html = html
      .replace('Sign in to Platfolio', 'Sign in to Workbench')
      .replace('>Platfolio</div>', '>Northline Identity · Workbench</div>')
      .replace(/<body([^>]*)>/, '<body$1><main>')
      .replace('</body>', '</main></body>')
      .replace(
        'href="/">Back to Platfolio',
        'href="' + appEntry.replace(/=.*/, '=entry') + '">Back to Workbench',
      )
      .replace(
        '<p class="instruction">',
        '<form method="post"><button class="ui-workspace-primary ui-hit-primary">Verify email</button></form><p class="instruction">',
      )
      .replace('href="/identity/verify-email"', 'href="' + appEntry + '"');
  }
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
