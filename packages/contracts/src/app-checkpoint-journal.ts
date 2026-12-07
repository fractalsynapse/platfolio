import { z } from 'zod';
import { AppCheckpointIntentSchema, AppCheckpointResultSchema } from './app-recovery.ts';

const address = { teamId: z.string().min(1).max(128), appId: z.uuid(), environment: z.enum(['production', 'staging']) };
export const AppCheckpointJobSchema = z.strictObject({
  ...address, id: z.uuid(), actorId: z.string().min(1).max(128), requestKey: z.string().min(1).max(180),
  requestDigest: z.string().length(64), deploymentId: z.uuid(), scopes: z.string().min(1).max(200).array().max(100),
  retryKey: z.string().min(1).max(180).optional(),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(), revision: z.number().int().nonnegative(),
  state: z.enum(['queued', 'checking', 'succeeded', 'uncertain', 'failed']),
  reason: z.enum(['pin', 'provider', 'artifact', 'storage', 'data', 'unconfirmed']).optional(),
  nextCheckAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
  prepared: AppCheckpointIntentSchema.omit({ id: true, mode: true }).optional(),
  result: AppCheckpointResultSchema.optional(),
});
export type AppCheckpointJob = z.infer<typeof AppCheckpointJobSchema>;
export type AppCheckpointAddress = Pick<AppCheckpointJob, 'teamId' | 'appId' | 'environment'>;

export interface AppCheckpointJournal {
  reserve(job: AppCheckpointJob): Promise<AppCheckpointJob | undefined>;
  byRequest(teamId: string, actorId: string, key: string): Promise<AppCheckpointJob | undefined>;
  read(id: string): Promise<AppCheckpointJob | undefined>;
  list(address: AppCheckpointAddress, limit: number, before?: { createdAt: string; id: string }): Promise<AppCheckpointJob[]>;
  pending(teamId: string, now: string): Promise<AppCheckpointJob[]>;
  write(job: AppCheckpointJob): Promise<AppCheckpointJob | undefined>;
}

export function memoryAppCheckpoints(): AppCheckpointJournal {
  const rows = new Map<string, AppCheckpointJob>();
  const request = (teamId: string, actorId: string, key: string) => [...rows.values()].find((row) =>
    row.teamId === teamId && row.actorId === actorId && row.requestKey === key);
  return {
    async reserve(job) {
      const previous = request(job.teamId, job.actorId, job.requestKey);
      if (previous) return previous.requestDigest === job.requestDigest ? structuredClone(previous) : undefined;
      rows.set(job.id, AppCheckpointJobSchema.parse(job));
      return structuredClone(job);
    },
    async byRequest(teamId, actorId, key) { return structuredClone(request(teamId, actorId, key)); },
    async read(id) { return structuredClone(rows.get(id)); },
    async list(address, limit, before) { return structuredClone([...rows.values()]
      .filter(({ teamId, appId, environment, createdAt, id }) => teamId === address.teamId && appId === address.appId && environment === address.environment &&
        (!before || createdAt < before.createdAt || createdAt === before.createdAt && id < before.id))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)).slice(0, limit)); },
    async pending(teamId, now) { return structuredClone([...rows.values()]
      .filter((row) => row.teamId === teamId && ['queued', 'checking'].includes(row.state) && row.nextCheckAt <= now)
      .sort((a, b) => a.nextCheckAt.localeCompare(b.nextCheckAt)).slice(0, 20)); },
    async write(job) {
      const current = rows.get(job.id);
      if (!current || current.revision + 1 !== job.revision) return;
      rows.set(job.id, AppCheckpointJobSchema.parse(job));
      return structuredClone(job);
    },
  };
}
