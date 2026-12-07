import type { Pool } from 'pg';
import { replayServiceDraft, ServiceDraftInputSchema, type ServiceDraft, type ServiceDrafts } from './service-drafts.ts';

type Row = Omit<ServiceDraft, 'input' | 'publication' | 'publicationAttempt' | 'retirement'> & {
  input: unknown; planId: string | null; startedAt: Date | string | null; publishedAt: Date | string | null; releaseId: string | null;
  retirementPlanId: string | null; retirementStartedAt: Date | string | null; retiredAt: Date | string | null;
};
function decode({ input, planId, startedAt, publishedAt, releaseId, retirementPlanId, retirementStartedAt, retiredAt, ...scope }: Row): ServiceDraft {
  return { ...scope, input: ServiceDraftInputSchema.parse(input), ...(planId && startedAt ? {
    publicationAttempt: { planId, startedAt: new Date(startedAt).toISOString() },
  } : {}), ...(planId && publishedAt ? {
    publication: { planId, publishedAt: new Date(publishedAt).toISOString(), ...(releaseId ? { releaseId } : {}) },
  } : {}), ...(retirementPlanId && retirementStartedAt ? {
    retirement: { planId: retirementPlanId, startedAt: new Date(retirementStartedAt).toISOString(),
      ...(retiredAt ? { retiredAt: new Date(retiredAt).toISOString() } : {}) },
  } : {}) };
}

