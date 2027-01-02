import {issuerNotice} from '../../../fixtures/runtime/issuer-notices.ts';
import {deliverVerification,readVerification,verificationCookie,deliverReset,readReset,advanceReset,type IdentityMailbox} from '../../../fixtures/runtime/identity-mail.ts';
import { createServer } from 'node:http';
import { listen } from '../server.ts';
import { standaloneAddress, loginFailure, identityExample, initialIdentity, formContext } from '../../../fixtures/scenarios/identity.ts';

// The disposable renderer has no OIDC client session. Exercise its actual
// login-action links through a local broker, without accepting credentials.
// Routing is determined solely by the request. No expected screen is supplied.
const continuations = new Map([
  ['/realms/platfolio/login-actions/registration', '/identity/register?step=register'],
  ['/realms/platfolio/login-actions/reset-credentials', '/identity/forgot-password?step=recovery'],
  ['/realms/platfolio/login-actions/restart', '/sign-in'],
  ['/realms/platfolio/login-actions/authenticate', '/sign-in'],
]);
// The disposable realm renders the real theme but cannot authenticate a user.
// Only known form contexts can simulate a successful submit. Never forward
// field values, even to the loopback broker. The form itself must still match.
const forms = new Map([
  ['private', 'kc-form-login'],
  ['provider', 'kc-form-login'],
  ['hub', 'kc-form-login'],
  ['first', 'kc-form-login'],
  ['invalid', 'kc-form-login'],
  ['resume', 'kc-form-login'],
  ['register', 'kc-register-form'],
  ['update', 'kc-passwd-update-form'],
  ['required', 'kc-passwd-update-form'],
  ['recovery', 'kc-reset-password-form'],
]);
function bindSubmission(path: string, html: string, event?:string) {
  const step = path.split('/').pop()!;
  const failure=loginFailure(step,event);
  const form = failure?'kc-form-login':forms.get(step);
  if (!form || path !== '/realms/platfolio/design/' + step) return html;
  const next = failure ?? Object.keys(initialIdentity).map(route => identityExample(step,route)).find(Boolean)?.next;
  if (!next) throw Error('No issuer continuation for ' + step);
  return html.replace('</body>', `<script>
    document.addEventListener('beforeinput', event => event.preventDefault());
    document.addEventListener('submit', event => {
      event.preventDefault();
      const form = event.target;
      if (event.isTrusted && event.submitter && form.id === ${JSON.stringify(form)} &&
          form.method === 'post' && form.action === location.origin+'/identity/continue')
        location.assign(${JSON.stringify(next)});
    }, true);
    for (const form of document.forms) form.noValidate = true;
  </script></body>`);
}
export async function issuerNavigation(issuer: string, publicSite: () => Promise<string>, consentPreview?: string, owner?: {origin:string;handle:string}, privateRealm=false) {
  let challenge='';
  const mailbox:IdentityMailbox={};
  const server = createServer(async (req, res) => {
    try {
      // Reuse the standalone provider simulation for the external decision.
      // No issuer request or submitted field is forwarded to the preview.
      if (consentPreview && req.url==='/identity/provider' && req.method==='POST') {
        if (req.headers.origin!==origin || req.headers['content-type']!=='application/x-www-form-urlencoded' ||
            !['0','9'].includes(req.headers['content-length']??'')) return void res.writeHead(403).end();
        let body='';
        for await (const chunk of req) body+=chunk;
        if (body!=='' && body!=='allow=yes') return void res.writeHead(400).end();
        const location=body===''?'/sign-in?step=retry':'/identity/action-result?step=linked';
        return void res.writeHead(303,{location}).end();
      }
      if (req.method==='POST' && req.url==='/fixtures/reset-mail/advance')
        return void res.writeHead(req.headers.origin===origin?advanceReset(mailbox).status:403).end();
      if (req.method !== 'GET' || !req.url?.startsWith('/')) return void res.writeHead(405).end();
      const url = new URL(req.url, origin);
      if (url.origin !== origin) return void res.writeHead(403).end();
      if (!url.search && url.pathname.startsWith('/fixtures/issuer-mail/')) {
        const mail=issuerNotice(url.pathname.slice('/fixtures/issuer-mail/'.length),challenge,'',origin);
        return void res.writeHead(mail.status,Object.fromEntries(mail.headers)).end(await mail.text());
      }
      const mail=!url.search && (readVerification(mailbox,url.pathname,'',req.headers.cookie??'') ?? readReset(mailbox,url.pathname,''));
      if (mail) return void res.writeHead(mail.status,Object.fromEntries(mail.headers)).end(await mail.text());
      if (privateRealm && req.url==='/sign-in')
        return void res.writeHead(303,{location:'/sign-in?step=private'}).end();
      if (/(?:^|; )local_issuer_session=standalone(?:;|$)/.test(req.headers.cookie??'')) {
        const standalone=standaloneAddress(url.pathname,url.search);
        if (standalone) return void res.writeHead(303,{location:standalone}).end();
      }
      const destination = continuations.get(url.pathname);
      if (destination) return void res.writeHead(303, { location: destination }).end();
      let path = url.pathname + url.search;
      let upstream = issuer;
      const operatorPage=privateRealm?'/dashboard':'/dashboard/setup';
      if (owner && (path===operatorPage || path.startsWith('/assets/') || path.startsWith('/_astro/'))) {
        if (new URL(owner.origin).hostname!=='127.0.0.1') throw Error('Nonlocal owner session');
        upstream=owner.origin;
      } else if (consentPreview && path==='/identity/provider') {
        upstream=consentPreview;
      } else if (consentPreview && (path.startsWith('/_astro/') || path.startsWith('/assets/'))) {
        // Hashed consent assets belong to the same build as the local provider.
        upstream=new URL(consentPreview).origin;
      } else if (Object.hasOwn(initialIdentity, url.pathname)) {
        const step = url.searchParams.get('step') ?? '';
        if (step && !identityExample(step, url.pathname)) return void res.writeHead(404).end();
        path = '/realms/platfolio/design/' + formContext(url.pathname as keyof typeof initialIdentity, step);
      } else if (
        url.pathname.startsWith('/marketplace/') ||
        url.pathname === '/integrations' ||
        url.pathname.startsWith('/_astro/') ||
        url.pathname.startsWith('/assets/')
      ) {
        upstream = await publicSite();
      } else if (
        !url.pathname.startsWith('/realms/platfolio/design/') &&
        !url.pathname.startsWith('/resources/')
      )
        return void res.writeHead(404).end();
      const response = await fetch(upstream + path, { redirect: 'error',
        ...(owner && upstream===owner.origin && path===operatorPage &&
          {headers:{cookie:'platfolio-session='+owner.handle}}),
      });
      const type = response.headers.get('content-type') ?? 'application/octet-stream';
      const body = type.startsWith('text/html')
        ? bindSubmission(path.split('?')[0]!, (await response.text()).replaceAll(upstream, origin),
            req.headers.cookie?.match(/(?:^|; )local_login_event=([a-z-]+)(?:;|$)/)?.[1])
        : Buffer.from(await response.arrayBuffer());
      if (path.startsWith('/realms/platfolio/design/') && response.ok && typeof body==='string')
        challenge=path.slice('/realms/platfolio/design/'.length);
      if (path==='/realms/platfolio/design/verify' && response.ok && typeof body==='string' &&
          body.includes('reviewer@example.test') && body.includes('Verify your email')) {
        deliverVerification(mailbox);
        res.setHeader('set-cookie',verificationCookie+'; Path=/fixtures/mail; HttpOnly; SameSite=Strict');
      }
      if (path==='/realms/platfolio/design/sent' && response.ok && typeof body==='string' &&
          body.includes('You should receive an email shortly')) deliverReset(mailbox);
      res.writeHead(response.status, { 'content-type': type }).end(body);
    } catch {
      res.writeHead(502).end();
    }
  });
  const origin = await listen(server);
  return {
    origin,
    stop() {
      server.closeAllConnections();
      server.close();
    },
  };
}
