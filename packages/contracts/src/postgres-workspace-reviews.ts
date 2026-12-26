import type { Pool } from 'pg';
import { z } from 'zod';
import { InstallationJournalSchema } from './installation-journal.ts';
import { AppDomainExecutionSchema } from './app-domain.ts';
import { AppHealthExecutionSchema } from './app-health.ts';
import { AppAccessExecutionSchema } from './app-access-authority.ts';
import type { StoredWorkspaceReview, WorkspaceReviewRef, WorkspaceReviews } from './workspace-review.ts';
import { reviewTeamActivity } from './team-activity.ts';
import { activityTransaction, type WriteTeamActivity } from './postgres-team-activity.ts';

const projection = `id, team_id AS "teamId", actor_id AS "actorId", request_key AS "requestKey", intent_digest AS "intentDigest",
  plan_digest AS digest, expires_at AS "expiresAt", document, approval_id AS "approvalId", approved_at AS "approvedAt", managed_update_submission AS "managedUpdateSubmission", completed_at AS "completedAt", operation,
  app_domain_execution AS "appDomainExecution", app_health_execution AS "appHealthExecution", app_access_execution AS "appAccessExecution"`;
type Row = Omit<StoredWorkspaceReview, 'expiresAt' | 'approvalId' | 'operation' | 'completedAt' | 'approvedAt'> & {
  expiresAt: Date; approvalId: string | null; operation: unknown; approvedAt: Date | null; completedAt: Date | null;
};
const display = (row: Row | undefined): StoredWorkspaceReview | undefined => {
  if (!row) return;
  const { expiresAt, approvalId, operation, completedAt, approvedAt, managedUpdateSubmission, appDomainExecution, appHealthExecution, appAccessExecution, ...fields } = row;
  return { ...fields, expiresAt: expiresAt.toISOString(), ...(approvalId ? { approvalId } : {}),
    ...(approvedAt ? { approvedAt: approvedAt.toISOString() } : {}),
    ...(managedUpdateSubmission ? { managedUpdateSubmission } : {}),
    ...(completedAt ? { completedAt: completedAt.toISOString() } : {}),
    ...(appDomainExecution ? { appDomainExecution: AppDomainExecutionSchema.parse(appDomainExecution) } : {}),
    ...(appHealthExecution ? { appHealthExecution: AppHealthExecutionSchema.parse(appHealthExecution) } : {}),
    ...(appAccessExecution ? { appAccessExecution: AppAccessExecutionSchema.parse(appAccessExecution) } : {}),
    ...(operation ? { operation: InstallationJournalSchema.parse(operation) } : {}) };
};

