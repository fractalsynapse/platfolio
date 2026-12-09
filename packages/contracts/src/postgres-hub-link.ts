import type { Pool } from 'pg';
import type { HubLinkContinuation, HubLinkRecords } from './hub-link.ts';

type Row = Omit<HubLinkContinuation, 'expiresAt' | 'attempt'> & { expiresAt: Date; attempt: HubLinkContinuation['attempt'] | null };
const fields = 'id, person_id AS "personId", request_key AS key, expires_at AS "expiresAt", attempt';
function continuation(row: Row | undefined): HubLinkContinuation | undefined {
  if (!row) return;
  const { expiresAt, attempt, ...scope } = row;
  return { ...scope, expiresAt: expiresAt.toISOString(), ...(attempt ? { attempt } : {}) };
}

export function postgresHubLinkRecords(pool: Pool, table: string): HubLinkRecords {
  return {
    async reserveHubLink({ id, personId, key, expiresAt }, now) {
      await pool.query(`DELETE FROM ${table} WHERE id IN (
        SELECT id FROM ${table} WHERE expires_at <= $1 ORDER BY expires_at LIMIT 100
      ) OR (person_id = $2 AND request_key = $3 AND expires_at <= $1)`, [now, personId, key]);
      const previous = await pool.query<Row>(`SELECT ${fields} FROM ${table} WHERE person_id = $1 AND request_key = $2 AND expires_at > $3`,
        [personId, key, now]);
      if (previous.rows[0]) return continuation(previous.rows[0]);
      const { rows } = await pool.query<Row>(`INSERT INTO ${table} (id, person_id, request_key, expires_at)
        SELECT $1, $2, $3, $4 WHERE (SELECT count(*) FROM ${table} WHERE person_id = $2 AND expires_at > $5) < 8
        ON CONFLICT (person_id, request_key) DO UPDATE SET request_key = EXCLUDED.request_key RETURNING ${fields}`,
      [id, personId, key, expiresAt, now]);
      return continuation(rows[0]);
    },
    async prepareHubLink(id, personId, attempt, now) {
      const { rows } = await pool.query<Row>(`UPDATE ${table} SET attempt = COALESCE(attempt, $3::jsonb)
        WHERE id = $1 AND person_id = $2 AND expires_at > $4 AND (attempt IS NULL OR attempt->>'key' = $3::jsonb->>'key')
        RETURNING ${fields}`, [id, personId, attempt, now]);
      return continuation(rows[0]);
    },
    async takeHubLink(state, personId, issuer, now) {
      const { rows } = await pool.query<Row>(`DELETE FROM ${table}
        WHERE person_id = $1 AND attempt->>'state' = $2 AND attempt->>'issuer' = $3 AND expires_at > $4 RETURNING ${fields}`,
      [personId, state, issuer, now]);
      return continuation(rows[0]);
    },
  };
}
