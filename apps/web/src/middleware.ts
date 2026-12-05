import { defineMiddleware } from 'astro:middleware';
import { installationRole } from './server/installation.ts';
import { redirect, resolveRequestIdentity, safeDestination, sessionUnavailable, startSignIn } from './server/session.ts';

export const onRequest = defineMiddleware(async (context, next) => {
  const path = context.url.pathname;
  if (['/status', '/version.json', '/callback', '/sign-out'].includes(path)) return next();
  const hubOnly = /^(?:\/marketplace|\/run-private)(?:\/|$)/.test(path);
  if (hubOnly && installationRole() === 'spoke') return context.rewrite('/404');

  context.locals.identity ??= await resolveRequestIdentity(context.request, context.cookies);
  const identity = context.locals.identity;
  if (path === '/' && identity.state === 'authenticated') return redirect('/dashboard');
  if (path === '/dashboard' || path.startsWith('/dashboard/')) {
    if (identity.state === 'unavailable') return sessionUnavailable();
    if (identity.state === 'anonymous') {
      return startSignIn(context.cookies, safeDestination(path + context.url.search));
    }
  }

  const response = await next();
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
});
