import { z } from 'zod';
import type { AppBuild } from './app-build.ts';
import { EnvironmentPlanSchema, HostingPlacementSchema } from './infra.ts';
import { RailwayEnvironmentRemovalResultSchema } from './railway-environment-removal.ts';
import { serverHostname } from './app-provider-integrations.ts';
import { railwayIngress } from './railway-app-domains.ts';

export const AppDeploymentServiceSchema = z.strictObject({
  service: z.string().min(1), digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  deploymentId: z.string().min(1).max(160),
});
export const AppDeploymentDatabaseSchema = z.strictObject({
  ...EnvironmentPlanSchema.shape.databases.element.shape,
  instanceId: z.string().min(1).max(160),
  observedAt: z.iso.datetime(),
});
export const AppDeploymentRecordSchema = z.strictObject({
  id: z.uuid(),
  teamId: z.string().min(1).max(160),
  actorId: z.string().min(1).max(160),
  appId: z.uuid(),
  environment: z.string().min(1).max(63),
  action: z.enum(['deploy', 'redeploy', 'apply_configuration', 'stage_release', 'promote_release', 'rollback_images', 'restore', 'stop_keep_data', 'resume', 'remove']),
  state: z.enum(['queued', 'applying', 'failed', 'uncertain', 'succeeded', 'cancelled']),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  revision: z.number().int().min(0),
  attempts: z.number().int().min(0),
  projectId: z.string().min(1).max(160).optional(),
  placement: HostingPlacementSchema.optional(),
  providerIssuesCredentials: z.literal(true).optional(),
  providerService: z.string().max(63).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  providerHostname: z.string().max(253).refine(railwayIngress).optional(),
  serverHostname: serverHostname.optional(),
  previous: z.uuid().optional(),
  restoredVolume: z.string().min(1).max(128).optional(),
  configurationDeploymentId: z.string().min(1).max(160).optional(),
  /** Allows a binding operation to resume after recording the verified Railway restart. */
  bindingOperationId: z.uuid().optional(),
  removal: RailwayEnvironmentRemovalResultSchema.optional(),
  observed: AppDeploymentServiceSchema.array().max(100).optional(),
  /** Preserve worker grant lineage for services that kept the same provider deployment. */
  workerReportAssignments: z.record(z.string().min(1).max(128), z.uuid()).optional(),
  managedDatabases: AppDeploymentDatabaseSchema.array().max(100).optional(),
  firstAdministrator: z.enum(['pending', 'queued', 'sent', 'failed', 'unconfirmed']).optional(),
  reason: z.enum(['settings_changed', 'connection_changed', 'unconfirmed', 'runtime', 'secret_required', 'pin_changed', 'registry', 'volume_changed',
    'staging_changed', 'staging_unhealthy', 'production_configuration', 'production_unhealthy', 'rollback_unhealthy', 'recovery_required',
    'restore_approval', 'restore_writers', 'restore_data', 'restore_volume', 'removal_dependants', 'removal_pending']).optional(),
});
export type AppDeploymentRecord = z.infer<typeof AppDeploymentRecordSchema>;

export type AppDeploymentScope = Pick<AppDeploymentRecord, 'teamId' | 'appId' | 'environment'>;
export type AppDeploymentIntent = AppDeploymentScope & Pick<AppDeploymentRecord, 'id' | 'actorId' | 'action' | 'createdAt'> & {
  approvalId: string;
  mappingRevision: string;
  previous?: string;
  inviteFirstAdministrator?: true;
};
export type AppDeploymentAddress = Pick<AppDeploymentRecord, 'id' | 'teamId' | 'appId' | 'environment'> & { personId: string };

export type AppWorkEntry = Pick<AppDeploymentRecord, 'id' | 'appId' | 'environment' | 'createdAt'> & {
  kind: 'build' | 'deployment' | 'review';
};
export type AppWorkWindow = { teamId: string; personId: string; appId?: string; environment?: string;
  states?: readonly (AppBuild['state'] | AppDeploymentRecord['state'])[];
  reviews?: { installationId: string; now: string };
  before?: Pick<AppWorkEntry, 'createdAt' | 'id'>; limit: number };

export function queuedAppDeployment({ id, teamId, actorId, appId, environment, action, createdAt, previous }: AppDeploymentIntent): AppDeploymentRecord {
  return { id, teamId, actorId, appId, environment, action, state: 'queued', revision: 0, attempts: 0, createdAt, updatedAt: createdAt,
    ...(previous ? { previous } : {}) };
}

export const appDeploymentInProgress = (record: AppDeploymentRecord) => ['queued', 'applying', 'uncertain'].includes(record.state);
export const appRemovalFencesBindings = (record: AppDeploymentRecord) => record.action === 'remove' &&
  (appDeploymentInProgress(record) || record.state === 'succeeded' || record.attempts > 0);

export interface AppDeployments {
  reserveAppDeployment(intent: AppDeploymentIntent): Promise<AppDeploymentRecord | undefined>;
  readAppDeployment(id: string): Promise<AppDeploymentRecord | undefined>;
  latestAppDeployment(scope: AppDeploymentScope): Promise<AppDeploymentRecord | undefined>;
  readAppDeploymentEvidence(address: AppDeploymentAddress): Promise<{ record: AppDeploymentRecord; review: object } | undefined>;
  pendingAppDeployments(teamId: string): Promise<AppDeploymentRecord[]>;
  writeAppDeployment(next: AppDeploymentRecord): Promise<AppDeploymentRecord | undefined>;
  withAppDeploymentExecution<T>(appId: string, execute: () => Promise<T>): Promise<T | undefined>;
  hasAppRemovalFence(appId: string, environment?: string): Promise<boolean>;
  hasAppRemovalDependants(appId: string, environment: string): Promise<boolean>;
}
