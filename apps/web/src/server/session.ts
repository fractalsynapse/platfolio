import { createHash } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { isOpaqueCredential, opaqueCredential, webHandoffSeconds as handoffSeconds, type RecentEnvironment, type Authorization } from '@platfolio/web-session/protocol';
import type { SessionSubject } from '../../../../packages/web-session/src/runner-continuation.ts';
import { isOperatorActivity } from './session-activity.ts';
import { webSession } from './session-service.ts';
import type { components } from '@platfolio/api-contract/product-types';
import { operatorSessionSeconds } from '../../../identity/src/operator-session.ts';
import { hubSignInOption, operatorIdentity } from './oidc.ts';
import { domainSignInBinding } from './domain-sign-in.ts';
import { productClient } from './product.ts';
import { consumeFleetInstaller } from '../../../../integrations/server/web/download-fleet-installer.ts';

const browserCookie = 'platfolio-authorization';
const sessionCookie = 'platfolio-session';
const signInRequiredCookie = 'platfolio-confirm-sign-in';
export type FirstSignInPurpose = 'first-sign-in' | 'identity-admin' | 'server-owner-setup' | 'server-owner-credential' | 'server-admin-credential';
const noStore = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };

export type RequestIdentity =
  | { state: 'anonymous'; expiredSubject?: SessionSubject }
  | { state: 'unavailable' }
  | { state: 'authenticated'; session: components['schemas']['Session']; access: string; recentEnvironments?: RecentEnvironment[] };

export function verifiedWorkspaceDomain(binding: string) {
  return webSession({ action: 'verify-domain', binding });
}

function cookieOptions(origin: string) {
  return { path: '/', httpOnly: true, sameSite: 'lax' as const, secure: origin.startsWith('https:') };
}

const browserBinding = (browser: string, origin: string) =>
  createHash('sha256').update(JSON.stringify([browser, origin])).digest('base64url');

const acceptedPath = /^\/(?:dashboard|marketplace|docs|integrations|run-private|proposals|contributors|teams|people|invitations|priority-credits)(?:\/|$)/;
export function safeDestination(candidate: string | null, fallback = '/dashboard'): string {
  if (!candidate || candidate.length > 2048 || !candidate.startsWith('/') || /[\\\u0000-\u001f\u007f]/.test(candidate)) return fallback;
  const target = URL.parse(candidate, 'https://installation.invalid');
  if (!target || target.origin !== 'https://installation.invalid' ||
    (target.pathname !== '/feedback-connect' && !acceptedPath.test(target.pathname)) ||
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
    const lease = await webSession({ action: 'active', handle });
    if (lease) {
      const result = await productClient(request, lease.access).GET('/account/session');
      if (result.data) {
        if (isOperatorActivity(request, origin)) {
          const renewed = await webSession({ action: 'touch', handle, subject: { installationId: result.data.installationId,
            issuer: result.data.issuer, subjectId: result.data.subjectId } }).catch(() => undefined);
          if (renewed === false) {
            requireSignIn(cookies, origin);
            return { state: 'anonymous' };
          }
          if (renewed) cookies.set(sessionCookie, handle, { ...cookieOptions(origin), maxAge: operatorSessionSeconds });
        }
        return { state: 'authenticated', session: result.data, access: lease.access,
          ...(lease.recentEnvironments && { recentEnvironments: lease.recentEnvironments }) };
      }
      if (![401, 403].includes(result.response.status)) return { state: 'unavailable' };
      await webSession({ action: 'revoke', handle, endIdentity: false });
    }
    const expiredSubject = request.method === 'POST' && !lease
      ? await webSession({ action: 'expired-subject', handle }).catch(() => null) : null;
    requireSignIn(cookies, origin);
    return { state: 'anonymous', ...(expiredSubject ? { expiredSubject } : {}) };
  } catch {
    return { state: 'unavailable' };
  }
}

function requireSignIn(cookies: AstroCookies, origin: string) {
  cookies.delete(sessionCookie, cookieOptions(origin));
  cookies.set(signInRequiredCookie, '1', { ...cookieOptions(origin), maxAge: operatorSessionSeconds });
}

export async function rememberEnvironment(cookies: AstroCookies, destination: RecentEnvironment) {
  const handle = cookies.get(sessionCookie)?.value;
  if (isOpaqueCredential(handle)) await webSession({ action: 'remember', handle, destination }).catch(() => undefined);
}

export function sessionActionKey(cookies: AstroCookies, action: string): string | undefined {
  const handle = cookies.get(sessionCookie)?.value;
  if (!isOpaqueCredential(handle)) return;
  return createHash('sha256').update(JSON.stringify([action, handle])).digest('hex');
}

