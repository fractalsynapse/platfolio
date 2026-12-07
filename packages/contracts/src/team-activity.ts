import { z } from 'zod';
import type { AppBuild } from './app-build.ts';
import { AppDeploymentRecordSchema, type AppDeploymentRecord } from './app-deployment.ts';
import type { AuditEntry } from './persistence.ts';
import type { StoredWorkspaceReview } from './workspace-review.ts';

export const teamActivityTypes = {
  build_requested: 'build', build_verified: 'build', build_blocked: 'build', build_unconfirmed: 'build',
  deployment_requested: 'deployment', deployment_verified: 'deployment', deployment_blocked: 'deployment',
  deployment_unconfirmed: 'deployment', deployment_cancelled: 'deployment',
  plan_approved: 'approval', connection_completed: 'connection',
} as const;
export type TeamActivityType = keyof typeof teamActivityTypes;
export type TeamActivityWrite = Omit<AuditEntry, 'id'>;
export type TeamActivityQuery = { teamId: string; personId: string; types: readonly TeamActivityType[]; limit: number; before?: string };
export const teamActivityAction = (type: TeamActivityType) => 'activity.' + type;

const environment = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
export const teamActivityDetail = z.strictObject({
  recordId: z.uuid(), appId: z.uuid().optional(), environment: environment.optional(),
  change: AppDeploymentRecordSchema.shape.action.optional(),
});

function entry(type: TeamActivityType, teamId: string, at: string, details: z.infer<typeof teamActivityDetail>, actorId?: string): TeamActivityWrite {
  const { recordId, appId, environment, change } = teamActivityDetail.parse(details);
  const detail = { recordId, ...(appId ? { appId } : {}), ...(environment ? { environment } : {}), ...(change ? { change } : {}) };
  return { action: teamActivityAction(type), target: teamId, at, detail,
    actorKind: actorId ? 'user' : 'controller', actorRef: actorId ?? 'platfolio' };
}

export function buildTeamActivity(build: AppBuild, prior?: AppBuild['state']): TeamActivityWrite | undefined {
  if (prior === build.state) return;
  const type = prior === undefined ? 'build_requested' : build.state === 'succeeded' && build.verifiedArtifacts ? 'build_verified'
    : build.state === 'failed' ? 'build_blocked' : build.state === 'uncertain' ? 'build_unconfirmed' : undefined;
  if (!type) return;
  return entry(type, build.teamId, build.updatedAt, { recordId: build.id, appId: build.appId, environment: build.environment },
    prior === undefined ? build.actorId : undefined);
}

export function deploymentTeamActivity(deployment: AppDeploymentRecord, prior?: AppDeploymentRecord['state']): TeamActivityWrite | undefined {
  if (prior === deployment.state) return;
  const type = prior === undefined ? 'deployment_requested' : deployment.state === 'succeeded' &&
    (deployment.observed?.length || deployment.action === 'remove' && deployment.removal) ? 'deployment_verified'
    : deployment.state === 'failed' ? 'deployment_blocked' : deployment.state === 'uncertain' ? 'deployment_unconfirmed'
      : deployment.state === 'cancelled' ? 'deployment_cancelled' : undefined;
  if (!type) return;
  return entry(type, deployment.teamId, deployment.updatedAt, { recordId: deployment.id, appId: deployment.appId,
    environment: deployment.environment, change: deployment.action }, prior === undefined || type === 'deployment_cancelled' ? deployment.actorId : undefined);
}

const reviewScope = z.object({ kind: z.string().optional(), plan: z.object({ scope: z.object({ appId: z.uuid().optional(),
  environment: environment.optional() }) }).optional() });

export function reviewTeamActivity(review: StoredWorkspaceReview, type: 'plan_approved' | 'connection_completed', at: string) {
  const document = reviewScope.safeParse(review.document);
  if (!document.success || (type === 'connection_completed' && document.data.kind !== 'connection')) return;
  return entry(type, review.teamId, at, { recordId: review.id, ...document.data.plan?.scope }, review.actorId);
}