export function postgresServiceDrafts(pool: Pool, tables: {
  drafts: string; apps: string; environments: string; members: string; reviews: string; deployments: string;
}): ServiceDrafts {
  const visible = `FROM ${tables.members} m JOIN ${tables.apps} a ON a.team_id = m.team_id
    JOIN ${tables.environments} e ON e.app_id = a.id
    WHERE m.team_id = $1 AND m.person_id = $2 AND a.id = $3 AND e.name = $4`;
  const fields = `s.id::text, s.installation_id AS "installationId", s.team_id AS "teamId", s.app_id::text AS "appId",
    s.environment, s.draft AS input, s.publication_plan_id AS "planId", s.publication_started_at AS "startedAt",
    s.published_at AS "publishedAt", s.release_id AS "releaseId", s.retirement_plan_id AS "retirementPlanId",
    s.retirement_started_at AS "retirementStartedAt", s.retired_at AS "retiredAt"`;
  const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

  return {
    async publishedService(installationId, serviceId) {
      if (!uuid.test(serviceId)) return;
      const { rows } = await pool.query<Row>(`SELECT ${fields} FROM ${tables.drafts} s
        WHERE s.id = $1 AND s.installation_id = $2 AND s.published_at IS NOT NULL`, [serviceId, installationId]);
      if (rows[0]) return decode(rows[0]);
    },
    async discover(installationId) {
      const { rows } = await pool.query<Row>(`SELECT ${fields} FROM ${tables.drafts} s
        WHERE s.installation_id = $1 AND s.published_at IS NOT NULL AND s.retirement_plan_id IS NULL
          AND s.draft->>'audience' = 'workspace'`, [installationId]);
      return rows.map(decode);
    },
    async publication(installationId, personId, planId) {
      if (!uuid.test(planId)) return;
      const { rows } = await pool.query<Row>(`SELECT ${fields} FROM ${tables.drafts} s JOIN ${tables.members} m
        ON m.team_id = s.team_id AND m.person_id = $2 AND m.role = 'owner'
        WHERE s.installation_id = $1 AND s.publication_plan_id = $3`, [installationId, personId, planId]);
      if (rows[0]) return decode(rows[0]);
    },
    async list({ teamId, personId, appId, environment, installationId }) {
      if (!uuid.test(appId)) return;
      const { rows } = await pool.query<{ result: Row[] }>(`SELECT COALESCE((SELECT jsonb_agg(to_jsonb(d)) FROM (
        SELECT ${fields} FROM ${tables.drafts} s WHERE team_id = $1 AND app_id = $3 AND environment = $4 AND installation_id = $5
      ) d), '[]'::jsonb) AS result ${visible}`, [teamId, personId, appId, environment, installationId]);
      return rows[0]?.result.map(decode);
    },
    async save(intent) {
      const { teamId, personId, appId, environment, installationId, id, requestKey } = intent;
      if (!uuid.test(appId)) return { status: 'hidden' };
      const args = [teamId, personId, appId, environment];
      const input = ServiceDraftInputSchema.parse(intent.input);
      const stored = await pool.query<Row>(`INSERT INTO ${tables.drafts} AS s (id, installation_id, team_id, author_id, app_id, environment, request_key, draft)
        SELECT $5, $6, m.team_id, m.person_id, a.id, e.name, $7, $8::jsonb ${visible} AND m.role = 'owner'
        ON CONFLICT (installation_id, team_id, author_id, request_key) DO NOTHING
        RETURNING ${fields}`, [...args, id, installationId, requestKey, JSON.stringify(input)]);
      if (stored.rows[0]) return { status: 'saved', draft: decode(stored.rows[0]) };
      const current = await pool.query<{ role: 'owner' | 'member'; saved: Row | null }>(
        `SELECT m.role, (SELECT to_jsonb(d) FROM (SELECT ${fields} FROM ${tables.drafts} s
          WHERE team_id = $1 AND author_id = $2 AND installation_id = $5 AND request_key = $6) d) AS saved ${visible}`,
        [...args, installationId, requestKey]);
      const row = current.rows[0];
      if (!row) return { status: 'hidden' };
      if (row.role !== 'owner') return { status: 'forbidden' };
      return row.saved ? replayServiceDraft(decode(row.saved), { ...intent, input }) : { status: 'conflict' };
    },
    async retire(proof, step) {
      const { teamId, personId, appId, environment, installationId, serviceId, planId, approvalId, digest, publicationPlanId } = proof;
      if (![appId, serviceId, planId, approvalId, publicationPlanId].every((id) => uuid.test(id))) return;
      const { rows } = await pool.query<Row>(`UPDATE ${tables.drafts} AS s SET retirement_plan_id = $7,
        retirement_started_at = COALESCE(s.retirement_started_at, statement_timestamp()),
        retired_at = CASE WHEN $11 = 'finish' THEN COALESCE(s.retired_at, statement_timestamp()) ELSE s.retired_at END
        FROM ${tables.reviews} r, ${tables.members} m
        WHERE s.team_id = $1 AND s.app_id = $3 AND s.environment = $4 AND s.installation_id = $5 AND s.id = $6
          AND s.publication_plan_id = $10 AND s.published_at IS NOT NULL
          AND m.team_id = s.team_id AND m.person_id = $2 AND m.role = 'owner'
          AND r.id = $7 AND r.team_id = s.team_id AND r.actor_id = $2 AND r.approval_id = $8 AND r.plan_digest = $9
          AND r.document->>'kind' = 'service-retirement' AND r.document->>'serviceId' = s.id::text
          AND r.document->>'publicationPlanId' = s.publication_plan_id::text
          AND r.document->'plan'->'scope'->>'installationId' = s.installation_id
          AND r.document->'plan'->'scope'->>'teamId' = s.team_id
          AND r.document->'plan'->'scope'->>'appId' = s.app_id::text
          AND r.document->'plan'->'scope'->>'environment' = s.environment
          AND (s.retirement_plan_id = r.id OR
            (s.retirement_plan_id IS NULL AND $11 = 'start' AND r.expires_at > statement_timestamp()))
        RETURNING ${fields}`, [teamId, personId, appId, environment, installationId, serviceId, planId, approvalId, digest, publicationPlanId, step]);
      if (rows[0]) return decode(rows[0]);
    },
    async publish(proof, step = 'workspace') {
      const { teamId, personId, appId, environment, installationId, serviceId, planId, approvalId,
        digest, deploymentId, deploymentRevision, releaseId, hubTeamId } = proof;
      if (![appId, serviceId, planId, approvalId, deploymentId].every((value) => uuid.test(value)) ||
          Boolean(hubTeamId) !== (step !== 'workspace')) return;
      const { rows } = await pool.query<Row>(`UPDATE ${tables.drafts} AS s SET publication_plan_id = $7,
        publication_started_at = COALESCE(s.publication_started_at, statement_timestamp()),
        published_at = CASE WHEN $13 = 'start_hub' THEN s.published_at ELSE COALESCE(s.published_at, statement_timestamp()) END, release_id = $12
        FROM ${tables.reviews} r, ${tables.members} m
        WHERE s.team_id = $1 AND s.app_id = $3 AND s.environment = $4 AND s.installation_id = $5 AND s.id = $6
          AND (s.draft->>'audience' = 'workspace') = ($13 = 'workspace')
          AND m.team_id = s.team_id AND m.person_id = $2 AND m.role = 'owner'
          AND r.id = $7 AND r.team_id = s.team_id AND r.actor_id = $2 AND r.approval_id = $8 AND r.plan_digest = $9
          AND r.document->>'kind' = 'service-publication' AND r.document->>'serviceId' = s.id::text
          AND r.document->'plan'->'scope'->>'installationId' = s.installation_id
          AND r.document->'plan'->'scope'->>'teamId' = s.team_id
          AND r.document->'plan'->'scope'->>'appId' = s.app_id::text
          AND r.document->'plan'->'scope'->>'environment' = s.environment
          AND r.document->>'deploymentId' = $10::uuid::text AND (r.document->>'deploymentRevision')::int = $11
          AND (r.document->>'releaseId') IS NOT DISTINCT FROM $12
          AND (r.document->>'hubTeamId') IS NOT DISTINCT FROM $14
          AND ((s.publication_plan_id = r.id AND s.published_at IS NOT NULL) OR (
            (s.publication_plan_id = r.id OR (s.publication_plan_id IS NULL AND $13 <> 'verify_hub' AND r.expires_at > statement_timestamp()))
            AND ($10::uuid, $11::int) = (SELECT d.id, d.revision FROM ${tables.deployments} d
              WHERE d.team_id = s.team_id AND d.app_id = s.app_id AND d.environment = s.environment AND d.state = 'succeeded'
              ORDER BY d.created_at DESC, d.id DESC LIMIT 1)
            AND EXISTS (SELECT 1 FROM ${tables.deployments} d WHERE d.id = $10 AND d.action NOT IN ('stop_keep_data', 'remove')
              AND jsonb_array_length(d.document->'observed') > 0)
            AND NOT EXISTS (SELECT 1 FROM ${tables.deployments} d WHERE d.app_id = s.app_id AND d.environment = s.environment
              AND d.action = 'remove' AND (d.state IN ('queued', 'applying', 'uncertain', 'succeeded') OR (d.document->>'attempts')::int > 0))))
        RETURNING ${fields}`, [teamId, personId, appId, environment, installationId, serviceId, planId, approvalId,
        digest, deploymentId, deploymentRevision, releaseId ?? null, step, hubTeamId ?? null]);
      if (rows[0]) return decode(rows[0]);
    },
  };
}
