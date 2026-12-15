import type { APIRoute } from 'astro';
import { domainSignInBinding } from '../server/domain-sign-in.ts';
import { redirect, safeDestination, sessionUnavailable, startSignIn, switchSignInToHub, verifiedWorkspaceDomain } from '../server/session.ts';

export const GET: APIRoute = async ({ locals, url, cookies }) => {
  const destination = safeDestination(url.searchParams.get('next'));
  if (locals.identity.state === 'unavailable') return sessionUnavailable();
  const binding = url.searchParams.get('purpose') === 'verify-workspace-domain'
    ? domainSignInBinding(locals.browserOrigin)
    : undefined;
  if (binding) {
    try {
      if (!await verifiedWorkspaceDomain(binding)) {
        return startSignIn(cookies, locals.browserOrigin, destination, false, { localOnly: true });
      }
    } catch {
      return sessionUnavailable();
    }
  }
  if (locals.identity.state === 'authenticated') return redirect(destination);
  if (url.searchParams.get('method') === 'hub') return switchSignInToHub(cookies, locals.browserOrigin, url.searchParams.get('state') ?? undefined);
  return startSignIn(cookies, locals.browserOrigin, destination, false, { hubUnlinked: url.searchParams.get('hub') === 'unlinked' });
};
