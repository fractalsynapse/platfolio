import { z } from 'zod';
import { GithubBuildRequestSchema } from './github-build.ts';

export const AppBuildSchema = z.strictObject({
  id: z.uuid(), teamId: z.string().min(1).max(160), actorId: z.string().min(1).max(160), appId: z.uuid(),
  environment: z.string().min(1).max(63), requestKey: z.string().regex(/^[0-9a-f]{64}$/),
  source: GithubBuildRequestSchema.omit({ buildId: true, attempt: true }), composeDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  pinDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  state: z.enum(['queued', 'dispatching', 'running', 'failed', 'uncertain', 'awaiting_artifacts']),
  reason: z.enum(['connection', 'source', 'workflow', 'run_failed', 'unconfirmed']).optional(),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(), nextCheck: z.iso.datetime(),
  revision: z.number().int().nonnegative(), attempt: z.number().int().positive().max(1000),
  runId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  retryKeys: z.array(z.string().regex(/^[0-9a-f]{64}$/)).max(1000).optional(),
});
export type AppBuild = z.infer<typeof AppBuildSchema>;
export type AppBuildIntent = Pick<AppBuild, 'id' | 'teamId' | 'actorId' | 'appId' | 'environment' | 'requestKey' |
  'source' | 'composeDigest' | 'pinDigest' | 'createdAt'>;
export const activeBuild = (state: AppBuild['state']) => ['queued', 'dispatching', 'running', 'uncertain'].includes(state);
export const queuedBuild = (intent: AppBuildIntent): AppBuild => ({
  ...intent, state: 'queued', revision: 0, attempt: 1, nextCheck: intent.createdAt, updatedAt: intent.createdAt,
});
export const sameBuild = (record: AppBuild, intent: AppBuildIntent) => record.appId === intent.appId &&
  record.environment === intent.environment && record.source.repository === intent.source.repository && record.source.commit === intent.source.commit &&
  record.source.workflow === intent.source.workflow && record.composeDigest === intent.composeDigest;

export interface AppBuilds {
  reserveAppBuild(intent: AppBuildIntent): Promise<AppBuild | undefined>;
  readAppBuild(id: string): Promise<AppBuild | undefined>;
  pendingAppBuilds(teamId: string, at: string): Promise<AppBuild[]>;
  writeAppBuild(next: AppBuild): Promise<AppBuild | undefined>;
}
