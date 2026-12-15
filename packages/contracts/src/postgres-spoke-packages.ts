import { activityTransaction, type WriteTeamActivity } from './postgres-team-activity.ts';
import type { Pool } from 'pg';
import { SpokePackageAdmission, spokePackageAudit, type SpokePackageCatalog } from './spoke-package-catalog.ts';

export function postgresSpokePackages(pool: Pool, grants: string, audit: WriteTeamActivity): SpokePackageCatalog {
  return {
    async list(teamId) {
      const { rows } = await pool.query<{ admission: unknown }>(`
        SELECT admission FROM ${grants} WHERE team_id = $1 AND withdrawn_at IS NULL ORDER BY release_id`, [teamId]);
      return rows.map(({ admission }) => SpokePackageAdmission.parse(admission));
    },
    async read(teamId, releaseId, includeWithdrawn = false) {
      const { rows } = await pool.query<{ admission: unknown }>(`
        SELECT admission FROM ${grants} WHERE team_id = $1 AND release_id = $2 AND ($3 OR withdrawn_at IS NULL)`,
        [teamId, releaseId, includeWithdrawn]);
      return rows[0] && SpokePackageAdmission.parse(rows[0].admission);
    },
    admit(teamId, releaseId, actor, admission) {
      return activityTransaction(pool, async (client) => {
        const { rowCount } = await client.query(`
          INSERT INTO ${grants} (team_id, release_id, admitted_by, admission)
          VALUES ($1, $2, $3, $4) ON CONFLICT (team_id, release_id) DO NOTHING`,
          [teamId, releaseId, actor, JSON.stringify(SpokePackageAdmission.parse(admission))]);
        if (rowCount !== 1) return false;
        await audit(client, spokePackageAudit('admitted', teamId, releaseId, actor));
        return true;
      });
    },
    withdraw(teamId, releaseId, actor) {
      return activityTransaction(pool, async (client) => {
        const { rowCount } = await client.query(`
          UPDATE ${grants} SET withdrawn_at = now(), withdrawn_by = $3
          WHERE team_id = $1 AND release_id = $2 AND withdrawn_at IS NULL`, [teamId, releaseId, actor]);
        if (rowCount !== 1) return false;
        await audit(client, spokePackageAudit('withdrawn', teamId, releaseId, actor));
        return true;
      });
    },
  };
}
