import { Pool } from 'pg';

export async function withRemovalBindingFixture<T>(database: string, schema: string, appId: string, teamId: string,
  exercise: (markStale: () => Promise<void>) => Promise<T>) {
  if (!/^app_drafts_[0-9a-f]{32}$/.test(schema)) throw new Error('Expected an isolated app drafts test schema');
  const pool = new Pool({ connectionString: database, max: 1 });
  try {
    await pool.query(`INSERT INTO "${schema}".instances (id, team_id, name, template, state)
      VALUES ($1, $2, 'removal-provider-fixture', 'starter-web', 'live')`, [appId, teamId]);
    return await exercise(async () => {
      await pool.query(`UPDATE "${schema}".capability_bindings SET state = 'stale' WHERE provider_instance_id = $1`, [appId]);
    });
  } finally { await pool.end(); }
}
