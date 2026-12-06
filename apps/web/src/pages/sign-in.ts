import type { APIRoute } from 'astro';
import { redirect, safeDestination, sessionUnavailable, startSignIn } from '../server/session.ts';

export const GET: APIRoute = ({ locals, url, cookies }) => {
  const destination = safeDestination(url.searchParams.get('next'));
  if (locals.identity.state === 'authenticated') return redirect(destination);
  if (locals.identity.state === 'unavailable') return sessionUnavailable();
  return startSignIn(cookies, locals.browserOrigin, destination);
};
