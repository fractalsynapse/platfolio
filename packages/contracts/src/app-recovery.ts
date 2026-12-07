import { z } from 'zod';
import { EnvironmentPlanSchema } from './infra.ts';
import { MarketplaceRecoveryBackupSchema, MarketplaceRecoveryProbeSchema } from './marketplace-recovery.ts';

const id = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/);
export const AppBackupPlacementSchema = z.strictObject({
  scope: z.string().min(1).max(200), serviceId: id, volumeId: id, volumeInstanceId: id,
  mountPath: z.string().startsWith('/').max(512),
});
export type AppBackupPlacement = z.infer<typeof AppBackupPlacementSchema>;

export const BackupScheduleKindSchema = z.enum(['DAILY', 'WEEKLY', 'MONTHLY']);
export const BackupScheduleSchema = z.strictObject({
  kind: BackupScheduleKindSchema, id, retentionSeconds: z.number().int().positive().optional(),
});
export type BackupScheduleKind = z.infer<typeof BackupScheduleKindSchema>;
export type BackupSchedule = z.infer<typeof BackupScheduleSchema>;

const placements = z.array(AppBackupPlacementSchema).max(100);
export const AppBackupInventorySchema = z.strictObject({
  projectId: id, environmentId: id,
  volumes: z.array(AppBackupPlacementSchema.extend({ schedules: BackupScheduleSchema.array().max(10) })).max(100),
  uncovered: z.string().min(1).max(200).array().max(100),
});
export type AppBackupInventory = z.infer<typeof AppBackupInventorySchema>;
export const PreparedAppCheckpointSchema = AppBackupInventorySchema.extend({ data: MarketplaceRecoveryProbeSchema.optional() });
export type PreparedAppCheckpoint = z.infer<typeof PreparedAppCheckpointSchema>;
export const AppCheckpointIntentSchema = z.strictObject({
  id: z.uuid(), environmentId: id, volumes: placements.min(1), mode: z.enum(['submit', 'verify']),
  data: MarketplaceRecoveryProbeSchema.optional(),
});
export type AppCheckpointIntent = z.infer<typeof AppCheckpointIntentSchema>;
export const AppCheckpointResultSchema = z.strictObject({
  projectId: id, environmentId: id,
  volumes: z.array(AppBackupPlacementSchema.extend({ backup: MarketplaceRecoveryBackupSchema.optional() })).max(100),
  data: MarketplaceRecoveryProbeSchema.optional(),
});
export type AppCheckpointResult = z.infer<typeof AppCheckpointResultSchema>;

type Environment = z.infer<typeof EnvironmentPlanSchema>;

// Use recipe names for ownership and never accept provider storage IDs through the product contract.
export function appBackupScopes(environment: Environment) {
  return [
    ...environment.databases.map(({ name }) => ({ scope: name, service: name })),
    ...(environment.volumes ?? []).map(({ name, service, mountPath, existingVolumeId }) => ({
      scope: service + '.' + name, service, mountPath, ...(existingVolumeId ? { existingVolumeId } : {}),
    })),
  ];
}
