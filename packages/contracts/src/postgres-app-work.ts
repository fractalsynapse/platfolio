import type { Pool } from 'pg';
import type { AppWorkEntry, AppWorkWindow } from './app-deployment.ts';

export function postgresAppWork(pool: Pool, tables: { deployments: string; builds: string; membership: string }) {
  const source = (kind: AppWorkEntry['kind'], table: string) => `
    SELECT w.id, w.app_id AS "appId", w.environment, w.document->>'createdAt' AS "createdAt", '${kind}' AS kind
      FROM ${table} w
      JOIN ${tables.membership} m ON m.team_id = w.team_id AND m.person_id = $2
     WHERE w.team_id = $1
       AND ($3::uuid IS NULL OR w.app_id = $3)
       AND ($4::text IS NULL OR w.environment = $4)
       AND ($5::text IS NULL OR (w.document->>'createdAt', w.id) < ($5, $6::uuid))
       AND ($7::text[] IS NULL OR w.state = ANY($7))`;

  return async ({ teamId, personId, appId, environment, states, before, limit }: AppWorkWindow) => {
    const { rows } = await pool.query<AppWorkEntry>(`
      ${source('deployment', tables.deployments)} UNION ALL ${source('build', tables.builds)}
      ORDER BY "createdAt" DESC, id DESC LIMIT $8`,
    [teamId, personId, appId ?? null, environment ?? null, before?.createdAt ?? null, before?.id ?? null, states ?? null, limit]);
    return rows;
  };
}
