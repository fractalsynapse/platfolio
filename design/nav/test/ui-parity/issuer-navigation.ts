import { createServer } from 'node:http';
import { listen } from '../server.ts';
import { identityExample, initialIdentity, formContext } from '../../../fixtures/scenarios/identity.ts';

// The disposable renderer has no OIDC client session. Exercise its actual
// login-action links through a local broker, without accepting credentials.
// Routing is determined solely by the request. No expected screen is supplied.
const continuations = new Map([
  ['/realms/platfolio/login-actions/registration', '/identity/register?step=register'],
  ['/realms/platfolio/login-actions/reset-credentials', '/identity/forgot-password?step=recovery'],
  ['/realms/platfolio/login-actions/restart', '/sign-in?step=resume'],
  ['/realms/platfolio/login-actions/authenticate', '/sign-in'],
]);
export async function issuerNavigation(issuer: string, publicSite: () => Promise<string>) {
  const server = createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' || !req.url?.startsWith('/')) return void res.writeHead(405).end();
      const url = new URL(req.url, origin);
      if (url.origin !== origin) return void res.writeHead(403).end();
      const destination = continuations.get(url.pathname);
      if (destination) return void res.writeHead(303, { location: destination }).end();
      let path = url.pathname + url.search;
      let upstream = issuer;
      if (Object.hasOwn(initialIdentity, url.pathname)) {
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
      const response = await fetch(upstream + path, { redirect: 'error' });
      const type = response.headers.get('content-type') ?? 'application/octet-stream';
      const body = type.startsWith('text/html')
        ? (await response.text()).replaceAll(upstream, origin)
        : Buffer.from(await response.arrayBuffer());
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
