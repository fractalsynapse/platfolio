import { z } from 'zod';
import { EnvironmentPlanSchema } from './infra.ts';
import { MarketplaceRecoveryBackupSchema, MarketplaceRecoveryCheckpointSchema, MarketplaceRecoveryProbeSchema } from './marketplace-recovery.ts';
import { MarketplaceReleasePinSchema } from './marketplace-release-update.ts';

const id = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/);
export const AppRestoreCheckpointSchema = MarketplaceRecoveryCheckpointSchema.extend({ pin: MarketplaceReleasePinSchema });
export type AppRestoreCheckpoint = z.infer<typeof AppRestoreCheckpointSchema>;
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
export const nativeBackupSchedules = {
  DAILY: { cadenceMinutes: 1440, retentionDays: 6 },
  WEEKLY: { cadenceMinutes: 10080, retentionDays: 27 },
  MONTHLY: { cadenceMinutes: 43200, retentionDays: 89 },
} as const;
export const BackupScheduleChangeSchema = z.strictObject({
  volume: AppBackupPlacementSchema, kind: BackupScheduleKindSchema,
  removeId: id.optional(),
});
export type BackupScheduleChange = z.infer<typeof BackupScheduleChangeSchema>;
export const BackupScheduleResultSchema = z.strictObject({
  schedules: BackupScheduleSchema.array().max(10), createdId: id.optional(),
});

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
export const ScheduledAppBackupInventorySchema = AppBackupInventorySchema.extend({
  volumes: z.array(AppBackupPlacementSchema.extend({
    schedules: BackupScheduleSchema.array().max(10),
    backups: MarketplaceRecoveryBackupSchema.extend({ scheduleId: id }).array().max(50),
  })).max(100),
});
export type ScheduledAppBackupInventory = z.infer<typeof ScheduledAppBackupInventorySchema>;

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
