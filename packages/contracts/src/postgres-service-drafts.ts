import type { Pool } from 'pg';
import { replayServiceDraft, ServiceDraftInputSchema, type ServiceDraft, type ServiceDrafts } from './service-drafts.ts';

type Row = Omit<ServiceDraft, 'input'> & { input: unknown };
const decode = ({ input, ...scope }: Row): ServiceDraft => ({ ...scope, input: ServiceDraftInputSchema.parse(input) });

export function postgresServiceDrafts(pool: Pool, tables: { drafts: string; apps: string; environments: string; members: string }): ServiceDrafts {
  const visible = `FROM ${tables.members} m JOIN ${tables.apps} a ON a.team_id = m.team_id
    JOIN ${tables.environments} e ON e.app_id = a.id
    WHERE m.team_id = $1 AND m.person_id = $2 AND a.id = $3 AND e.name = $4`;
  const fields = `id::text, installation_id AS "installationId", team_id AS "teamId", app_id::text AS "appId", environment, draft AS input`;
  const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

  return {
    async list({ teamId, personId, appId, environment, installationId }) {
      if (!uuid.test(appId)) return;
      const { rows } = await pool.query<{ result: Row[] }>(`SELECT COALESCE((SELECT jsonb_agg(to_jsonb(d)) FROM (
        SELECT ${fields} FROM ${tables.drafts} WHERE team_id = $1 AND app_id = $3 AND environment = $4 AND installation_id = $5
      ) d), '[]'::jsonb) AS result ${visible}`, [teamId, personId, appId, environment, installationId]);
      return rows[0]?.result.map(decode);
    },
    async save(intent) {
      const { teamId, personId, appId, environment, installationId, id, requestKey } = intent;
      if (!uuid.test(appId)) return { status: 'hidden' };
      const args = [teamId, personId, appId, environment];
      const input = ServiceDraftInputSchema.parse(intent.input);
      const stored = await pool.query<Row>(`INSERT INTO ${tables.drafts} (id, installation_id, team_id, author_id, app_id, environment, request_key, draft)
        SELECT $5, $6, m.team_id, m.person_id, a.id, e.name, $7, $8::jsonb ${visible} AND m.role = 'owner'
        ON CONFLICT (installation_id, team_id, author_id, request_key) DO NOTHING
        RETURNING ${fields}`, [...args, id, installationId, requestKey, JSON.stringify(input)]);
      if (stored.rows[0]) return { status: 'saved', draft: decode(stored.rows[0]) };
      const current = await pool.query<{ role: 'owner' | 'member'; saved: Row | null }>(
        `SELECT m.role, (SELECT to_jsonb(d) FROM (SELECT ${fields} FROM ${tables.drafts}
          WHERE team_id = $1 AND author_id = $2 AND installation_id = $5 AND request_key = $6) d) AS saved ${visible}`,
        [...args, installationId, requestKey]);
      const row = current.rows[0];
      if (!row) return { status: 'hidden' };
      if (row.role !== 'owner') return { status: 'forbidden' };
      return row.saved ? replayServiceDraft(decode(row.saved), { ...intent, input }) : { status: 'conflict' };
    },
  };
}
