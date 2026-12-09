import type { Pool } from 'pg';
import { z } from 'zod';
import { TeamBackupPolicyChangeSchema, type TeamBackupPolicyJournal } from './team-backup-policy.ts';

export function postgresTeamBackupPolicy(pool: Pool, table: string, members: string): TeamBackupPolicyJournal {
  async function select(where: string, values: unknown[]) {
    const { rows } = await pool.query<{ document: unknown }>(
      `SELECT document FROM ${table} WHERE ${where} ORDER BY revision DESC LIMIT 1`, values);
    return rows[0] && TeamBackupPolicyChangeSchema.parse(rows[0].document);
  }
  return {
    current: (teamId) => select('team_id = $1', [teamId]),
    byRequest: (teamId, actorId, key) => select('team_id = $1 AND actor_id = $2 AND request_key = $3', [teamId, actorId, key]),
    async read(id) {
      if (z.uuid().safeParse(id).success) return select('id = $1', [id]);
    },
    async reserve(change) {
      const next = TeamBackupPolicyChangeSchema.parse(change);
      const { rows } = await pool.query<{ document: unknown }>(
        `INSERT INTO ${table} (team_id, revision, id, actor_id, request_key, document)
         SELECT $1,$2,$3,$4,$5,$6
         WHERE EXISTS (SELECT 1 FROM ${members} WHERE team_id = $1 AND person_id = $4 AND role = 'owner')
           AND $2::int - 1 = COALESCE((SELECT MAX(revision) FROM ${table} WHERE team_id = $1), 0)
         ON CONFLICT DO NOTHING RETURNING document`,
        [next.teamId, next.revision, next.id, next.actorId, next.requestKey, next]);
      return rows[0] && TeamBackupPolicyChangeSchema.parse(rows[0].document);
    },
    async publish(change) {
      const next = TeamBackupPolicyChangeSchema.parse(change);
      const { rows } = await pool.query<{ document: unknown }>(
        `UPDATE ${table} SET document = $3 WHERE team_id = $1 AND id = $2
           AND revision = (SELECT MAX(revision) FROM ${table} WHERE team_id = $1)
         RETURNING document`, [next.teamId, next.id, next]);
      return rows[0] && TeamBackupPolicyChangeSchema.parse(rows[0].document);
    },
  };
}
