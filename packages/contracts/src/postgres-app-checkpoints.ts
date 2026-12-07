import type { Pool } from 'pg';
import { z } from 'zod';
import { AppCheckpointJobSchema, type AppCheckpointJournal } from './app-checkpoint-journal.ts';

export function postgresAppCheckpoints(pool: Pool, table: string, membership: string): AppCheckpointJournal {
  async function select(where: string, values: unknown[], suffix = '') {
    const { rows } = await pool.query<{ document: unknown }>(`SELECT document FROM ${table} WHERE ${where} ${suffix}`, values);
    return rows.map(({ document }) => AppCheckpointJobSchema.parse(document));
  }
  async function byRequest(teamId: string, actorId: string, key: string) {
    return (await select('team_id = $1 AND actor_id = $2 AND request_key = $3', [teamId, actorId, key]))[0];
  }
  return {
    byRequest,
    async reserve(next) {
      const job = AppCheckpointJobSchema.parse(next);
      const { rows } = await pool.query<{ document: unknown }>(
        `INSERT INTO ${table} (id, team_id, app_id, environment, actor_id, request_key, created_at, next_check_at, state, revision, document)
         SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11 WHERE EXISTS (
           SELECT 1 FROM ${membership} WHERE team_id = $2 AND person_id = $5 AND role = 'owner')
         ON CONFLICT (team_id, actor_id, request_key) DO NOTHING RETURNING document`,
        [job.id, job.teamId, job.appId, job.environment, job.actorId, job.requestKey, job.createdAt, job.nextCheckAt, job.state, job.revision, job]);
      if (rows[0]) return AppCheckpointJobSchema.parse(rows[0].document);
      const previous = await byRequest(job.teamId, job.actorId, job.requestKey);
      return previous?.requestDigest === job.requestDigest ? previous : undefined;
    },
    async read(id) {
      if (!z.uuid().safeParse(id).success) return;
      return (await select('id = $1', [id]))[0];
    },
    async list({ teamId, appId, environment }, limit, before) {
      return select('team_id = $1 AND app_id = $2 AND environment = $3' + (before ? ' AND (created_at, id) < ($5, $6)' : ''),
        [teamId, appId, environment, limit, ...(before ? [before.createdAt, before.id] : [])], 'ORDER BY created_at DESC, id DESC LIMIT $4');
    },
    async pending(teamId, now) {
      return select("team_id = $1 AND state IN ('queued', 'checking') AND next_check_at <= $2",
        [teamId, now], 'ORDER BY next_check_at, id LIMIT 20');
    },
    async write(next) {
      const job = AppCheckpointJobSchema.parse(next);
      const { rows } = await pool.query<{ document: unknown }>(
        `UPDATE ${table} SET state = $3, next_check_at = $4, revision = $2, document = $5
         WHERE id = $1 AND revision = $2::int - 1 RETURNING document`,
        [job.id, job.revision, job.state, job.nextCheckAt, job]);
      if (rows[0]) return AppCheckpointJobSchema.parse(rows[0].document);
    },
  };
}
