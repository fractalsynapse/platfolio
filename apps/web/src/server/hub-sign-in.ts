import type { AstroCookies } from 'astro';
import { isOpaqueCredential } from '@platfolio/web-session/protocol';
import { siteOrigin } from './oidc.ts';
import { productClient } from './product.ts';
import { redirect, resolveRequestIdentity, sessionActionKey } from './session.ts';

export function localSignIn(issuer: string) { return issuer === process.env.PLATFOLIO_IDENTITY_ISSUER; }
export const signInMethodsPath = '/dashboard/account/sign-in-methods';
const linkCookie = 'platfolio-link-hub';
const cookie = (origin: string) => ({ path: '/callback', httpOnly: true, sameSite: 'lax' as const, secure: origin.startsWith('https:') });

export function rememberHubLink(cookies: AstroCookies, origin: string, href: string, issuer: string) {
  if (origin !== siteOrigin()) return;
  const target = URL.parse(href);
  const state = target?.searchParams.get('state') ?? undefined;
  const browser = sessionActionKey(cookies, linkCookie);
  if (!browser || !target || target.username || target.password || !isOpaqueCredential(state) ||
      target.origin + target.pathname !== issuer + '/protocol/openid-connect/auth' ||
      target.searchParams.get('redirect_uri') !== origin + '/callback') return;
  cookies.set(linkCookie, state + '.' + browser, { ...cookie(origin), maxAge: 5 * 60 });
  return redirect(href);
}

export async function finishHubLink(request: Request, cookies: AstroCookies, origin: string) {
  const query = new URL(request.url).searchParams;
  const state = query.get('state') ?? undefined;
  const bound = cookies.get(linkCookie)?.value;
  if (!bound || !isOpaqueCredential(state) || bound.split('.')[0] !== state) return;
  cookies.delete(linkCookie, cookie(origin));
  const account = (result: 'linked' | 'retry') => redirect(signInMethodsPath + '?link=' + result);
  if (bound !== state + '.' + sessionActionKey(cookies, linkCookie) ||
      ['state', 'iss', 'code', 'error'].some((field) => query.getAll(field).length > 1)) return account('retry');
  const issuer = query.get('iss');
  const code = query.get('code');
  if (!issuer || !code || query.has('error')) return account('retry');
  const active = await resolveRequestIdentity(request, cookies, origin);
  if (active.state !== 'authenticated') return account('retry');
  const linked = await productClient(request, active.access, 12_000).POST('/account/hub-link/confirmation', {
    body: { state, issuer, code },
  }).catch(() => null);
  if (linked?.response.status !== 204) console.warn('Hub account link could not be confirmed', { status: linked?.response.status });
  return account(linked?.response.status === 204 ? 'linked' : 'retry');
}
