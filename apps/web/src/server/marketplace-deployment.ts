import type { AstroCookies } from 'astro';
import { releaseHref } from '@platfolio/ui/components/catalog.ts';
import type { productClient } from './product.ts';

interface Selection { listing: string; release: string }

const id = /^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/;
const cookie = 'platfolio-marketplace-selection';

export function marketplaceSelection(query: URLSearchParams): Selection | undefined {
  const listing = query.get('listing');
  const release = query.get('release');
  if (listing && release && id.test(listing) && id.test(release)) return { listing, release };
}

export function marketplaceDeploymentHref(selection: Selection) {
  return releaseHref(selection.listing, selection.release) + '/deploy';
}

export async function readMarketplaceRelease(client: ReturnType<typeof productClient>, selection: Selection) {
  const listingId = selection.listing;
  const releaseId = selection.release;
  const [listing, release] = await Promise.all([
    client.GET('/platforms/{listingId}', { params: { path: { listingId } } }).catch(() => null),
    client.GET('/platforms/{listingId}/releases/{releaseId}', { params: { path: { listingId, releaseId } } }).catch(() => null),
  ]);
  if (listing?.response.status === 404 || release?.response.status === 404) return { state: 'hidden' as const };
  if (!listing?.data || !release?.data) return { state: 'unavailable' as const };
  if (listing.data.id !== listingId || release.data.id !== releaseId || release.data.listingId !== listingId) return { state: 'hidden' as const };
  return { state: 'ready' as const, listing: listing.data, release: release.data };
}

export function marketplaceWorkspaceHref(site: string, selection: Selection): string | undefined {
  const url = URL.parse(site);
  if (!url || url.username || url.password || (url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) return;
  return new URL('/dashboard?' + new URLSearchParams({ ...selection }), url.origin).href;
}

export function rememberMarketplaceSelection(cookies: AstroCookies, origin: string, selection: Selection) {
  cookies.set(cookie, new URLSearchParams({ ...selection }).toString(), {
    path: '/dashboard', maxAge: 3600, httpOnly: true, sameSite: 'lax', secure: origin.startsWith('https:'),
  });
}

export function recalledMarketplaceSelection(cookies: AstroCookies) {
  return marketplaceSelection(new URLSearchParams(cookies.get(cookie)?.value));
}
