import type { Pool } from 'pg';
import { activityTransaction } from './postgres-team-activity.ts';
import { completeConsumerCutover, type SpokeServiceRequest, type SpokeServiceRequests } from './spoke-service-requests.ts';

export function postgresSpokeServiceRequests(pool: Pool, tables: { requests: string; members: string; apps: string; environments: string }): SpokeServiceRequests {
  type Row = { document: SpokeServiceRequest };
  const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
  const scope = `JOIN ${tables.apps} a ON a.id = e.app_id`;
  function get(installationId: string, id: string) {
    return pool.query<Row>(`SELECT document FROM ${tables.requests} WHERE installation_id = $1 AND id = $2`, [installationId, id]);
  }
  async function byKey(installationId: string, key: string) {
    const { rows } = await pool.query<Row>(`SELECT document FROM ${tables.requests} WHERE installation_id = $1 AND request_key = $2`, [installationId, key]);
    return rows[0]?.document;
  }
  return {
    async get({ installationId, id }) { return (await get(installationId, id)).rows[0]?.document; },
    async pendingBindings(installationId, limit) {
      const { rows } = await pool.query<Row>(`SELECT document FROM ${tables.requests} WHERE installation_id = $1 AND direction = 'outgoing'
        AND (COALESCE(document #>> '{consumerWork,revoke,state}', document #>> '{consumerWork,bind,state}') = 'queued'
          OR document #>> '{successorWork,state}' = 'queued' OR document #>> '{successorCutover,state}' = 'queued')
        ORDER BY COALESCE(document #>> '{successorCutover,observedAt}', document #>> '{successorWork,observedAt}', ''), id LIMIT $2`, [installationId, limit]);
      return rows.map(({ document }) => document);
    },
    async hasPlacement(appId, environment) {
      if (!uuid.test(appId)) return false;
      const { rows } = await pool.query<{ attached: boolean }>(`SELECT EXISTS (
        SELECT 1 FROM ${tables.requests} WHERE app_id = $1 AND environment = $2
        AND document->>'placement' IN ('placing', 'placed', 'revoking')) AS attached`, [appId, environment]);
      return rows[0]?.attached === true;
    },
    byKey,
    async list({ installationId, teamId, appId, environment, direction, serviceId }) {
      if (!uuid.test(appId)) return [];
      const { rows } = await pool.query<Row>(`SELECT document FROM ${tables.requests} WHERE installation_id = $1 AND team_id = $2
        AND app_id = $3 AND environment = $4 AND direction = $5 AND ($6::text IS NULL OR service_id = $6)`,
      [installationId, teamId, appId, environment, direction, serviceId ?? null]);
      return rows.map(({ document }) => document);
    },
    async pending(installationId, time, limit) {
      const { rows } = await pool.query<Row>(`SELECT document FROM ${tables.requests} WHERE installation_id = $1 AND document ? 'outbox'
        AND COALESCE(document->>'retryAt', '') <= $2 ORDER BY document->'outbox'->'envelope'->>'expiresAt', id LIMIT $3`, [installationId, time, limit]);
      return rows.map(({ document }) => document);
    },
    async reserve(record, owner) {
      const { installationId, teamId, appId, environment } = record.scope;
      if (!uuid.test(appId)) return;
      return activityTransaction(pool, async (client) => {
        if (owner) {
          const member = await client.query(`SELECT 1 FROM ${tables.members} WHERE team_id = $1 AND person_id = $2 AND role = 'owner' FOR SHARE`, [teamId, owner]);
          if (!member.rowCount) return;
        }
        const { rows } = await client.query<Row>(`INSERT INTO ${tables.requests} (installation_id, id, direction, team_id, app_id,
        environment, service_id, request_key, document) SELECT $1, $2, $3, a.team_id, e.app_id, e.name, $7, $8, $9
        FROM ${tables.environments} e ${scope} WHERE a.team_id = $4 AND e.app_id = $5 AND e.name = $6
        ON CONFLICT DO NOTHING RETURNING document`, [installationId, record.id, record.direction, teamId, appId, environment,
          record.serviceId, record.key, record]);
        if (rows[0]) return rows[0].document;
        const prior = await client.query<Row>(`SELECT document FROM ${tables.requests} WHERE installation_id = $1 AND request_key = $2`, [installationId, record.key]);
        return prior.rows[0]?.document;
      });
    },
    update({ installationId, id }, owner, change) {
      return activityTransaction(pool, async (client) => {
        const { rows } = await client.query<Row>(`SELECT r.document FROM ${tables.requests} r WHERE r.installation_id = $1 AND r.id = $2
          AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM ${tables.members} m WHERE m.team_id = r.team_id AND m.person_id = $3 AND m.role = 'owner' FOR SHARE))
          FOR UPDATE`, [installationId, id, owner ?? null]);
        if (!rows[0]) return;
        const next = change(rows[0].document);
        if (!next) return;
        await client.query(`UPDATE ${tables.requests} SET document = $3 WHERE installation_id = $1 AND id = $2`, [installationId, id, next]);
        return next;
      });
    },
    completeCutover(intent) {
      return activityTransaction(pool, async (client) => {
        const { installationId, id, successorId } = intent;
        const { rows } = await client.query<Row>(`SELECT document FROM ${tables.requests} WHERE installation_id = $1 AND id = ANY($2::text[])
          ORDER BY id FOR UPDATE`, [installationId, [id, successorId]]);
        const done = completeConsumerCutover(rows.find(({ document }) => document.id === id)?.document,
          rows.find(({ document }) => document.id === successorId)?.document, intent);
        if (!done) return false;
        for (const item of done) await client.query(`UPDATE ${tables.requests} SET document = $3 WHERE installation_id = $1 AND id = $2`,
          [installationId, item.id, item]);
        return true;
      });
    },
  };
}
