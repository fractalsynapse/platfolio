import { z } from 'zod';
import { AppBackupPlacementSchema, BackupScheduleKindSchema } from './app-recovery.ts';

export const TeamBackupPolicySchema = z.strictObject({
  enabled: z.boolean(), cadenceMinutes: z.number().int().min(1).max(10080),
  retentionDays: z.number().int().min(1).max(3650), coverage: z.uuid().array().max(100),
  storageConnectionId: z.string().min(1).max(128).optional(),
});
export const ManagedBackupScheduleSchema = z.strictObject({
  appId: z.uuid(), environment: z.enum(['production', 'staging']), volume: AppBackupPlacementSchema,
  kind: BackupScheduleKindSchema, id: z.string().min(1).max(128),
});
const gapSchema = z.strictObject({
  code: z.enum(['precondition_failed', 'provider_unavailable', 'artifact_verification_failed']),
  message: z.string().min(1).max(1000), resource: z.uuid().optional(),
});
export const TeamBackupPolicyReportSchema = z.strictObject({
  coverage: z.string().min(1).max(200).array().max(100), gaps: gapSchema.array().max(100),
  lastVerifiedAt: z.iso.datetime().optional(), potentialDataLossSince: z.iso.datetime().optional(),
});
export const TeamBackupPolicyChangeSchema = z.strictObject({
  id: z.uuid(), actorId: z.string().min(1).max(128), teamId: z.string().min(1).max(128),
  requestKey: z.string().min(1).max(180), requestDigest: z.string().length(64),
  revision: z.number().int().positive(), createdAt: z.iso.datetime(), nextCheckAt: z.iso.datetime(),
  policy: TeamBackupPolicySchema, managed: ManagedBackupScheduleSchema.array(), report: TeamBackupPolicyReportSchema.optional(),
});
export type TeamBackupPolicyChange = z.infer<typeof TeamBackupPolicyChangeSchema>;
export type TeamBackupPolicy = z.infer<typeof TeamBackupPolicySchema>;
export type ManagedBackupSchedule = z.infer<typeof ManagedBackupScheduleSchema>;
export type TeamBackupPolicyReport = z.infer<typeof TeamBackupPolicyReportSchema>;
export const initialTeamBackupPolicy: TeamBackupPolicy = { enabled: false, cadenceMinutes: 1440, retentionDays: 6, coverage: [] };

export interface TeamBackupPolicyJournal {
  current(teamId: string): Promise<TeamBackupPolicyChange | undefined>;
  byRequest(teamId: string, actorId: string, key: string): Promise<TeamBackupPolicyChange | undefined>;
  read(id: string): Promise<TeamBackupPolicyChange | undefined>;
  reserve(change: TeamBackupPolicyChange): Promise<TeamBackupPolicyChange | undefined>;
  publish(change: TeamBackupPolicyChange): Promise<TeamBackupPolicyChange | undefined>;
}

export function memoryTeamBackupPolicy(): TeamBackupPolicyJournal {
  const rows = new Map<string, TeamBackupPolicyChange>();
  const current = (teamId: string) => [...rows.values()].reverse().find((row) => row.teamId === teamId);
  return {
    async current(teamId) { return structuredClone(current(teamId)); },
    async byRequest(teamId, actorId, key) { return structuredClone([...rows.values()].find((row) =>
      row.actorId === actorId && row.teamId === teamId && row.requestKey === key)); },
    async read(id) { return structuredClone(rows.get(id)); },
    async reserve(change) {
      if ((current(change.teamId)?.revision ?? 0) !== change.revision - 1) return;
      const saved = TeamBackupPolicyChangeSchema.parse(change);
      rows.set(saved.id, saved);
      return structuredClone(saved);
    },
    async publish(change) {
      if (current(change.teamId)?.id !== change.id) return;
      const saved = TeamBackupPolicyChangeSchema.parse(change);
      rows.set(saved.id, saved);
      return structuredClone(saved);
    },
  };
}
