import { presentation } from './server/presentation.ts';
import { defineMiddleware } from 'astro:middleware';
import { serverOwnerHub } from './server/server-owner-setup.ts';
import { webGateway } from './server/gateway.ts';
import { browserSiteOrigin } from './server/oidc.ts';
import { productClient } from './server/product.ts';
import { marketplaceSelection, rememberMarketplaceSelection } from './server/marketplace-deployment.ts';
import { runnerPlanContinuation } from '../../../integrations/server/web/runner-expired-review.ts';
import { redirect, resolveRequestIdentity, safeDestination, sessionUnavailable, startSignIn } from './server/session.ts';

export const onRequest = defineMiddleware(async (context, next) => {
  const { method, headers } = context.request;
  const path = context.url.pathname;
  if (['/status', '/version.json'].includes(path) && ['GET', 'HEAD'].includes(method)) return next();
  const gateway = context.locals.gateway = webGateway();
  const origin = browserSiteOrigin(context.request);
  if (!origin) return new Response('This address is unavailable.', { status: 421, headers: { 'Cache-Control': 'no-store' } });
  context.locals.browserOrigin = origin;
  context.locals.presentation = presentation;
  const serverOwnerHandoff = method === 'POST' && path === '/setup/server-owner' && gateway.role === 'spoke' &&
    headers.get('Origin') === serverOwnerHub();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !serverOwnerHandoff &&
      (headers.get('Origin') !== origin || headers.get('Sec-Fetch-Site') === 'cross-site')) {
    return new Response('Submit this form from your Platfolio site.', { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  if (['/callback', '/sign-out'].includes(path)) return next();
  const workspace = path === '/dashboard' || path.startsWith('/dashboard/') || path.startsWith('/priority-credits/feedback/');
  if (!workspace && !gateway.allows(path)) return context.rewrite('/404');

  context.locals.identity ??= await resolveRequestIdentity(context.request, context.cookies, origin);
  const identity = context.locals.identity;
  if (path === '/' && gateway.home === 'sign-in') {
    if (identity.state === 'anonymous') return startSignIn(context.cookies, origin, '/dashboard');
    if (identity.state === 'unavailable') return sessionUnavailable();
  }
  if (path === '/' && identity.state === 'authenticated') return redirect('/dashboard');
  if (workspace) {
    if (identity.state === 'unavailable') return sessionUnavailable();
    if (identity.state === 'anonymous') {
      const destination = safeDestination(path + context.url.search);
      const runnerContinuation = identity.expiredSubject
        ? await runnerPlanContinuation(context.request, path, identity.expiredSubject) : undefined;
      return startSignIn(context.cookies, origin, destination, false,
        runnerContinuation ? { localOnly: true, runnerContinuation } : {});
    }
    if (identity.state === 'authenticated' && gateway.has('workspace-setup') && !path.startsWith('/dashboard/operations/')) {
      const setup = await productClient(context.request, identity.access).GET('/setup').catch(() => null);
      if (setup?.data) {
        context.locals.privateSetup = setup.data;
        if (setup.data.required && path !== '/dashboard/setup') {
          const release = path === '/dashboard' && marketplaceSelection(context.url.searchParams);
          if (release) rememberMarketplaceSelection(context.cookies, origin, release);
          return redirect('/dashboard/setup');
        }
      }
    }
  }

  if (!gateway.allows(path)) return context.rewrite('/404');
  const response = await next();
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
});
