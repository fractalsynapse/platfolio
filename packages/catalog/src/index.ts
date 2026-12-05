import { createHash } from 'node:crypto';
import { marketplacePlatformDescriptorDigest, type MarketplaceCatalogPublication } from '@platfolio/contracts';
import type { components, operations } from '@platfolio/api-contract/product-types';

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

function toRelease(record: MarketplaceCatalogPublication): Release {
  const { descriptor, releaseId, platform, publishedAt, delivery, changes } = record;
  const digest = 'sha256:' + marketplacePlatformDescriptorDigest(descriptor);
  let pin: Release['pin'];
  if (descriptor.source && record.composeDigest && delivery === 'source') {
    pin = { kind: 'source', digest, sourceCommit: descriptor.source.revision, composeDigest: record.composeDigest };
  } else if (descriptor.bundle && delivery !== 'source') {
    const { compose, inventory, deployment } = descriptor.bundle;
    const services = Object.entries(deployment?.services ?? {}).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    const recipe = [compose, inventory, deployment?.configuration ?? null, services];
    const recipeDigest = 'sha256:' + createHash('sha256').update(JSON.stringify(recipe)).digest('hex');
    const images = services.map(([service, reference]) => ({ service, digest: reference.split('@').at(-1)! }));
    pin = { kind: 'release', digest, releaseId, recipeDigest, ...(images.length ? { images } : {}) };
  } else {
    throw new Error('published release metadata does not match the retained artifact descriptor');
  }
  return { id: releaseId, listingId: platform.id, version: descriptor.version, kind: kindByVariant[platform.variant],
    status: 'published', publishedAt, delivery, pin, ...(changes ? { changes } : {}) };
}

function projectCatalog(records: readonly MarketplaceCatalogPublication[]): Map<string, CatalogEntry> {
  const items = new Map<string, CatalogEntry>();
  const ordered = [...records].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.releaseId.localeCompare(b.releaseId));
  for (const record of ordered) {
    const release = toRelease(record);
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

export class CatalogCursorError extends Error {}

function paginate<T extends { id: string }>(items: T[], limit: number, cursor: string | undefined, scope: unknown): Page<T> {
  const context = createHash('sha256').update(JSON.stringify(scope)).digest('base64url');
  let offset = 0;
  if (cursor) {
    let fields: unknown;
    try { fields = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')); } catch { throw new CatalogCursorError(); }
    if (!Array.isArray(fields) || fields[0] !== context || typeof fields[1] !== 'string') throw new CatalogCursorError();
    const index = items.findIndex(({ id }) => id === fields[1]);
    if (index < 0) throw new CatalogCursorError();
    offset = index + 1;
  }
  const page = items.slice(offset, offset + limit);
  const last = page.at(-1);
  return { items: page, ...(last && offset + page.length < items.length ? {
    nextCursor: Buffer.from(JSON.stringify([context, last.id])).toString('base64url'),
  } : {}) };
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
      return paginate(visible.map(({ listing }) => listing), limit, cursor, [words, kind, publisher, topic, technology, price, sort]);
    },
    getPlatform(listingId: string): Listing | undefined {
      return entries.get(listingId)?.listing;
    },
    listPlatformReleases(listingId: string, query: ReleaseQuery): Page<Release> | undefined {
      const entry = entries.get(listingId);
      if (entry) return paginate(entry.releases, query.limit ?? 30, query.cursor, ['releases', listingId]);
    },
    getPlatformRelease(listingId: string, releaseId: string): Release | undefined {
      return entries.get(listingId)?.releases.find(({ id }) => id === releaseId);
    },
  };
}
