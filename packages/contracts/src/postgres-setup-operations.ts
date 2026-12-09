import type { Pool } from 'pg';
import { z } from 'zod';
import { setupExecutionScope, type SetupOperation, type SetupOperations, type SetupPreference } from './setup-operation.ts';

const selection = `id, actor_id AS "actorId", action, request_key AS "requestKey", input_digest AS "inputDigest", state,
  created_at AS "createdAt", expires_at AS "expiresAt", finished_at AS "finishedAt"`;
type Row = Omit<SetupOperation, 'createdAt' | 'expiresAt' | 'finishedAt'> & { createdAt: Date; expiresAt: Date; finishedAt: Date | null };
function project(row: Row) {
  const { finishedAt, ...fields } = row;
  return { ...fields, createdAt: fields.createdAt.toISOString(), expiresAt: fields.expiresAt.toISOString(),
    ...(finishedAt ? { finishedAt: finishedAt.toISOString() } : {}) };
}

export function postgresSetupOperations(pool: Pool, table: string, preferences: string): SetupOperations {
  return {
    async reserveSetupOperation(input) {
      const { id, actorId, action, requestKey, inputDigest, createdAt, expiresAt } = input;
      await pool.query(`UPDATE ${table} SET state = 'uncertain', finished_at = $2
        WHERE execution_scope = $1 AND state = 'applying' AND expires_at <= $2`, [setupExecutionScope(action), createdAt]);
      const created = await pool.query<Row>(`INSERT INTO ${table}
        (id, actor_id, action, request_key, input_digest, state, created_at, expires_at)
        VALUES ($1, $2, $3, $4, $5, 'applying', $6, $7) ON CONFLICT DO NOTHING RETURNING ${selection}`,
      [id, actorId, action, requestKey, inputDigest, createdAt, expiresAt]);
      if (created.rows[0]) return { created: true, operation: project(created.rows[0]) };
      const previous = await pool.query<Row>(`SELECT ${selection} FROM ${table}
        WHERE actor_id = $1 AND action = $2 AND request_key = $3 AND input_digest = $4`, [actorId, action, requestKey, inputDigest]);
      if (previous.rows[0]) return { created: false, operation: project(previous.rows[0]) };
    },
    async readSetupOperation(id, actorId) {
      if (!z.uuid().safeParse(id).success) return;
      const { rows } = await pool.query<Row>(`SELECT ${selection} FROM ${table} WHERE id = $1 AND actor_id = $2`, [id, actorId]);
      if (rows[0]) return project(rows[0]);
    },
    async latestSetupOperation(actorId, action, includeIncomplete = false) {
      const { rows } = await pool.query<Row>(`SELECT ${selection} FROM ${table}
        WHERE actor_id = $1 AND action = $2 AND ($3 OR state = 'succeeded') ORDER BY created_at DESC, id DESC LIMIT 1`,
      [actorId, action, includeIncomplete]);
      if (rows[0]) return project(rows[0]);
    },
    async finishSetupOperation(id, state, now) {
      if (!z.uuid().safeParse(id).success) return false;
      const result = await pool.query(`UPDATE ${table} SET state = $2, finished_at = $3
        WHERE id = $1 AND state = 'applying' AND expires_at > $3`, [id, state, now]);
      return result.rowCount === 1;
    },
    async saveSetupPreference(actorId, requestKey, preference) {
      const result = await pool.query(`INSERT INTO ${preferences} AS stored (actor_id, request_key, preference)
        VALUES ($1, $2, $3::jsonb) ON CONFLICT (actor_id, request_key) DO UPDATE SET request_key = EXCLUDED.request_key
        WHERE stored.preference = EXCLUDED.preference RETURNING ordinal`,
      [actorId, requestKey, JSON.stringify(preference)]);
      return result.rowCount === 1;
    },
    async readSetupPreference(actorId) {
      const { rows } = await pool.query<{ preference: SetupPreference }>(`SELECT preference FROM ${preferences}
        WHERE actor_id = $1 ORDER BY ordinal DESC LIMIT 1`, [actorId]);
      return rows[0]?.preference;
    },
  };
}
