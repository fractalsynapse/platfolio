import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';
import { MarketplaceReleasePinSchema } from './marketplace-release-update.ts';

const providerId = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/);
const stagingPin = MarketplaceReleasePinSchema.extend({ environment: z.literal('staging') });
const dateTime = z.iso.datetime({ offset: true });

export const MarketplaceRecoveryBackupSchema = z.object({
  id: providerId,
  createdAt: dateTime,
  expiresAt: dateTime.optional(),
}).strict();

export const MarketplaceRecoveryTargetSchema = z.object({
  projectId: providerId,
  environmentId: providerId,
  database: z.string().min(1).max(64),
  databaseServiceId: providerId,
  volumeId: providerId,
  volumeInstanceId: providerId,
  mountPath: z.string().regex(/^\//).max(512),
}).strict();

export const MarketplaceRecoveryInventorySchema = z.object({
  target: MarketplaceRecoveryTargetSchema,
  backups: z.array(MarketplaceRecoveryBackupSchema).max(50),
}).strict();

export const MarketplaceRecoveryInputSchema = z.object({
  backupId: providerId,
  expectedPin: stagingPin,
  writeCutoff: dateTime,
}).strict();

export const MarketplaceRecoveryCheckpointSchema = z.object({
  id: z.uuid(),
  pin: stagingPin,
  target: MarketplaceRecoveryTargetSchema,
  backup: MarketplaceRecoveryBackupSchema,
  writeCutoff: dateTime,
  recordedAt: dateTime,
  recordedBy: z.string().min(1).max(128),
}).strict();
export type MarketplaceRecoveryCheckpoint = z.infer<typeof MarketplaceRecoveryCheckpointSchema>;

export const MarketplaceRecoveryStatusSchema = MarketplaceRecoveryInventorySchema.extend({
  pin: stagingPin,
  checkpoints: z.array(MarketplaceRecoveryCheckpointSchema).max(20),
});

export function sameRecoverySelection(saved: MarketplaceRecoveryCheckpoint, input: MarketplaceRecoveryCheckpoint): boolean {
  return saved.backup.id === input.backup.id && saved.backup.createdAt === input.backup.createdAt &&
    isDeepStrictEqual(saved.target, input.target) && isDeepStrictEqual(saved.pin, input.pin) &&
    saved.writeCutoff === input.writeCutoff;
}

export const recoveryBlockers = {
  'recovery-placement-changed': 'Staging no longer matches the verified release. Check the running deployment before selecting a backup.',
  'recovery-storage-unsupported': 'This checkpoint needs one attached Postgres volume and no other declared storage. Check the staging database and volume.',
  'recovery-image-unavailable': 'The spoke registry could not verify the exact retained image. Check its manifests and layers before recording a checkpoint.',
} as const;

export class MarketplaceRecoveryBlocked extends Error {
  readonly code: keyof typeof recoveryBlockers;
  constructor(code: keyof typeof recoveryBlockers) {
    super(recoveryBlockers[code]);
    this.code = code;
  }
}
