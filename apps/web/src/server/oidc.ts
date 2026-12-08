import { CALLBACK_PATH, LOGIN_SCOPES, PKCE_METHOD, WEB_CLIENT_ID, refreshAt } from '../../../identity/src/browser-auth-policy.ts';
import type { Credentials, HubBrowserClient } from '@platfolio/web-session';
import { productApiOrigin } from './product.ts';
import { installationRole } from './installation.ts';

function configuredUrl(raw: string | undefined): URL {
  if (!raw) throw new Error('Configure the web identity origins');
  const url = new URL(raw);
  if (url.username || url.password || url.search || url.hash) throw new Error('Invalid web identity origin');
  return url;
}

function webOrigin(raw: string | undefined): URL {
  const url = configuredUrl(raw);
  if (url.pathname !== '/') throw new Error('Configure a web origin without a pathname');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new Error('Use HTTPS or the local Compose browser origin');
  }
  return url;
}

export function siteOrigin(): string {
  return webOrigin(process.env.PLATFOLIO_SITE_ORIGIN).origin;
}

export async function hubSignInOption(origin: string): Promise<HubBrowserClient | undefined> {
  if (installationRole() !== 'spoke' || origin !== siteOrigin()) return;
  try {
    const response = await fetch(new URL('/api/v1/auth/hub', productApiOrigin()), {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(1800),
    });
    if (!response.ok) return;
    const { enabled, issuer, clientId } = await response.json();
    const provider = typeof issuer === 'string' ? URL.parse(issuer) : undefined;
    if (enabled !== true || !provider || provider.href !== issuer || provider.username || provider.password || provider.search || provider.hash ||
        !/^\/realms\/[A-Za-z0-9_.-]+$/.test(provider.pathname) ||
        provider.protocol !== 'https:' && !(provider.protocol === 'http:' && provider.hostname === '127.0.0.1') ||
        typeof clientId !== 'string' || !/^[A-Za-z0-9_.-]{1,128}$/.test(clientId) || ['platfolio-web', 'platfolio-api'].includes(clientId)) return;
    return { issuer, clientId };
  } catch { return; }
}

/** Railway terminates TLS before the Node server. The configured origin supplies the scheme. */
export function browserSiteOrigin(request: Request): string | undefined {
  const host = request.headers.get('Host')?.toLowerCase();
  const canonical = webOrigin(process.env.PLATFOLIO_SITE_ORIGIN);
  if (host === canonical.host) return canonical.origin;
  const additional = process.env.PLATFOLIO_ADDITIONAL_SITE_ORIGIN;
  if (process.env.PLATFOLIO_INSTALLATION_ROLE !== 'private' || !additional) return;
  const alias = webOrigin(additional);
  if (alias.origin !== additional || alias.protocol !== canonical.protocol) throw new Error('Configure an exact additional private site origin');
  if (host === alias.host) return alias.origin;
}

export function operatorIdentity(origin: string, hub?: HubBrowserClient) {
  const issuer = configuredUrl(hub?.issuer ?? process.env.PLATFOLIO_IDENTITY_ISSUER);
  if (!/^\/realms\/[A-Za-z0-9_.-]+$/.test(issuer.pathname)) throw new Error('Configure a Keycloak realm issuer');
  const redirect = origin + CALLBACK_PATH;
  const internalOrigin = hub ? undefined : process.env.PLATFOLIO_INTERNAL_IDENTITY_ORIGIN;
  const clientId = hub?.clientId ?? WEB_CLIENT_ID;
  const keycloak = (route: string) => new URL(issuer.pathname + '/protocol/openid-connect/' + route, issuer);

  async function backchannel(route: 'token' | 'logout' | 'revoke', fields: Record<string, string>) {
    const outward = keycloak(route);
    const url = internalOrigin ? new URL(outward.pathname, configuredUrl(internalOrigin)) : outward;
    return fetch(url, {
      method: 'POST',
      headers: { Host: issuer.host },
      body: new URLSearchParams({ client_id: clientId, ...fields }),
      signal: AbortSignal.timeout(4500),
      redirect: 'error',
    });
  }

  async function credentials(fields: Record<string, string>): Promise<Credentials | undefined> {
    const result = await backchannel('token', fields);
    if (result.status === 400) {
      const failure = await result.json() as { error?: string };
      if (failure.error === 'invalid_grant') return;
    }
    if (!result.ok) throw new Error('The installation identity provider could not issue a session');
    const payload = await result.json() as {
      access_token?: string; refresh_token?: string; expires_in?: number; token_type?: string;
    };
    if (!payload.access_token || !payload.refresh_token || payload.token_type?.toLowerCase() !== 'bearer') {
      throw new Error('The installation identity provider returned an incomplete session');
    }
    const renewAt = refreshAt({ nowMs: Date.now(), expiresIn: payload.expires_in ?? 0 });
    if (!renewAt) throw new Error('The installation identity provider did not set a session expiry');
    return { access: payload.access_token, refresh: payload.refresh_token, refreshAt: renewAt, ...(hub ? { hub } : {}) };
  }

  return {
    authorize({ state, challenge, prompt, theme, hubOption, hubUnlinked }: { state: string; challenge: string; prompt?: 'login';
      theme: 'light' | 'dark' | 'system'; hubOption?: boolean; hubUnlinked?: boolean }) {
      const url = keycloak('auth');
      url.search = new URLSearchParams({
        response_type: 'code', scope: hub ? 'openid platfolio.hub-sign-in' : LOGIN_SCOPES, client_id: clientId, redirect_uri: redirect,
        state, code_challenge: challenge, code_challenge_method: PKCE_METHOD, platfolio_theme: theme, ...(prompt ? { prompt } : {}),
        ...(!hub && hubOption ? { platfolio_hub_sign_in: '1' } : {}),
        ...(!hub && hubUnlinked ? { platfolio_hub_unlinked: '1' } : {}),
      }).toString();
      return url;
    },
    async exchange(code: string, verifier: string) {
      return credentials({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect });
    },
    refresh(previous: Credentials) {
      return credentials({ grant_type: 'refresh_token', refresh_token: previous.refresh });
    },
    async logout(previous: Credentials) {
      const result = hub ? await backchannel('revoke', { token: previous.refresh, token_type_hint: 'refresh_token' })
        : await backchannel('logout', { refresh_token: previous.refresh });
      return result.ok;
    },
    acceptsIssuer(value: string | null) { return value === issuer.href; },
  };
}
