import { validateResponse } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { NotificationInbox } from '@platfolio/contracts';
import type { publicReaders } from './public-operations.ts';

type Types = components['schemas'];

export function marketplaceNotificationCatalog(contract: ProductContract, readers: ReturnType<typeof publicReaders>) {
  async function read<T>(operation: string, path: Record<string, string>, query: Record<string, unknown> = {}) {
    const result = await readers[operation]!({ path, query });
    if (!result) return;
    if (!validateResponse(contract.api, operation, 200, result).ok) throw new Error('Unexpected public marketplace record');
    return result as T;
  }
  return {
    async listing(listingId: string) {
      const listing = await read<Types['Listing']>('getPlatform', { listingId });
      if (listing?.id === listingId && listing.status === 'published') return listing;
    },
    async release(listingId: string, releaseId: string) {
      const release = await read<Types['Release']>('getPlatformRelease', { listingId, releaseId });
      if (release?.listingId === listingId && release.id === releaseId && release.status === 'published') return release;
    },
    page(listingId: string, cursor?: string) {
      return read<Types['ReleasePage']>('listPlatformReleases', { listingId }, { limit: 100, ...(cursor ? { cursor } : {}) });
    },
  };
}

export async function syncMarketplaceNotifications(inbox: Pick<NotificationInbox, 'followedPublications' | 'publishRelease'>,
  catalog: ReturnType<typeof marketplaceNotificationCatalog>, now: string, failed: () => void) {
  for (const { listingId, since } of await inbox.followedPublications()) {
    try {
      const listing = await catalog.listing(listingId);
      if (!listing) continue;
      let cursor: string | undefined;
      const seen = new Set<string>();
      do {
        const page = await catalog.page(listingId, cursor);
        if (!page) break;
        for (const release of page.items) {
          if (release.listingId !== listingId || release.kind !== listing.kind || release.status !== 'published' || !release.publishedAt ||
              release.publishedAt <= since || release.publishedAt > now) continue;
          await inbox.publishRelease({ listingId, releaseId: release.id, publisher: listing.publisher.handle,
            platformKind: listing.kind, at: release.publishedAt });
        }
        // The catalog orders releases by newest publication first. Stop after crossing the follow window.
        if (page.items.some(({ publishedAt }) => publishedAt && publishedAt <= since)) break;
        cursor = page.nextCursor;
        if (cursor && seen.has(cursor)) throw new Error('Marketplace repeated a page cursor');
        if (cursor) seen.add(cursor);
      } while (cursor);
    } catch { failed(); }
  }
}

export function startMarketplaceNotifications(inbox: NotificationInbox, catalog: ReturnType<typeof marketplaceNotificationCatalog>, failed: () => void) {
  let pending: Promise<void> | undefined;
  const observe = () => {
    pending ??= syncMarketplaceNotifications(inbox, catalog, new Date().toISOString(), failed).catch(failed).finally(() => { pending = undefined; });
  };
  const timer = setInterval(observe, 15_000);
  timer.unref();
  return async () => { clearInterval(timer); await pending; };
}
