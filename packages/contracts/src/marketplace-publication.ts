import { createHash } from 'node:crypto';
import type { MarketplaceCatalogPublication, MarketplacePlatformDescriptor, MarketplacePublisherPlatform } from './marketplace-release.ts';

export const marketplacePublicationPath = '/api/v2/bridge/marketplace/publications';

export function marketplacePublicationDigest(input: unknown) {
  const document = JSON.stringify(input, (_key, value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right))) : value);
  return 'sha256:' + createHash('sha256').update(document).digest('hex');
}

export const retainedPublicationInstaller = 'retained-compose@1';
export const publicPublicationInstaller = 'public-compose@1';
export const approvedArtifactNamespacePattern = /^approved\/[a-f0-9]{64}$/;
export const publicArtifactRepository = /^(?:docker\.io|ghcr\.io)\/[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)+$/;

export function portablePublicationInstaller(installer: string) {
  return installer === publicPublicationInstaller || installer === retainedPublicationInstaller;
}

export function approvedArtifactNamespace(slug: string, version: string, images: readonly { service: string; digest: string }[]) {
  const pins = images.map(({ service, digest }) => [service, digest]).sort(([left], [right]) => left!.localeCompare(right!));
  return 'approved/' + marketplacePublicationDigest(['oci-release-v1', slug, version, pins]).slice(7);
}

export function approvedArtifactCoordinates(reference: string) {
  const match = /^([^/]+)\/(approved\/[a-f0-9]{64})\/([a-z0-9]+(?:[-_][a-z0-9]+)*)@(sha256:[a-f0-9]{64})$/.exec(reference);
  if (match) return { host: match[1]!, namespace: match[2]!, image: { repo: match[2] + '/' + match[3], digest: match[4]!, tag: 'release' } };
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
  delivery: 'source' | 'public_upstream' | 'hub_registry' | 'mixed';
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

export type TaggedComposeAutomation = {
  grant: { personId: string; planId: string; digest: string };
  repository: string;
  repositoryId: number;
  composePath: string;
  workflow: string;
  workflowDigest: string;
  tagPrefix: string;
  integrationRevision: number;
  integrationDigest: string;
};
export type ApprovedHubMarketplacePublication = Omit<ApprovedMarketplacePublication, 'spokeId' | 'registryDigest'> & {
  hubApproval: TaggedComposeAutomation['grant'];
  automation?: Omit<TaggedComposeAutomation, 'grant'>;
  expectedAutomation?: TaggedComposeAutomation;
};
export type ApprovedHubMarketplaceSelection = Omit<ApprovedMarketplaceSelection, 'spokeId' | 'registryDigest'> & { hubPersonId: string };

export type ApprovedMarketplaceResult = MarketplaceCatalogPublication | 'conflict' | undefined;

export type MarketplaceListingScope = Pick<ApprovedMarketplaceSelection, 'publisherTeamId' | 'spokeId' | 'registryDigest' | 'platformId'>;
export type MarketplaceListingAvailability = { state: MarketplaceCatalogPublication['visibility']; revision: string };
export type MarketplaceListingAvailabilityChange = MarketplaceListingScope & {
  operationId: string;
  decisionKey?: string;
  expectedRevision: string;
  state: MarketplaceListingAvailability['state'];
};

export const initialMarketplaceListingRevision = 'initial';

export function marketplaceListingDecisionRevision({ publisherTeamId, platformId, spokeId, operationId, expectedRevision, state, decisionKey }: MarketplaceListingAvailabilityChange) {
  return marketplacePublicationDigest([publisherTeamId, platformId, spokeId, operationId, expectedRevision, state, ...(decisionKey ? [decisionKey] : [])]);
}