export function firstSignInActionKey(cookies: AstroCookies, origin: string, spokeId: string, path: string,
  purpose: FirstSignInPurpose = 'first-sign-in'): string | undefined {
  const current = sessionActionKey(cookies, purpose + ':' + spokeId);
  if (!current) return;
  const name = 'platfolio-' + purpose;
  const original = cookies.get(name)?.value;
  if (original && /^[a-f0-9]{64}$/.test(original)) return original;
  // This is an idempotency key, not the web session handle. Its path binds it to this workspace.
  cookies.set(name, current, { ...cookieOptions(origin), path, maxAge: operatorSessionSeconds });
  return current;
}

export function confirmFirstSignIn(cookies: AstroCookies, origin: string, path: string, setupKey: string,
  purpose: FirstSignInPurpose = 'first-sign-in'): Promise<Response> {
  cookies.set('platfolio-resume-' + purpose, setupKey, { ...cookieOptions(origin), path, maxAge: handoffSeconds });
  return startSignIn(cookies, origin, path + '?resume=' + purpose, true);
}

export function resumeFirstSignIn(cookies: AstroCookies, origin: string, url: URL, setupKey: string,
  purpose: FirstSignInPurpose = 'first-sign-in'): boolean {
  const name = 'platfolio-resume-' + purpose;
  if (url.searchParams.get('resume') !== purpose || cookies.get(name)?.value !== setupKey) return false;
  cookies.delete(name, { ...cookieOptions(origin), path: url.pathname });
  return true;
}

export async function startSignIn(cookies: AstroCookies, origin: string, destination: string, confirm = false,
  options: { hub?: boolean; hubUnlinked?: boolean; localOnly?: boolean; runnerContinuation?: Authorization['runnerContinuation'] } = {}): Promise<Response> {
  try {
    const previous = cookies.get(browserCookie)?.value;
    const browser = isOpaqueCredential(previous) ? previous : opaqueCredential();
    const state = opaqueCredential();
    const verifier = opaqueCredential();
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const option = !confirm && !options.localOnly ? await hubSignInOption(origin) : undefined;
    if (options.hub && !option) return redirect('/sign-in?next=' + encodeURIComponent(destination));
    const hub = options.hub ? option : undefined;
    await webSession({ action: 'begin', state, browser: browserBinding(browser, origin),
      handoff: { verifier, destination, ...(hub ? { hub } : {}),
        ...(options.runnerContinuation ? { runnerContinuation: options.runnerContinuation } : {}) } });
    cookies.set(browserCookie, browser, { ...cookieOptions(origin), maxAge: handoffSeconds });
    const force = confirm || cookies.get(signInRequiredCookie)?.value === '1';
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
  const flow = await webSession({ action: 'take', state, browser: browserBinding(browser, origin) }).catch(() => undefined);
  return flow && !flow.hub && !flow.runnerContinuation && !flow.runnerAttachment ? startSignIn(cookies, origin, flow.destination, false, { hub: true }) : redirect('/sign-in');
}

export async function finishSignIn(request: Request, cookies: AstroCookies, origin: string): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const state = params.get('state') ?? undefined;
  const browser = cookies.get(browserCookie)?.value;
  // A completion opened in a new browser requires a fresh exchange in that browser.
  if (!isOpaqueCredential(state) || !isOpaqueCredential(browser)) return redirect('/sign-in');
  try {
    const flow = await webSession({ action: 'take', state, browser: browserBinding(browser, origin) });
    if (!flow || flow.runnerAttachment) return redirect('/sign-in');
    const provider = operatorIdentity(origin, flow.hub);
    if (['state', 'iss', 'code', 'error'].some((key) => params.getAll(key).length > 1) || !provider.acceptsIssuer(params.get('iss'))) {
      return new Response('The identity provider could not be verified.', { status: 400, headers: noStore });
    }
    const code = params.get('code');
    if (!code || code.length > 2048) return flow.runnerContinuation
      ? returnToRunner(cookies, origin, flow.destination, 'cancelled')
      : redirect('/sign-in?next=' + encodeURIComponent(flow.destination));
    const credentials = await provider.exchange(code, flow.verifier);
    if (!credentials) return flow.runnerContinuation
      ? returnToRunner(cookies, origin, flow.destination, 'cancelled')
      : redirect('/sign-in?next=' + encodeURIComponent(flow.destination));
    const verified = await productClient(request, credentials.access).GET('/account/session');
    if (!verified.data) {
      if (flow.hub && [401, 403].includes(verified.response.status)) {
        return redirect('/sign-in?next=' + encodeURIComponent(flow.destination) + '&hub=unlinked');
      }
      if (verified.response.status === 403) return new Response('This account has no access to this installation.', { status: 403, headers: noStore });
      console.warn('Unable to verify the new operator session', { status: verified.response.status });
      return sessionUnavailable();
    }
    const pending = flow.runnerContinuation;
    if (pending && (pending.session.issuer !== verified.data.issuer ||
        pending.session.installationId !== verified.data.installationId || pending.session.subjectId !== verified.data.subjectId)) {
      return returnToRunner(cookies, origin, flow.destination, 'account');
    }
    const previous = cookies.get(sessionCookie)?.value;
    if (isOpaqueCredential(previous)) await webSession({ action: 'revoke', handle: previous, endIdentity: false });
    const binding = flow.hub ? undefined : domainSignInBinding(origin);
    const { installationId, issuer, subjectId } = verified.data;
    const handle = await webSession({ action: 'create', credentials, subject: { installationId, issuer, subjectId },
      ...(binding ? { domainBinding: binding } : {}) });
    cookies.set(sessionCookie, handle, { ...cookieOptions(origin), maxAge: operatorSessionSeconds });
    cookies.delete(signInRequiredCookie, cookieOptions(origin));
    if (pending) {
      const { resumeRunnerAction } = await import('../../../../integrations/server/web/runner-action-resume.ts');
      return resumeRunnerAction(request, cookies, origin, flow.destination, browserBinding(handle + ':' + browser, origin),
        pending.intent, credentials.access, verified.data);
    }
    return redirect(flow.destination);
  } catch (error) {
    console.warn('Unable to complete the operator sign-in handoff', { reason: error instanceof Error ? error.name : 'unknown' });
    return sessionUnavailable();
  }
}

