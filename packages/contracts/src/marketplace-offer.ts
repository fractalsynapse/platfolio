import { z } from 'zod';
import { MarketplacePlatformAcquisitionInputSchema } from './marketplace-release.ts';
import type { AuditEntry } from './persistence.ts';

const terms = {
  title: z.string().min(1).max(160),
  price: z.object({ amountMinor: z.number().int().min(1).max(99_999_999), currency: z.string().regex(/^[A-Z]{3}$/) }).strict(),
  available: z.boolean(),
};

export const MarketplaceOfferInputSchema = z.discriminatedUnion('kind', [
  z.object({
    ...terms,
    kind: z.literal('release'),
    release: MarketplacePlatformAcquisitionInputSchema,
    maintenanceDays: z.number().int().min(1).max(3650),
  }).strict(),
  z.object({
    ...terms,
    kind: z.literal('service'),
    projectId: MarketplacePlatformAcquisitionInputSchema.shape.platformId,
    service: z.literal('development-participation'),
    monthlyPriorityCredits: z.number().int().min(1).max(2147483647),
  }).strict(),
]);
export type MarketplaceOfferInput = z.infer<typeof MarketplaceOfferInputSchema>;

export const MarketplaceOfferRevisionSchema = z.object({
  id: z.uuid(),
  sellerTeamId: z.string().min(1),
  revision: z.number().int().min(1).max(2147483647),
  offer: MarketplaceOfferInputSchema,
}).strict();
export type MarketplaceOfferRevision = z.infer<typeof MarketplaceOfferRevisionSchema>;

export function marketplaceOfferTarget(offer: MarketplaceOfferInput) {
  return offer.kind === 'release'
    ? { kind: offer.kind, release: offer.release }
    : { kind: offer.kind, projectId: offer.projectId, service: offer.service };
}

export function marketplaceOfferRevisionAudit(actorRef: string, { id, sellerTeamId, revision }: MarketplaceOfferRevision): Omit<AuditEntry, 'id' | 'at'> {
  return { actorKind: 'user', actorRef, action: 'marketplace.offer.publish', target: id, detail: { teamId: sellerTeamId, revision } };
}
