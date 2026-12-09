import type { Pool, PoolClient } from 'pg';
import { AuditEntrySchema } from './persistence.ts';
import { teamActivityAction, type TeamActivityQuery, type TeamActivityWrite } from './team-activity.ts';

export type WriteTeamActivity = (client: PoolClient, activity: TeamActivityWrite | undefined) => Promise<void>;

export async function activityTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export function postgresTeamActivity(pool: Pool, tables: { audit: string; membership: string }) {
  return async ({ teamId, personId, types, limit, before }: TeamActivityQuery) => {
    const { rows } = await pool.query(`SELECT a.id, a.at, a.actor_kind AS "actorKind", a.actor_ref AS "actorRef", a.action, a.target, a.detail
      FROM ${tables.audit} a JOIN ${tables.membership} m ON m.team_id = a.target AND m.person_id = $2
      WHERE a.target = $1 AND a.action = ANY($3::text[])
        AND ($4::text IS NULL OR a.seq < (SELECT seq FROM ${tables.audit} WHERE id = $4 AND target = $1 AND action = ANY($3::text[])))
      ORDER BY a.seq DESC LIMIT $5`, [teamId, personId, types.map(teamActivityAction), before ?? null, limit]);
    return rows.map((row) => AuditEntrySchema.parse({ ...row, at: row.at.toISOString() }));
  };
}
