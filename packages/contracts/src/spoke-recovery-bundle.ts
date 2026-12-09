import { z } from 'zod';

const image = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const component = z.strictObject({
  nonce: z.string().regex(/^[a-f0-9]{24}$/),
  tag: z.string().regex(/^[a-f0-9]{32}$/),
  size: z.number().int().positive().safe(),
});
export const SpokeRecoveryIndexSchema = z.strictObject({
  format: z.literal('platfolio-spoke-recovery-v1'),
  id: z.uuid(),
  workspace: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  createdAt: z.iso.datetime(),
  project: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,99}$/),
  uncovered: z.string().min(1).max(300).array().max(100),
  images: z.strictObject({ database: image, identity: image, vault: image, registry: image, worker: image.optional() }),
  archives: z.strictObject({ database: component, identity: component, vault: component, registry: component, worker: component }),
});
export const SpokeRecoveryManifestSchema = z.strictObject({
  index: SpokeRecoveryIndexSchema,
  authentication: z.string().regex(/^[a-f0-9]{64}$/),
});

export const spokeRecoveryInventoryLimit = 4000;
const inventoryPoint = z.strictObject({ id: z.uuid(), capturedAt: z.iso.datetime(), uncoveredCount: z.number().int().min(0).max(100) });
const loopback = z.string().refine((origin) => {
  const url = URL.parse(origin);
  return Boolean(url && url.origin === origin && url.protocol === 'http:' && url.port && /^127(?:\.\d{1,3}){3}$/.test(url.hostname));
});
export const SpokeRecoveryInventorySchema = z.strictObject({
  format: z.literal('platfolio-spoke-recovery-inventory-v1'),
  workspace: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  observedAt: z.iso.datetime(),
  unverifiedCount: z.number().int().min(0),
  points: z.array(inventoryPoint).max(spokeRecoveryInventoryLimit),
  target: z.strictObject({
    id: z.uuid(), pointId: z.uuid(), project: SpokeRecoveryIndexSchema.shape.project,
    digest: image, origin: loopback, expiresAt: z.iso.datetime(),
  }).optional(),
});
export const SpokeRecoveryInventoryEnvelopeSchema = z.strictObject({
  inventory: SpokeRecoveryInventorySchema,
  signature: z.string().regex(/^[0-9a-f]{128}$/),
});
