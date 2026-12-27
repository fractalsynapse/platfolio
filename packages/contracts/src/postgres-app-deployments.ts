import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { AppDeploymentRecordSchema, queuedAppDeployment, type AppDeployments } from './app-deployment.ts';
import { deploymentTeamActivity } from './team-activity.ts';
import { activityTransaction, type WriteTeamActivity } from './postgres-team-activity.ts';
import { deploymentInboxSignal, type InboxSignal } from './notification-inbox.ts';
import type { AppDraft } from './app-draft.ts';

export function postgresAppDeployments(pool: Pool, tables: {
  deployments: string; reviews: string; environments: string; apps: string; membership: string;
}, recordActivity: WriteTeamActivity, publish: (client: PoolClient, signal: InboxSignal) => Promise<void>):
  Omit<AppDeployments, 'withAppDeploymentExecution' | 'hasAppRemovalDependants' | 'hasAppRemovalFence'> & {
    hasAppRemovalFence(appId: string, environment?: string, transaction?: PoolClient): Promise<boolean>;
  } {
  const select = async (where: string, values: unknown[], suffix = '') => {
    const { rows } = await pool.query<{ document: unknown }>(
      `SELECT document FROM ${tables.deployments} WHERE ${where} ${suffix}`, values);
    return rows.map(({ document }) => AppDeploymentRecordSchema.parse(document));
  };
  return {
    async reserveAppDeployment(intent) {
      const { id, teamId, appId, environment, actorId, approvalId, mappingRevision, createdAt, action, previous } = intent;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const approval = await client.query(
          `SELECT 1 FROM ${tables.reviews} r
             JOIN ${tables.apps} a ON a.id = $3 AND a.team_id = r.team_id
             JOIN ${tables.environments} e ON e.app_id = a.id AND e.name = $4
             JOIN ${tables.membership} m ON m.team_id = r.team_id AND m.person_id = r.actor_id
             WHERE r.id = $1 AND r.team_id = $2 AND r.actor_id = $5 AND r.approval_id = $6
               AND r.expires_at > clock_timestamp() AND m.role = 'owner' AND e.revision = $7
               AND r.document ->> 'kind' = 'deployment' AND r.document ->> 'mappingRevision' = e.revision
               AND r.document #>> '{plan,scope,appId}' = a.id::text AND r.document #>> '{plan,scope,environment}' = e.name
               AND r.document #>> '{plan,action}' = $8 AND r.document ->> 'previousDeploymentId' IS NOT DISTINCT FROM $9
               AND ($8 <> 'remove' OR $9::text IS NOT NULL OR r.document -> 'unusedEnvironmentRemoval' = 'true'::jsonb)
             FOR UPDATE OF a, e, m`, [id, teamId, appId, environment, actorId, approvalId, mappingRevision, action, previous ?? null]);
        let recorded;
        if (approval.rowCount) {
          const record = queuedAppDeployment(intent);
          if (intent.inviteFirstAdministrator) record.firstAdministrator = 'pending';
          const { rows } = await client.query<{ document: unknown }>(
            `INSERT INTO ${tables.deployments} (id, team_id, app_id, environment, created_at, state, document, action)
               SELECT $1, $2, $3, $4, $5, 'queued', $6, $7
               WHERE ($7 <> 'deploy' OR NOT EXISTS (
                 SELECT 1 FROM ${tables.deployments} WHERE app_id = $3 AND environment = $4 AND action = 'remove'
                   AND (state NOT IN ('failed', 'cancelled') OR (document ->> 'attempts')::int > 0)
               )) AND ( ($7 = 'deploy' AND $8::uuid IS NULL)
                 OR ($7 = 'remove' AND $8::uuid IS NULL AND NOT EXISTS (
                   SELECT 1 FROM ${tables.deployments} WHERE app_id = $3 AND environment = $4
                     AND (state NOT IN ('failed', 'cancelled') OR (document ->> 'attempts')::int > 0)
                 )) OR $8::uuid = (
                 SELECT id FROM ${tables.deployments} WHERE app_id = $3 AND environment = $4 AND state = 'succeeded'
                 ORDER BY created_at DESC, id DESC LIMIT 1
               ))
               ON CONFLICT DO NOTHING RETURNING document`, [id, teamId, appId, environment, createdAt, record, action, previous ?? null]);
          recorded = rows[0] && AppDeploymentRecordSchema.parse(rows[0].document);
          if (recorded) await recordActivity(client, deploymentTeamActivity(recorded));
        }
        await client.query('COMMIT');
        return recorded ?? (await select('id = $1 AND team_id = $2', [id, teamId]))[0];
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    },
    async readAppDeployment(id) {
      if (!z.uuid().safeParse(id).success) return;
      return (await select('id = $1', [id]))[0];
    },
    async latestAppDeployment({ teamId, appId, environment }) {
      return (await select("team_id = $1 AND app_id = $2 AND environment = $3 AND state = 'succeeded'", [teamId, appId, environment],
        'ORDER BY created_at DESC, id DESC LIMIT 1'))[0];
    },
    async hasAppRemovalFence(appId, environment, transaction) {
      if (!z.uuid().safeParse(appId).success) return false;
      const { rows } = await (transaction ?? pool).query<{ fenced: boolean }>(`SELECT EXISTS (
        SELECT 1 FROM ${tables.deployments} WHERE app_id = $1 AND action = 'remove'
          AND ($2::text IS NULL OR environment = $2)
          AND (state IN ('queued', 'applying', 'uncertain', 'succeeded') OR (document ->> 'attempts')::int > 0)
      ) AS fenced`, [appId, environment ?? null]);
      return rows[0]?.fenced === true;
    },
    async readAppDeploymentEvidence({ id, teamId, appId, environment, personId }) {
      if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(appId).success) return;
      const { rows } = await pool.query<{ document: unknown; review: object }>(
        `SELECT d.document, r.document AS review FROM ${tables.deployments} d
           JOIN ${tables.reviews} r ON r.id = d.id AND r.team_id = d.team_id
           JOIN ${tables.membership} m ON m.team_id = d.team_id AND m.person_id = $5
           WHERE d.id = $1 AND d.team_id = $2 AND d.app_id = $3 AND d.environment = $4`, [id, teamId, appId, environment, personId]);
      const row = rows[0];
      return row && { record: AppDeploymentRecordSchema.parse(row.document), review: row.review };
    },
    async pendingAppDeployments(teamId) {
      return select("team_id = $1 AND (state IN ('queued', 'applying') OR (state = 'succeeded' AND document ->> 'firstAdministrator' = 'pending'))",
        [teamId], 'ORDER BY created_at, id LIMIT 20');
    },
    async writeAppDeployment(next) {
      const record = AppDeploymentRecordSchema.parse(next);
      try {
        return await activityTransaction(pool, async (client) => {
          const prior = await client.query<{ state: typeof record.state }>(`SELECT state FROM ${tables.deployments}
            WHERE id = $1 AND revision = $2 FOR UPDATE`, [record.id, record.revision - 1]);
          if (!prior.rows[0]) return;
          const updated = await client.query<{ document: unknown }>(
            `UPDATE ${tables.deployments} SET state = $5, revision = $6, document = $7
              WHERE id = $1 AND team_id = $2 AND app_id = $3 AND environment = $4 AND revision = $6::int - 1 AND action = $8
              RETURNING document`, [record.id, record.teamId, record.appId, record.environment, record.state, record.revision, record, record.action]);
          const row = updated.rows[0];
          if (!row) return;
          const result = AppDeploymentRecordSchema.parse(row.document);
          await recordActivity(client, deploymentTeamActivity(result, prior.rows[0].state));
          if (result.state !== prior.rows[0].state && (result.state === 'failed' || result.state === 'succeeded')) {
            const { rows } = await client.query<{ kind: AppDraft['kind'] }>(`SELECT document ->> 'kind' AS kind FROM ${tables.apps}
              WHERE id = $1 AND team_id = $2`, [result.appId, result.teamId]);
            const signal = rows[0] && deploymentInboxSignal(result, prior.rows[0].state, rows[0].kind);
            if (signal) await publish(client, signal);
          }
          return result;
        });
      } catch (error) {
        if ((error as { code?: string }).code !== '23505') throw error;
      }
    },
  };
}
