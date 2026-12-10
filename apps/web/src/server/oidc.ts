import type { HubBrowserClient } from '@platfolio/web-session/protocol';
import { configuredUrl } from '../../../identity/src/browser-identity.ts';
export { operatorIdentity } from '../../../identity/src/browser-identity.ts';
import { productApiOrigin } from './product.ts';
import { installationRole } from './installation.ts';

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
