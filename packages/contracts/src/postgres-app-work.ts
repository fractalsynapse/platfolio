import type { Pool } from 'pg';
import type { AppWorkEntry, AppWorkWindow } from './app-deployment.ts';

export function postgresAppWork(pool: Pool, tables: { deployments: string; builds: string; membership: string; reviews: string }) {
  const scope = (app: string, environment: string, created: string) => `
       AND ($3::text IS NULL OR ${app} = $3)
       AND ($4::text IS NULL OR ${environment} = $4)
       AND ($5::text IS NULL OR (${created}, w.id) < ($5, $6::uuid))`;
  const source = (kind: AppWorkEntry['kind'], table: string) => `
    SELECT w.id, w.app_id::text AS "appId", w.environment, w.document->>'createdAt' AS "createdAt", '${kind}' AS kind
      FROM ${table} w
      JOIN ${tables.membership} m ON m.team_id = w.team_id AND m.person_id = $2
     WHERE w.team_id = $1
       ${scope('w.app_id::text', 'w.environment', "w.document->>'createdAt'")}
       AND ($7::text[] IS NULL OR w.state = ANY($7))`;
  const address = "w.document->'plan'->'scope'";
  const app = `${address}->>'appId'`;
  const environment = `${address}->>'environment'`;
  const created = `to_char(w.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  const reviews = `
    SELECT w.id, ${app} AS "appId", ${environment} AS environment, ${created} AS "createdAt", 'review' AS kind
      FROM ${tables.reviews} w
      JOIN ${tables.membership} m ON m.team_id = w.team_id AND m.person_id = $2 AND m.role = 'owner'
     WHERE $9::text IS NOT NULL AND w.actor_id = $2 AND w.team_id = $1
       AND document->>'kind' = 'deployment' AND ${address}->>'installationId' = $9
       AND ${address}->>'teamId' = $1 AND ${app} IS NOT NULL AND ${environment} IS NOT NULL
       AND w.completed_at IS NULL AND w.expires_at > $10::timestamptz
       AND NOT EXISTS (SELECT 1 FROM ${tables.deployments} d WHERE d.id = w.id)
       ${scope(app, environment, created)}`;

  return async ({ teamId, personId, appId, environment, states, before, limit, reviews: pending }: AppWorkWindow) => {
    const { rows } = await pool.query<AppWorkEntry>(`
      ${source('deployment', tables.deployments)} UNION ALL ${source('build', tables.builds)} UNION ALL ${reviews}
      ORDER BY "createdAt" DESC, id DESC LIMIT $8`,
    [teamId, personId, appId ?? null, environment ?? null, before?.createdAt ?? null, before?.id ?? null,
      states ?? null, limit, pending?.installationId ?? null, pending?.now ?? null]);
    return rows;
  };
}
