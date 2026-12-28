import type { AstroGlobal } from 'astro';
import type { components } from '@platfolio/api-contract/product-types';
import { productApiOrigin } from './product.ts';
import { redirect } from './session.ts';
import { serverOwnerHub, serverOwnerReturn } from './server-owner-setup.ts';

export async function ownerAccess(Astro: AstroGlobal) {
  const hub = serverOwnerHub();
  if (Astro.locals.gateway.role !== 'spoke' || !hub) return Astro.rewrite('/404');
  const origin = Astro.locals.browserOrigin;
  const cookie = '__Host-platfolio-server-owner';
  const cookieOptions = { path: '/', secure: true, httpOnly: true, sameSite: 'lax' as const };
  const handle = Astro.cookies.get(cookie)?.value;
  const validHandle = typeof handle === 'string' && /^[A-Za-z0-9_-]{43}$/.test(handle);
  const backCookie = '__Host-platfolio-workspace-bootstrap-return';
  let back = serverOwnerReturn(hub, Astro.cookies.get(backCookie)?.value);
  let error: string | undefined;
  let credential:
    | components['schemas']['BootstrapCredential']
    | components['schemas']['IdentityAdminBootstrap']
    | undefined;
  const purpose = Astro.url.searchParams.get('credential');
  const disclose = purpose === 'owner' || purpose === 'identity_admin';
  const key = process.env.PLATFOLIO_WEB_SESSION_KEY;
  const post = (path: string, body: object | undefined, headers: Record<string, string>) =>
    fetch(new URL(path, productApiOrigin()), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    }).catch(() => undefined);
  // Keep the Origin of the password form while hiding the full page URL.
  Astro.response.headers.set('Referrer-Policy', 'strict-origin');
  Astro.response.headers.set('Cache-Control', 'no-store');

  if (Astro.request.method === 'POST') {
    const submittedFrom = Astro.request.headers.get('Origin');
    const data = await Astro.request.formData().catch(() => null);
    if (submittedFrom === hub) {
      back = serverOwnerReturn(hub, data?.get('returnTo'));
      const response = await post(
        '/api/v2/setup/server-owner/exchange',
        {
          ticket: data?.get('ticket'),
          browserVerifier: data?.get('browserVerifier'),
        },
        { Origin: origin },
      );
      const issued = response?.headers
        .get('set-cookie')
        ?.match(
          /^(__Host-platfolio-server-owner|__Host-platfolio-workspace-bootstrap-(owner|identity_admin))=([A-Za-z0-9_-]{43});.*; Max-Age=(\d+)$/,
        );
      if (response?.status === 204 && issued?.[1] && issued[3] && issued[4]) {
        const maxAge = Number(issued[4]);
        Astro.cookies.set(issued[1], issued[3], { ...cookieOptions, maxAge });
        Astro.cookies.set(backCookie, back, { ...cookieOptions, maxAge });
        return redirect(Astro.url.pathname + (issued[2] ? '?credential=' + issued[2] : ''));
      }
      const problem = response?.headers.get('Content-Type')?.startsWith('application/problem+json')
        ? ((await response.json().catch(() => undefined)) as { title?: unknown } | undefined)
        : undefined;
      if (
        response?.status === 409 &&
        problem?.title === 'This account uses its existing password. Open its sign-in page.'
      ) {
        error = problem.title;
      } else if (response?.status === 429) {
        error = 'Wait a moment before opening another handoff from the workspace record.';
      } else if (response && [400, 403, 409].includes(response.status)) {
        error = 'This handoff could not be redeemed. Open a new one from the workspace record.';
      } else {
        error =
          'The workspace couldn’t verify the temporary credential. Try again from the workspace record.';
      }
    } else if (submittedFrom === origin && validHandle) {
      const password = data?.get('password');
      if (typeof password !== 'string' || password !== data?.get('confirm')) {
        error = 'Enter the same password in both fields.';
      } else {
        const response =
          key &&
          (await post(
            '/internal/server-owner-setup/password',
            { handle, password },
            {
              Authorization: 'Bearer ' + key,
            },
          ));
        if (response && response.status === 204) {
          Astro.cookies.delete(cookie, cookieOptions);
          return redirect('/dashboard/setup');
        }
        if (response && [400, 422].includes(response.status)) {
          error = 'Choose a password that meets the workspace password requirements.';
        } else {
          Astro.cookies.delete(cookie, cookieOptions);
          error =
            'The workspace could not confirm setup. If your password is set, sign in. Otherwise open a fresh handoff from the hub.';
        }
      }
    }
  }
  if (disclose && Astro.request.method === 'GET') {
    const name = '__Host-platfolio-workspace-bootstrap-' + purpose;
    const ticket = Astro.cookies.get(name)?.value;
    const response =
      key &&
      ticket &&
      /^[A-Za-z0-9_-]{43}$/.test(ticket) &&
      (await post('/api/v2/setup/server-owner/credential', undefined, {
        Origin: origin,
        Authorization: 'Bearer ' + key,
        Cookie: name + '=' + ticket,
        'X-Platfolio-Bootstrap-Purpose': purpose,
      }));
    if (response && response.ok) credential = await response.json().catch(() => undefined);
    else
      error =
        response && response.status === 409
          ? 'This account uses its existing password. Open its sign-in page.'
          : 'The workspace couldn’t confirm the credential. Open a fresh handoff from the hub.';
  }
  const showPassword = !disclose && validHandle && Boolean(Astro.cookies.get(cookie));
  const trust =
    Astro.locals.gateway.role === 'spoke' &&
    (JSON.parse(process.env.PLATFOLIO_SERVER_OWNER_SETUP ?? '{}') as { identity?: string });
  const consoleUrl =
    trust && trust.identity ? new URL('/admin/master/console/', trust.identity).href : undefined;
  return {
    showPassword,
    error,
    site: origin,
    admin: purpose === 'identity_admin',
    credential,
    back,
    consoleUrl,
    disclose,
  };
}
