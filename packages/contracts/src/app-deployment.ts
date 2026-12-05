import { z } from 'zod';

export const AppDeploymentRecordSchema = z.strictObject({
  id: z.uuid(),
  teamId: z.string().min(1).max(160),
  actorId: z.string().min(1).max(160),
  appId: z.uuid(),
  environment: z.string().min(1).max(63),
  state: z.enum(['queued', 'applying', 'failed', 'uncertain', 'succeeded', 'cancelled']),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  revision: z.number().int().min(0),
  attempts: z.number().int().min(0),
  observed: z.array(z.strictObject({ service: z.string().min(1), digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    deploymentId: z.string().min(1).max(160),
  })).max(100).optional(),
  reason: z.enum(['settings_changed', 'connection_changed', 'unconfirmed', 'runtime']).optional(),
});
export type AppDeploymentRecord = z.infer<typeof AppDeploymentRecordSchema>;

export type AppDeploymentIntent = Pick<AppDeploymentRecord, 'id' | 'teamId' | 'actorId' | 'appId' | 'environment' | 'createdAt'> & {
  approvalId: string;
  mappingRevision: string;
};
export type AppDeploymentAddress = Pick<AppDeploymentRecord, 'id' | 'teamId' | 'appId' | 'environment'> & { personId: string };

export function queuedAppDeployment({ id, teamId, actorId, appId, environment, createdAt }: AppDeploymentIntent): AppDeploymentRecord {
  return { id, teamId, actorId, appId, environment, state: 'queued', revision: 0, attempts: 0, createdAt, updatedAt: createdAt };
}

export interface AppDeployments {
  reserveAppDeployment(intent: AppDeploymentIntent): Promise<AppDeploymentRecord | undefined>;
  readAppDeployment(id: string): Promise<AppDeploymentRecord | undefined>;
  readAppDeploymentEvidence(address: AppDeploymentAddress): Promise<{ record: AppDeploymentRecord; review: object } | undefined>;
  pendingAppDeployments(teamId: string): Promise<AppDeploymentRecord[]>;
  writeAppDeployment(next: AppDeploymentRecord): Promise<AppDeploymentRecord | undefined>;
  withAppDeploymentExecution<T>(appId: string, execute: () => Promise<T>): Promise<T | undefined>;
}
