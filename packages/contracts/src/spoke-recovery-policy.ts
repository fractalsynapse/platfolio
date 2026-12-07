import { z } from 'zod';
import { SpokeRecoveryIndexSchema, spokeRecoveryInventoryLimit } from './spoke-recovery-bundle.ts';
import { TeamBackupPolicySchema } from './team-backup-policy.ts';

export const spokeRecoveryStorage = 'owner-recovery-storage';
export const spokeRecoveryPolicySchema = TeamBackupPolicySchema
  .extend({ storageConnectionId: z.literal(spokeRecoveryStorage), coverage: z.tuple([]) })
  .refine(({ enabled, cadenceMinutes, retentionDays }) => !enabled ||
    Math.ceil(retentionDays * 1440 / cadenceMinutes) < spokeRecoveryInventoryLimit);

export const SpokeRecoveryPolicyEntrySchema = z.strictObject({
  workspace: SpokeRecoveryIndexSchema.shape.workspace,
  id: z.uuid(),
  actorId: z.string().min(1).max(128),
  revision: z.number().int().positive().safe(),
  requestKeyDigest: z.string().regex(/^[a-f0-9]{64}$/),
  requestDigest: z.string().regex(/^[a-f0-9]{64}$/),
  savedAt: z.iso.datetime(),
  policy: spokeRecoveryPolicySchema,
});
export type SpokeRecoveryPolicyEntry = z.infer<typeof SpokeRecoveryPolicyEntrySchema>;
