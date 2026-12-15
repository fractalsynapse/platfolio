import { z } from 'zod';
import { MarketplaceSourceMaterialsSchema } from './marketplace-source.ts';
import { marketplacePublicationDigest } from './marketplace-publication.ts';
import { MarketplaceAcquisitionReceiptSchema, marketplacePlatformDescriptorDigest } from './marketplace-release.ts';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/);
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const artifact = z.strictObject({ service: slug, digest, repository: z.string().min(1).max(256).optional(),
  mediaType: z.string().min(1).max(160).optional() });
const pin = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('source'), digest, sourceCommit: z.string().regex(/^[a-f0-9]{40}([a-f0-9]{24})?$/),
    composeDigest: digest, images: z.array(artifact).max(100).optional() }),
  z.strictObject({ kind: z.literal('release'), digest, releaseId: id, recipeDigest: digest, images: z.array(artifact).max(100).optional() }),
]);

export const SpokeAcquiredReleaseSchema = z.strictObject({
  receipt: z.strictObject({ id, teamId: id, releaseId: id, acquiredAt: z.iso.datetime(), pin,
    platformTitle: z.string().trim().min(1).max(140).optional(), version: z.string().min(1).max(80).optional(),
    sourceMaterials: MarketplaceSourceMaterialsSchema.optional(),
    orderId: id.optional(), coverageUntil: z.iso.datetime().optional() }),
  acquisition: MarketplaceAcquisitionReceiptSchema,
}).refine(({ receipt, acquisition }) => {
  const { descriptorDigest, ...descriptor } = acquisition.release;
  if (receipt.id !== acquisition.id || receipt.teamId !== acquisition.teamId || receipt.acquiredAt !== acquisition.acquiredAt ||
    (receipt.version !== undefined && receipt.version !== descriptor.version) ||
    receipt.pin.digest !== 'sha256:' + descriptorDigest || marketplacePlatformDescriptorDigest(descriptor) !== descriptorDigest) return false;
  if (receipt.pin.kind === 'source') {
    const source = descriptor.source;
    if (source?.revision !== receipt.pin.sourceCommit) return false;
    return source.materials ? Boolean(receipt.sourceMaterials) && source.materials.compose.digest === receipt.pin.composeDigest &&
      marketplacePublicationDigest(source.materials) === marketplacePublicationDigest(receipt.sourceMaterials) : !receipt.sourceMaterials;
  }
  return !!descriptor.bundle && !receipt.sourceMaterials && receipt.pin.releaseId === receipt.releaseId;
}, { message: 'Receipt and descriptor must identify the same verified release' });
export type SpokeAcquiredRelease = z.infer<typeof SpokeAcquiredReleaseSchema>;

export const SpokeAcquisitionRequestSchema = z.strictObject({
  teamId: id, personId: id, requestDigest: digest, releaseId: id, orderId: id.optional(),
});
export type SpokeAcquisitionRequest = z.infer<typeof SpokeAcquisitionRequestSchema>;
export type SpokeAcquisitionReservation =
  | { status: 'pending' }
  | { status: 'saved'; acquired: SpokeAcquiredRelease }
  | { status: 'hidden' | 'forbidden' | 'conflict' };

export function sameAcquisitionRequest(left: SpokeAcquisitionRequest, right: SpokeAcquisitionRequest) {
  return left.releaseId === right.releaseId && left.orderId === right.orderId;
}

export type SpokeRetentionOperation = {
  id: string;
  teamId: string;
  receiptId: string;
  personId: string;
  requestDigest: string;
  createdAt: string;
};
