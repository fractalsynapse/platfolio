import type { APIRoute } from 'astro';
import { redirect, safeDestination, sessionUnavailable, startSignIn, switchSignInToHub } from '../server/session.ts';

export const GET: APIRoute = ({ locals, url, cookies }) => {
  const destination = safeDestination(url.searchParams.get('next'));
  if (locals.identity.state === 'authenticated') return redirect(destination);
  if (locals.identity.state === 'unavailable') return sessionUnavailable();
  if (url.searchParams.get('method') === 'hub') return switchSignInToHub(cookies, locals.browserOrigin, url.searchParams.get('state') ?? undefined);
  return startSignIn(cookies, locals.browserOrigin, destination, false, { hubUnlinked: url.searchParams.get('hub') === 'unlinked' });
};
