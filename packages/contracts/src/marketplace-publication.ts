import { createHash } from 'node:crypto';
import type { MarketplaceCatalogPublication, MarketplacePlatformDescriptor, MarketplacePublisherPlatform } from './marketplace-release.ts';

export const marketplacePublicationPath = '/api/v2/bridge/marketplace/publications';

export function marketplacePublicationDigest(input: unknown) {
  const document = JSON.stringify(input, (_key, value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))) : value);
  return 'sha256:' + createHash('sha256').update(document).digest('hex');
}

export type MarketplacePublicationIntent = {
  planId: string;
  draftReleaseId: string;
  digest: string;
  projection: object;
};

export type ApprovedMarketplacePublication = {
  platform: MarketplacePublisherPlatform;
  descriptor: MarketplacePlatformDescriptor;
  spokeId: string;
  registryDigest: string;
  publicationDigest: string;
  recipeDigest: string;
  summary: string;
  visibility: 'published' | 'unlisted';
  presentation?: object;
  changes?: string;
};

export type ApprovedMarketplaceSelection = {
  publisherTeamId: string;
  spokeId: string;
  registryDigest: string;
  platformId: string;
  version: string;
  publicationDigest: string;
};

export type ApprovedMarketplaceResult = MarketplaceCatalogPublication | 'conflict' | undefined;
