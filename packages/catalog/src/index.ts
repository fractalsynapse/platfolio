import { createHash } from 'node:crypto';
import { paginateById } from '@platfolio/api-contract';
import { marketplacePlatformDescriptorDigest, type MarketplaceCatalogPublication } from '@platfolio/contracts';
import { marketplaceSourceMaterialsView } from '../../contracts/src/marketplace-source.ts';
import type { components, operations } from '@platfolio/api-contract/product-types';

export { spokeAcquisitions } from './spoke-acquisitions.ts';
export { spokeRetention } from './spoke-retention.ts';
export { integrationCatalog } from './integrations.ts';

type Listing = components['schemas']['Listing'];
type Release = components['schemas']['Release'];
type ListingQuery = NonNullable<operations['listPlatforms']['parameters']['query']>;
type ReleaseQuery = NonNullable<operations['listPlatformReleases']['parameters']['query']>;
type Page<T> = { items: T[]; nextCursor?: string };
type CatalogEntry = { listing: Listing; releases: Release[]; free: boolean; acquisitions: number };

const kindByVariant = {
  'starter-template': 'starter_template',
  'shared-service': 'shared_service',
  'hosted-application': 'hosted_application',
} as const;

export function projectRelease(record: MarketplaceCatalogPublication): Release {
  const { descriptor, releaseId, platform, publishedAt, delivery, changes } = record;
  const digest = 'sha256:' + marketplacePlatformDescriptorDigest(descriptor);
  let pin: Release['pin'];
  const sourceMaterials = descriptor.source?.materials;
  const baseCompose = sourceMaterials?.compose.digest ?? record.composeDigest;
  if (descriptor.source && baseCompose && delivery === 'source') {
    pin = { kind: 'source', digest, sourceCommit: descriptor.source.revision, composeDigest: baseCompose };
  } else if (descriptor.bundle && delivery !== 'source') {
    const { compose, inventory, deployment } = descriptor.bundle;
    const services = Object.entries(deployment?.services ?? {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    const recipe = [compose, inventory, deployment?.configuration ?? null, services];
    const recipeDigest = record.recipeDigest ?? 'sha256:' + createHash('sha256').update(JSON.stringify(recipe)).digest('hex');
    const images = services.map(([service, reference]) => ({ service, digest: reference.split('@').at(-1)! }));
    pin = { kind: 'release', digest, releaseId, recipeDigest, ...(images.length ? { images } : {}) };
  } else {
    throw new Error('published release metadata does not match the retained artifact descriptor');
  }
  return { id: releaseId, listingId: platform.id, version: descriptor.version, kind: kindByVariant[platform.variant],
    status: 'published', publishedAt, pin, ...(changes ? { changes } : {}),
    // Published source pins predate the reviewed source-materials delivery record.
    ...(delivery !== 'source' || sourceMaterials ? { delivery } : {}),
    ...(sourceMaterials ? { sourceMaterials: marketplaceSourceMaterialsView(sourceMaterials) } : {}) };
}

function projectCatalog(records: readonly MarketplaceCatalogPublication[]): Map<string, CatalogEntry> {
  const items = new Map<string, CatalogEntry>();
  const ordered = [...records].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.releaseId.localeCompare(b.releaseId));
  for (const record of ordered) {
    const release = projectRelease(record);
    const free = Boolean(record.descriptor.source) || record.descriptor.bundle?.offer === 'free';
    const existing = items.get(record.platform.id);
    if (existing) {
      existing.releases.push(release);
      existing.free ||= free;
      continue;
    }
    const { id, title, slug, variant } = record.platform;
    const { publisher, summary, firstPublishedAt, visibility } = record;
    const listing: Listing = {
      id, title, slug, kind: kindByVariant[variant],
      publisher: { handle: publisher, displayName: publisher, public: true },
      status: visibility, summary, publishedAt: firstPublishedAt, latestReleaseId: release.id,
      ...(record.presentation ? { presentation: record.presentation as Listing['presentation'] & object } : {}),
    };
    items.set(id, { listing, releases: [release], free, acquisitions: record.acquisitions });
  }
  return items;
}

export function publicCatalog(records: readonly MarketplaceCatalogPublication[]) {
  const entries = projectCatalog(records);
  return {
    listPlatforms(query: ListingQuery = {}): Page<Listing> {
      const { q, kind, publisher, topic, technology, price = 'all', sort = 'newest', cursor, limit = 30 } = query;
      const words = q?.trim().toLowerCase();
      const visible = [...entries.values()].filter(({ listing, free }) =>
        listing.status === 'published' &&
        (!kind || listing.kind === kind) &&
        (!publisher || listing.publisher.handle === publisher) &&
        (!topic || listing.presentation?.topics?.includes(topic)) &&
        (!technology || listing.presentation?.technologies?.includes(technology)) &&
        (price === 'all' || free) &&
        (!words || [listing.title, listing.summary, listing.publisher.displayName].some((text) => text?.toLowerCase().includes(words))));
      visible.sort((a, b) => (sort === 'popular' ? b.acquisitions - a.acquisitions : 0) ||
        (b.listing.publishedAt ?? '').localeCompare(a.listing.publishedAt ?? '') || a.listing.id.localeCompare(b.listing.id));
      return paginateById(visible.map(({ listing }) => listing), limit, cursor, [words, kind, publisher, topic, technology, price, sort]);
    },
    getPlatform(listingId: string): Listing | undefined {
      return entries.get(listingId)?.listing;
    },
    listPlatformReleases(listingId: string, query: ReleaseQuery): Page<Release> | undefined {
      const entry = entries.get(listingId);
      if (entry) return paginateById(entry.releases, query.limit ?? 30, query.cursor, ['releases', listingId]);
    },
    getPlatformRelease(listingId: string, releaseId: string): Release | undefined {
      return entries.get(listingId)?.releases.find(({ id }) => id === releaseId);
    },
  };
}
