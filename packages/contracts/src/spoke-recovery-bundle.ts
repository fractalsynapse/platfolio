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