export function postgresWorkspaceReviews(pool: Pool, tables: { reviews: string; membership: string }, recordActivity: WriteTeamActivity): WorkspaceReviews {
  const authorized = (team: string, actor: string) => `EXISTS (SELECT 1 FROM ${tables.membership} m
    WHERE m.team_id = ${team} AND m.person_id = ${actor} AND m.role = 'owner')`;

  return {
    async reserveWorkspaceReview(input: WorkspaceReviewRef) {
      const { id, teamId, actorId, requestKey, intentDigest, digest, expiresAt, document } = input;
      const { rows } = await pool.query<Row>(`INSERT INTO ${tables.reviews} AS prior
        (id, team_id, actor_id, request_key, intent_digest, plan_digest, expires_at, document)
        SELECT $1::uuid, $2::text, $3::text, $4, $5, $6, $7::timestamptz, $8::jsonb
        WHERE ${authorized('$2', '$3')}
        ON CONFLICT (team_id, actor_id, request_key) DO UPDATE SET request_key = prior.request_key
          WHERE prior.intent_digest = EXCLUDED.intent_digest
        RETURNING ${projection}`, [id, teamId, actorId, requestKey, intentDigest, digest, expiresAt, document]);
      return display(rows[0]);
    },
    async findWorkspaceReviewByRequest(teamId, actorId, requestKey) {
      const { rows } = await pool.query<Row>(`SELECT ${projection} FROM ${tables.reviews} p
        WHERE team_id = $1 AND actor_id = $2 AND request_key = $3 AND ${authorized('p.team_id', '$2')}`,
      [teamId, actorId, requestKey]);
      return display(rows[0]);
    },
    async workspaceReviewCompleted(teamId, id) {
      if (!z.uuid().safeParse(id).success) return false;
      const result = await pool.query(`SELECT 1 FROM ${tables.reviews} WHERE team_id = $1 AND id = $2 AND completed_at IS NOT NULL`,
        [teamId, id]);
      return result.rowCount === 1;
    },
    async readWorkspaceReview(id, actorId) {
      if (!z.uuid().safeParse(id).success) return;
      const { rows } = await pool.query<Row>(`SELECT ${projection} FROM ${tables.reviews} p
        WHERE id = $1 AND actor_id = $2 AND ${authorized('p.team_id', '$2')}`, [id, actorId]);
      return display(rows[0]);
    },
    async approveWorkspaceReview(id, actorId, digest, approvalId, now) {
      if (!z.uuid().safeParse(id).success) return;
      return activityTransaction(pool, async (client) => {
        const where = `id = $1 AND actor_id = $2 AND plan_digest = $3 AND expires_at > $4::timestamptz AND ${authorized('p.team_id', '$2')}`;
        const values = [id, actorId, digest, now];
        const changed = await client.query<Row>(`UPDATE ${tables.reviews} p SET approval_id = $5::uuid, approved_at = $4::timestamptz
          WHERE ${where} AND approval_id IS NULL RETURNING ${projection}`, [...values, approvalId]);
        const row = display(changed.rows[0]);
        if (row) {
          await recordActivity(client, reviewTeamActivity(row, 'plan_approved', now));
          return row;
        }
        return display((await client.query<Row>(`SELECT ${projection} FROM ${tables.reviews} p WHERE ${where}`, values)).rows[0]);
      });
    },
    async submitManagedWorkspaceUpdate(id, actorId, approvalId, submission) {
      if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(approvalId).success) return;
      const { rows } = await pool.query<Row>(`UPDATE ${tables.reviews} p
        SET managed_update_submission = COALESCE(managed_update_submission, $4::jsonb)
        WHERE id = $1 AND actor_id = $2 AND approval_id = $3 AND ${authorized('p.team_id', '$2')} AND (
          (managed_update_submission IS NULL AND expires_at > ($4::jsonb->>'submittedAt')::timestamptz) OR
          managed_update_submission->>'intentDigest' = $4::jsonb->>'intentDigest') RETURNING ${projection}`,
        [id, actorId, approvalId, submission]);
      return display(rows[0]);
    },
    async finishManagedWorkspaceUpdate(id, actorId, approvalId, now) {
      if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(approvalId).success) return;
      const { rows } = await pool.query<Row>(`UPDATE ${tables.reviews} p SET completed_at = COALESCE(completed_at, $4::timestamptz)
        WHERE id = $1 AND actor_id = $2 AND approval_id = $3 AND managed_update_submission IS NOT NULL
          AND (operation IS NULL OR operation->>'state' = 'ready') AND ${authorized('p.team_id', '$2')} RETURNING ${projection}`,
        [id, actorId, approvalId, now]);
      return display(rows[0]);
    },
    async rejectLocalWorkspaceUpdate(id, actorId, now) {
      if (!z.uuid().safeParse(id).success) return;
      await pool.query(`UPDATE ${tables.reviews} p
        SET managed_update_submission = managed_update_submission || jsonb_build_object('rejectedAt', $3::text)
        WHERE id = $1 AND actor_id = $2 AND document->>'kind' = 'managed-update-local' AND ${authorized('p.team_id', '$2')}
          AND managed_update_submission IS NOT NULL AND managed_update_submission->>'rejectedAt' IS NULL AND completed_at IS NULL`,
        [id, actorId, now]);
    },
    async latestLocalWorkspaceUpdate(teamId, actorId) {
      const { rows } = await pool.query<Row>(`SELECT ${projection} FROM ${tables.reviews} p
        WHERE team_id = $1 AND actor_id = $2 AND ${authorized('p.team_id', '$2')} AND document->>'kind' = 'managed-update-local'
          AND managed_update_submission IS NOT NULL AND managed_update_submission->>'rejectedAt' IS NULL AND completed_at IS NULL
        ORDER BY managed_update_submission->>'submittedAt' DESC LIMIT 1`, [teamId, actorId]);
      return display(rows[0]);
    },
    async completeWorkspaceReview(id, actorId, approvalId, now) {
      if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(approvalId).success) return;
      return activityTransaction(pool, async (client) => {
        const where = `id = $1 AND actor_id = $2 AND approval_id = $3 AND operation IS NULL AND ${authorized('p.team_id', '$2')}`;
        const values = [id, actorId, approvalId];
        const changed = await client.query<Row>(`UPDATE ${tables.reviews} p SET completed_at = $4::timestamptz
          WHERE ${where} AND completed_at IS NULL RETURNING ${projection}`, [...values, now]);
        const row = display(changed.rows[0]);
        if (row) {
          await recordActivity(client, reviewTeamActivity(row, 'connection_completed', now));
          return row;
        }
        return display((await client.query<Row>(`SELECT ${projection} FROM ${tables.reviews} p WHERE ${where}`, values)).rows[0]);
      });
    },
    async recordAppDomainExecution(id, actorId, approvalId, execution) {
      if (!z.uuid().safeParse(id).success || approvalId && !z.uuid().safeParse(approvalId).success) return;
      const { rows } = await pool.query<Row>(`UPDATE ${tables.reviews} p
        SET app_domain_execution = COALESCE(app_domain_execution, $4::jsonb)
        WHERE id = $1 AND actor_id = $2 AND approval_id IS NOT DISTINCT FROM $3::uuid
          AND document->>'kind' = 'app-domain' AND ($3::uuid IS NOT NULL OR document#>>'{command,action}' = 'list')
          AND ${authorized('p.team_id', '$2')} RETURNING ${projection}`,
      [id, actorId, approvalId ?? null, AppDomainExecutionSchema.parse(execution)]);
      return display(rows[0]);
    },
    async recordAppHealthExecution(id, actorId, execution) {
      if (!z.uuid().safeParse(id).success) return;
      const { rows } = await pool.query<Row>(`UPDATE ${tables.reviews} p SET app_health_execution = COALESCE(app_health_execution, $3::jsonb)
        WHERE id = $1 AND actor_id = $2 AND document->>'kind' = 'app-health' AND ${authorized('p.team_id', '$2')} RETURNING ${projection}`,
      [id, actorId, AppHealthExecutionSchema.parse(execution)]);
      return display(rows[0]);
    },
    async recordAppAccessExecution(id, actorId, approvalId, execution) {
      if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(approvalId).success) return;
      const parsed = AppAccessExecutionSchema.parse(execution);
      const { rows } = await pool.query<Row>(`UPDATE ${tables.reviews} p SET app_access_execution = $4::jsonb,
          completed_at = CASE WHEN $4::jsonb->>'state' = 'verified' THEN ($4::jsonb->>'observedAt')::timestamptz ELSE completed_at END
        WHERE id = $1 AND actor_id = $2 AND approval_id = $3 AND document->>'kind' IN ('app-access-revocation', 'app-access-enrollment', 'app-access-recovery')
          AND ${authorized('p.team_id', '$2')} AND (
            ($4::jsonb->>'state' = 'started' AND app_access_execution IS NULL AND expires_at > ($4::jsonb->>'startedAt')::timestamptz)
            OR ($4::jsonb->>'state' <> 'started' AND app_access_execution->>'state' = 'started'
                AND app_access_execution->>'startedAt' = $4::jsonb->>'startedAt')) RETURNING ${projection}`,
      [id, actorId, approvalId, parsed]);
      return display(rows[0]);
    },
    async latestAppHealthExecution({ teamId, appId, environment }, deploymentId) {
      const { rows } = await pool.query<{ app_health_execution: unknown }>(`SELECT app_health_execution FROM ${tables.reviews}
        WHERE team_id = $1 AND document->>'appId' = $2 AND document->>'environment' = $3 AND document->>'deploymentId' = $4
          AND document->>'kind' = 'app-health' AND document->>'probe' IS DISTINCT FROM 'worker_processing'
          AND app_health_execution IS NOT NULL
        ORDER BY app_health_execution->>'observedAt' DESC LIMIT 1`, [teamId, appId, environment, deploymentId]);
      if (rows[0]) return AppHealthExecutionSchema.parse(rows[0].app_health_execution);
    },
  };
}
