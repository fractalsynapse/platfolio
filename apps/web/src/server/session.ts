import { createHash } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { createSessionStore, isOpaqueCredential, opaqueCredential, type RecentEnvironment } from '@platfolio/web-session';
import type { components } from '@platfolio/api-contract/product-types';
import { operatorSessionSeconds } from '../../../identity/src/operator-session.ts';
import { hubSignInOption, operatorIdentity } from './oidc.ts';
import { domainSignInBinding } from './domain-sign-in.ts';
import { productClient } from './product.ts';

const browserCookie = 'platfolio-authorization';
const sessionCookie = 'platfolio-session';
const firstSignInResumeCookie = 'platfolio-resume-first-sign-in';
const handoffSeconds = 15 * 60;
const noStore = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

export type RequestIdentity =
  | { state: 'anonymous' }
  | { state: 'unavailable' }
  | { state: 'authenticated'; session: components['schemas']['Session']; access: string; recentEnvironments?: RecentEnvironment[] };

let store: ReturnType<typeof createSessionStore> | undefined;
function sessions() {
  const connectionString = process.env.PLATFOLIO_DB_URL;
  const key = process.env.PLATFOLIO_WEB_SESSION_KEY;
  if (!connectionString || !key) throw new Error('Configure installation-local web session storage');
  return store ??= createSessionStore({ connectionString, schema: process.env.PLATFOLIO_DB_SCHEMA ?? 'platfolio', key });
}

export async function verifiedWorkspaceDomain(binding: string): Promise<boolean> {
  return sessions().verifiedWorkspaceDomain(binding);
}

function cookieOptions(origin: string) {
  return { path: '/', httpOnly: true, sameSite: 'lax' as const, secure: origin.startsWith('https:') };
}

const browserBinding = (browser: string, origin: string) =>
  createHash('sha256').update(JSON.stringify([browser, origin])).digest('base64url');

const acceptedPath = /^\/(?:dashboard|marketplace|docs|integrations|run-private|proposals|contributors|teams|people|invitations)(?:\/|$)/;
export function safeDestination(candidate: string | null, fallback = '/dashboard'): string {
  if (!candidate || candidate.length > 2048 || !candidate.startsWith('/') || /[\\\u0000-\u001f\u007f]/.test(candidate)) return fallback;
  const target = URL.parse(candidate, 'https://installation.invalid');
  if (!target || target.origin !== 'https://installation.invalid' || !acceptedPath.test(target.pathname) ||
    /%(?:2f|5c|00)/i.test(target.pathname)) return fallback;
  return target.pathname + target.search;
}

export function redirect(destination: string | URL): Response {
  return new Response(null, { status: 303, headers: { ...noStore, Location: String(destination) } });
}

