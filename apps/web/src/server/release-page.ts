import type { AstroGlobal } from 'astro';
import { readMarketplaceRelease } from './marketplace-deployment.ts';
import { readWorkspaceTeams } from './team.ts';
import { productClient } from './product.ts';

export async function releasePage(Astro: AstroGlobal, checkoutPaused = false) {
  const listingId = Astro.params.listingId!;
  const releaseId = Astro.params.releaseId!;
  const sdk = productClient(Astro.request);
  const selection = await readMarketplaceRelease(sdk, { listing: listingId, release: releaseId });
  if (selection.state !== 'ready') {
    Astro.locals.catalogUnavailable = selection.state === 'unavailable';
    return Astro.rewrite('/404');
  }
  const { listing, release } = selection;
  const [directory, teams, versions] = await Promise.all([
    Astro.locals.gateway.role === 'hub'
      ? sdk.GET('/platforms/{listingId}/offers', { params: { path: { listingId } } }).catch(() => undefined)
      : undefined,
    Astro.locals.identity.state === 'authenticated'
      ? readWorkspaceTeams(productClient(Astro.request, Astro.locals.identity.access))
      : undefined,
    sdk
      .GET('/platforms/{listingId}/releases', { params: { path: { listingId }, query: {} } })
      .catch(() => undefined),
  ]);
  checkoutPaused ||= directory?.data?.checkoutPaused === true;
  const offers =
    directory?.data?.items.filter(
      (offer) => offer.releaseId === release.id || (checkoutPaused && !offer.releaseId),
    ) ?? [];
  const owners = teams?.filter((team) => team.role === 'owner') ?? [];

  return { listing, release, offers, owners, versions, checkoutPaused } as const;
}
