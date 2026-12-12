import { createHash } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';

type Schemas = components['schemas'];

export const marketplaceListingPaths = {
  visibility: '/api/v2/bridge/marketplace/listings/:listingId/visibility',
  coverage: '/api/v2/bridge/marketplace/listings/:listingId/coverage/:buyerTeamId',
} as const;

export type VisibilityDecision = Omit<Schemas['MarketplaceListingVisibilityDecision'], 'approvalProof'>;
export type CoverageDecision = Omit<Schemas['MarketplaceListingCoverageDecision'], 'approvalProof'>;

export type MarketplaceListingOperation = { listingId: string } & (
  | { kind: 'visibility-read' }
  | { kind: 'visibility-write'; decision: VisibilityDecision; requestKey: string }
  | { kind: 'coverage-read'; buyerTeamId: string; view: 'buyer' | 'publisher' }
  | { kind: 'coverage-write'; buyerTeamId: string; decision: CoverageDecision; requestKey: string }
);

export function marketplaceListingTarget(input: MarketplaceListingOperation) {
  const scope = 'buyerTeamId' in input ? 'coverage' : 'visibility';
  const path = marketplaceListingPaths[scope].replace(':listingId', encodeURIComponent(input.listingId))
    .replace(':buyerTeamId', encodeURIComponent('buyerTeamId' in input ? input.buyerTeamId : ''));
  const purpose = 'listing-' + input.kind;
  const fields = 'decision' in input ? approvedFields(input) : 'view' in input ? [input.view] : [];
  return { path, purpose, digest: createHash('sha256').update(JSON.stringify(fields)).digest('hex') };
}

function approvedFields(input: Extract<MarketplaceListingOperation, { decision: object }>) {
  const { planId, digest, expectedRevision } = input.decision;
  const selection = input.kind === 'visibility-write' ? [input.decision.state]
    : [input.decision.action, input.decision.endsAt ?? null];
  return [input.requestKey, planId, digest, expectedRevision, ...selection];
}