export function sessionUnavailable(): Response {
  return new Response('Platfolio could not check sign-in. Try again in a moment.', {
    status: 503, headers: { ...noStore, 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

export async function resolveRequestIdentity(request: Request, cookies: AstroCookies, origin: string): Promise<RequestIdentity> {
  const handle = cookies.get(sessionCookie)?.value;
  if (!isOpaqueCredential(handle)) return { state: 'anonymous' };
  try {
    const lease = await sessions().active(handle, async (previous) => {
      const provider = operatorIdentity(origin, previous.hub);
      if (previous.hub) return provider.refresh(previous).catch(() => undefined);
      return provider.refresh(previous);
    });
    if (lease) {
      const result = await productClient(request, lease.access).GET('/account/session');
      if (result.data) return { state: 'authenticated', session: result.data, access: lease.access,
        ...(lease.recentEnvironments && { recentEnvironments: lease.recentEnvironments }) };
      if (![401, 403].includes(result.response.status)) return { state: 'unavailable' };
      await sessions().revoke(handle);
    }
    cookies.delete(sessionCookie, cookieOptions(origin));
    return { state: 'anonymous' };
  } catch {
    return { state: 'unavailable' };
  }
}

export async function rememberEnvironment(cookies: AstroCookies, destination: RecentEnvironment) {
  const handle = cookies.get(sessionCookie)?.value;
  if (isOpaqueCredential(handle)) await sessions().rememberEnvironment(handle, destination).catch(() => undefined);
}

export function sessionActionKey(cookies: AstroCookies, action: string): string | undefined {
  const handle = cookies.get(sessionCookie)?.value;
  if (!isOpaqueCredential(handle)) return;
  return createHash('sha256').update(JSON.stringify([action, handle])).digest('hex');
}

export function firstSignInActionKey(cookies: AstroCookies, origin: string, spokeId: string, path: string): string | undefined {
  const current = sessionActionKey(cookies, 'first-sign-in:' + spokeId);
  if (!current) return;
  const name = 'platfolio-first-sign-in';
  const original = cookies.get(name)?.value;
  if (original && /^[a-f0-9]{64}$/.test(original)) return original;
  // This is an idempotency key, not the web session handle. Its path binds it to this workspace.
  cookies.set(name, current, { ...cookieOptions(origin), path, maxAge: operatorSessionSeconds });
  return current;
}

export function confirmFirstSignIn(cookies: AstroCookies, origin: string, path: string, setupKey: string): Promise<Response> {
  cookies.set(firstSignInResumeCookie, setupKey, { ...cookieOptions(origin), path, maxAge: handoffSeconds });
  return startSignIn(cookies, origin, path + '?resume=first-sign-in', true);
}

export function resumeFirstSignIn(cookies: AstroCookies, origin: string, url: URL, setupKey: string): boolean {
  if (url.searchParams.get('resume') !== 'first-sign-in' || cookies.get(firstSignInResumeCookie)?.value !== setupKey) return false;
  cookies.delete(firstSignInResumeCookie, { ...cookieOptions(origin), path: url.pathname });
  return true;
}

export async function startSignIn(cookies: AstroCookies, origin: string, destination: string, confirm = false,
  options: { hub?: boolean; hubUnlinked?: boolean } = {}): Promise<Response> {
  try {
    const previous = cookies.get(browserCookie)?.value;
    const browser = isOpaqueCredential(previous) ? previous : opaqueCredential();
    const state = opaqueCredential();
    const verifier = opaqueCredential();
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const option = !confirm ? await hubSignInOption(origin) : undefined;
    if (options.hub && !option) return redirect('/sign-in?next=' + encodeURIComponent(destination));
    const hub = options.hub ? option : undefined;
    await sessions().beginAuthorization(state, browserBinding(browser, origin), { verifier, destination, ...(hub ? { hub } : {}) },
      new Date(Date.now() + handoffSeconds * 1000));
    cookies.set(browserCookie, browser, { ...cookieOptions(origin), maxAge: handoffSeconds });
    const force = confirm || cookies.get('platfolio-confirm-sign-in')?.value === '1';
    const selectedTheme = cookies.get('platfolio.theme')?.value;
    const theme = selectedTheme === 'light' || selectedTheme === 'dark' ? selectedTheme : 'system';
    return redirect(operatorIdentity(origin, hub).authorize({ state, challenge, theme, hubOption: Boolean(option),
      ...(options.hubUnlinked ? { hubUnlinked: true } : {}),
      ...(force ? { prompt: 'login' } : {}) }));
  } catch {
    return sessionUnavailable();
  }
}

export async function switchSignInToHub(cookies: AstroCookies, origin: string, state: string | undefined) {
  const browser = cookies.get(browserCookie)?.value;
  if (!isOpaqueCredential(browser) || !isOpaqueCredential(state)) return redirect('/sign-in');
  const flow = await sessions().takeAuthorization(state, browserBinding(browser, origin)).catch(() => undefined);
  return flow && !flow.hub ? startSignIn(cookies, origin, flow.destination, false, { hub: true }) : redirect('/sign-in');
}

export async function finishSignIn(request: Request, cookies: AstroCookies, origin: string): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const state = params.get('state') ?? undefined;
  const browser = cookies.get(browserCookie)?.value;
  // A completion opened in a new browser requires a fresh exchange in that browser.
  if (!isOpaqueCredential(state) || !isOpaqueCredential(browser)) return redirect('/sign-in');
  try {
    const flow = await sessions().takeAuthorization(state, browserBinding(browser, origin));
    if (!flow) return redirect('/sign-in');
    const provider = operatorIdentity(origin, flow.hub);
    if (['state', 'iss', 'code', 'error'].some((key) => params.getAll(key).length > 1) || !provider.acceptsIssuer(params.get('iss'))) {
      return new Response('The identity provider could not be verified.', { status: 400, headers: noStore });
    }
    const code = params.get('code');
    if (!code || code.length > 2048) return redirect('/sign-in?next=' + encodeURIComponent(flow.destination));
    const credentials = await provider.exchange(code, flow.verifier);
    if (!credentials) return redirect('/sign-in?next=' + encodeURIComponent(flow.destination));
    const verified = await productClient(request, credentials.access).GET('/account/session');
    if (!verified.data) {
      if (flow.hub && [401, 403].includes(verified.response.status)) {
        return redirect('/sign-in?next=' + encodeURIComponent(flow.destination) + '&hub=unlinked');
      }
      if (verified.response.status === 403) return new Response('This account has no access to this installation.', { status: 403, headers: noStore });
      console.warn('Unable to verify the new operator session', { status: verified.response.status });
      return sessionUnavailable();
    }
    const previous = cookies.get(sessionCookie)?.value;
    if (isOpaqueCredential(previous)) await sessions().revoke(previous);
    const handle = await sessions().create(credentials, new Date(Date.now() + operatorSessionSeconds * 1000),
      flow.hub ? undefined : domainSignInBinding(origin));
    cookies.set(sessionCookie, handle, { ...cookieOptions(origin), maxAge: operatorSessionSeconds });
    cookies.delete('platfolio-confirm-sign-in', cookieOptions(origin));
    return redirect(flow.destination);
  } catch (error) {
    console.warn('Unable to complete the operator sign-in handoff', { reason: error instanceof Error ? error.name : 'unknown' });
    return sessionUnavailable();
  }
}

export async function endSignIn(cookies: AstroCookies, origin: string): Promise<Response> {
  try {
    const handle = cookies.get(sessionCookie)?.value;
    const previous = isOpaqueCredential(handle) ? await sessions().revoke(handle) : undefined;
    if (previous && !await operatorIdentity(origin, previous.hub).logout(previous).catch(() => false)) {
      cookies.set('platfolio-confirm-sign-in', '1', { ...cookieOptions(origin), maxAge: operatorSessionSeconds });
    }
    cookies.delete(sessionCookie, cookieOptions(origin));
    cookies.delete(browserCookie, cookieOptions(origin));
    return redirect('/');
  } catch {
    return sessionUnavailable();
  }
}
