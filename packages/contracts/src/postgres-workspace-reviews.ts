import type { Pool } from 'pg';
import { z } from 'zod';
import { InstallationJournalSchema } from './installation-journal.ts';
import type { StoredWorkspaceReview, WorkspaceReviewRef, WorkspaceReviews } from './workspace-review.ts';

const projection = `id, team_id AS "teamId", actor_id AS "actorId", request_key AS "requestKey", intent_digest AS "intentDigest",
  plan_digest AS digest, expires_at AS "expiresAt", document, approval_id AS "approvalId", completed_at AS "completedAt", operation`;
type Row = Omit<StoredWorkspaceReview, 'expiresAt' | 'approvalId' | 'operation' | 'completedAt'> & {
  expiresAt: Date; approvalId: string | null; operation: unknown; completedAt: Date | null;
};
const display = (row: Row | undefined): StoredWorkspaceReview | undefined => {
  if (!row) return;
  const { expiresAt, approvalId, operation, completedAt, ...fields } = row;
  return { ...fields, expiresAt: expiresAt.toISOString(), ...(approvalId ? { approvalId } : {}),
    ...(completedAt ? { completedAt: completedAt.toISOString() } : {}),
    ...(operation ? { operation: InstallationJournalSchema.parse(operation) } : {}) };
};

export function postgresWorkspaceReviews(pool: Pool, tables: { reviews: string; membership: string }): WorkspaceReviews {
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
      const { rows } = await pool.query<Row>(`UPDATE ${tables.reviews} p SET approval_id = COALESCE(approval_id, $4::uuid)
        WHERE id = $1 AND actor_id = $2 AND plan_digest = $3 AND expires_at > $5::timestamptz
          AND ${authorized('p.team_id', '$2')}
        RETURNING ${projection}`, [id, actorId, digest, approvalId, now]);
      return display(rows[0]);
    },
    async completeWorkspaceReview(id, actorId, approvalId, now) {
      if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(approvalId).success) return;
      const { rows } = await pool.query<Row>(`UPDATE ${tables.reviews} p SET completed_at = COALESCE(completed_at, $4::timestamptz)
        WHERE id = $1 AND actor_id = $2 AND approval_id = $3 AND operation IS NULL
          AND ${authorized('p.team_id', '$2')}
        RETURNING ${projection}`, [id, actorId, approvalId, now]);
      return display(rows[0]);
    },
  };
}