export async function endSignIn(cookies: AstroCookies, origin: string): Promise<Response> {
  try {
    const handle = cookies.get(sessionCookie)?.value;
    if (isOpaqueCredential(handle) && !await webSession({ action: 'revoke', handle, endIdentity: true })) {
      cookies.set(signInRequiredCookie, '1', { ...cookieOptions(origin), maxAge: operatorSessionSeconds });
    }
    cookies.delete(sessionCookie, cookieOptions(origin));
    cookies.delete(browserCookie, cookieOptions(origin));
    return redirect('/');
  } catch {
    return sessionUnavailable();
  }
}

const runnerOutcomeCookie = 'platfolio-runner-outcome';
export function returnToRunner(cookies: AstroCookies, origin: string, destination: string, outcome: string): Response {
  const safe = safeDestination(destination);
  cookies.set(runnerOutcomeCookie, outcome, { ...cookieOptions(origin), path: new URL(safe, origin).pathname, maxAge: handoffSeconds });
  return redirect(safe);
}

export function readRunnerOutcome(cookies: AstroCookies, origin: string, path: string) {
  const outcome = cookies.get(runnerOutcomeCookie)?.value;
  if (outcome) cookies.delete(runnerOutcomeCookie, { ...cookieOptions(origin), path });
  return outcome;
}

export async function takeRunnerAttachment(request: Request, cookies: AstroCookies, origin: string, state: string) {
  const browser = cookies.get(browserCookie)?.value;
  const handle = cookies.get(sessionCookie)?.value;
  if (!isOpaqueCredential(state) || !isOpaqueCredential(browser) || !isOpaqueCredential(handle)) return new Response(null, { status: 404, headers: noStore });
  const identity = await resolveRequestIdentity(request, cookies, origin);
  if (identity.state !== 'authenticated') return new Response(null, { status: 404, headers: noStore });
  const flow = await webSession({ action: 'take', state, browser: browserBinding(handle + ':' + browser, origin) }).catch(() => undefined);
  const attachment = flow?.runnerAttachment;
  if (!attachment) return new Response(null, { status: 404, headers: noStore });
  const owner = await productClient(request, identity.access).GET('/teams/{teamId}', {
    params: { path: { teamId: attachment.teamId } },
  }).catch(() => undefined);
  if (owner?.data?.role !== 'owner') return new Response(null, { status: 404, headers: noStore });
  if (attachment.download) {
    const file = await consumeFleetInstaller(identity.access, attachment.teamId, { download: { rel: 'installer', href: attachment.download } });
    return file ?? new Response(null, { status: 404, headers: noStore });
  }
  return new Response(attachment.content, { headers: { ...noStore, 'Content-Type': 'application/x-sh',
    'Content-Disposition': 'attachment; filename="' + attachment.filename + '"', 'X-Content-Type-Options': 'nosniff' } });
}
