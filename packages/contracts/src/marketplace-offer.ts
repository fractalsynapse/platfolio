import { z } from 'zod';
import { MarketplacePlatformAcquisitionInputSchema } from './marketplace-release.ts';
import type { AuditEntry } from './persistence.ts';

const terms = {
  title: z.string().min(1).max(160),
  price: z.object({ amountMinor: z.number().int().min(1).max(99_999_999), currency: z.string().regex(/^[A-Z]{3}$/) }).strict(),
  available: z.boolean(),
  description: z.string().trim().min(1).max(8000).optional(),
  sellerRevisionState: z.enum(['draft', 'inactive']).optional(),
};

export const MarketplaceMerchantSchema = z.object({
  name: z.string().min(1).max(160),
  supportUrl: z.string().url().refine(value => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  }),
}).strict();

export const MarketplaceSellerSchema = z.object({
  state: z.enum(['not-connected', 'onboarding', 'ready', 'restricted', 'disconnected']),
  requirements: z.array(z.string()), merchant: MarketplaceMerchantSchema.optional(),
}).strict();

export const MarketplaceOfferInputSchema = z.discriminatedUnion('kind', [
  z.object({
    ...terms,
    kind: z.literal('release'),
    release: MarketplacePlatformAcquisitionInputSchema,
    maintenanceDays: z.number().int().min(1).max(3650),
    releaseAccessOnly: z.literal(true).optional(),
    coverageInterval: z.literal('month').optional(),
    connectedSeller: MarketplaceMerchantSchema.optional(),
  }).strict(),
  z.object({
    ...terms,
    kind: z.literal('service'),
    projectId: MarketplacePlatformAcquisitionInputSchema.shape.platformId,
    service: z.literal('development-participation'),
    monthlyPriorityCredits: z.number().int().min(1).max(2147483647),
  }).strict(),
  z.object({
    ...terms,
    kind: z.literal('service-delivery'),
    projectId: MarketplacePlatformAcquisitionInputSchema.shape.platformId,
    deliveryUrl: MarketplaceMerchantSchema.shape.supportUrl,
    connectedSeller: MarketplaceMerchantSchema,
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
    : offer.kind === 'service'
      ? { kind: offer.kind, projectId: offer.projectId, service: offer.service }
      : { kind: offer.kind, projectId: offer.projectId };
}

export function marketplaceOfferAnchor(offer: MarketplaceOfferInput) {
  return { ...marketplaceOfferTarget(offer), ...(offer.kind !== 'service' && offer.connectedSeller ? { connectedSeller: offer.connectedSeller } : {}) };
}

export function marketplaceOfferRevisionAudit(actorRef: string, { id, sellerTeamId, revision }: MarketplaceOfferRevision): Omit<AuditEntry, 'id' | 'at'> {
  return { actorKind: 'user', actorRef, action: 'marketplace.offer.publish', target: id, detail: { teamId: sellerTeamId, revision } };
}
