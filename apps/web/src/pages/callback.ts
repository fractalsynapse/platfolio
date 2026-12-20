import type { APIRoute } from 'astro';
import { finishSignIn, resolveRequestIdentity, redirect, safeDestination, sessionUnavailable, takeRunnerAttachment } from '../server/session.ts';
import { finishHubLink } from '../server/hub-sign-in.ts';
import { productApiOrigin } from '../server/product.ts';

export const GET: APIRoute = async ({ request, cookies, locals, url }) => {
  const runnerDownload = url.searchParams.get('runnerDownload');
  if (runnerDownload && url.searchParams.size === 1) return takeRunnerAttachment(request, cookies, locals.browserOrigin, runnerDownload);
  if (!url.searchParams.get('state')?.startsWith('runner-dns.')) {
    return await finishHubLink(request, cookies, locals.browserOrigin) ?? finishSignIn(request, cookies, locals.browserOrigin);
  }
  const identity = await resolveRequestIdentity(request, cookies, locals.browserOrigin);
  if (identity.state !== 'authenticated') return sessionUnavailable();
  const callback = new URL('/api/v2/callbacks/integrations/cloudflare', productApiOrigin());
  callback.search = url.search;
  const response = await fetch(callback, { redirect: 'manual', headers: { Authorization: 'Bearer ' + identity.access },
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(40_000)]) }).catch(() => null);
  const destination = response?.status === 303 && response.headers.get('location');
  if (!destination) return redirect('/dashboard');
  const returned = new URL(destination, locals.browserOrigin);
  if (returned.origin !== locals.browserOrigin || !returned.pathname.startsWith('/dashboard/teams/')) return redirect('/dashboard');
  const result = redirect(safeDestination(returned.pathname));
  result.headers.set('Referrer-Policy', 'no-referrer');
  return result;
};
