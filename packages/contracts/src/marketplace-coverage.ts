import { z } from 'zod';
import { initialMarketplaceListingRevision, marketplacePublicationDigest, type MarketplaceListingScope } from './marketplace-publication.ts';

export type CoverageState = { teamId: string; listingId: string; state: 'active' | 'expired' | 'revoked' | 'pending'; endsAt?: string };
export type PublisherCoverageState = { coverage: CoverageState; revision: string };
export type CoverageScope = MarketplaceListingScope & { buyerTeamId: string };
export type CoverageChange = CoverageScope & {
  operationId: string;
  decisionKey: string;
  expectedRevision: string;
  action: 'grant' | 'revoke';
  endsAt?: string;
};

export type SavedCoverageGrant = { endsAt: string; revoked: boolean; revision: string };
export type CoverageResult = PublisherCoverageState | 'conflict' | 'invalid' | undefined;

export function publisherCoverage({ platformId, buyerTeamId }: CoverageScope, grant: SavedCoverageGrant | undefined,
  now: number): PublisherCoverageState {
  return {
    revision: grant?.revision ?? initialMarketplaceListingRevision,
    coverage: { teamId: buyerTeamId, listingId: platformId, state: grant ? grant.revoked ? 'revoked'
      : Date.parse(grant.endsAt) > now ? 'active' : 'expired' : 'pending',
    ...(grant ? { endsAt: grant.endsAt } : {}) },
  };
}

export function effectiveCoverage(publisher: CoverageState, paidThrough: string | undefined, now: number): CoverageState {
  if (!paidThrough || (publisher.state === 'active' && Date.parse(publisher.endsAt!) >= Date.parse(paidThrough))) return publisher;
  if (Date.parse(paidThrough) <= now && publisher.state !== 'pending') return publisher;
  return { teamId: publisher.teamId, listingId: publisher.listingId, endsAt: paidThrough,
    state: Date.parse(paidThrough) > now ? 'active' : 'expired' };
}

export function nextCoverageGrant(input: CoverageChange, saved: SavedCoverageGrant | undefined, now: number) {
  const revision = marketplacePublicationDigest([input.publisherTeamId, input.spokeId, input.platformId, input.buyerTeamId,
    input.operationId, input.decisionKey, input.expectedRevision, input.action, input.endsAt ?? null]);
  if (saved?.revision === revision) return saved;
  if ((saved?.revision ?? initialMarketplaceListingRevision) !== input.expectedRevision) return 'conflict' as const;
  if (input.action === 'grant' && (!input.endsAt || !(Date.parse(input.endsAt) > now))) return 'invalid' as const;
  return { endsAt: input.action === 'grant' ? new Date(input.endsAt!).toISOString() : new Date(now).toISOString(),
    revoked: input.action === 'revoke', revision };
}

const identifier = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const subject = { listingId: identifier };
const write = { requestKey: z.string().min(16).max(160), planId: identifier,
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/), expectedRevision: z.string().min(1).max(180) };

export const MarketplaceListingWorkerCommandSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...subject, kind: z.literal('visibility-read') }),
  z.strictObject({ ...subject, kind: z.literal('visibility-write'), requestKey: write.requestKey,
    decision: z.strictObject({ planId: write.planId, digest: write.digest, expectedRevision: write.expectedRevision,
      state: z.enum(['published', 'unlisted', 'retired']) }) }),
  z.strictObject({ ...subject, kind: z.literal('buyer-coverage-read') }),
  z.strictObject({ ...subject, kind: z.literal('coverage-read'), buyerTeamId: identifier }),
  z.strictObject({ ...subject, kind: z.literal('coverage-write'), buyerTeamId: identifier, requestKey: write.requestKey,
    decision: z.strictObject({ planId: write.planId, digest: write.digest, expectedRevision: write.expectedRevision,
      action: z.enum(['grant', 'revoke']), endsAt: z.iso.datetime({ offset: true }).optional() })
      .refine(({ action, endsAt }) => action === 'grant' ? endsAt !== undefined : endsAt === undefined) }),
]);
