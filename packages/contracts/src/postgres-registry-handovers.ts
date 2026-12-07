import type { Pool } from 'pg';
import { handoverDigest, HandoverDocumentsSchema, HandoverRecordedSchema, HandoverSelectionSchema,
  sameHandoverCheck } from './handover-evidence.ts';
import { approvedHandover, scopedHandoverVerification, type HandoverAddress,
  type RegistryHandover, type RegistryHandovers } from './registry-handover-store.ts';
import type { WorkspaceReviews } from './workspace-review.ts';

type Row = { id: string; ownerId: string; teamId: string; digest: string; selection: unknown; documents?: unknown;
  publishedAt: Date; checks: unknown; verifiedAt: Date | null };

function project(row: Row | undefined): RegistryHandover | undefined {
  if (!row) return;
  const { selection, documents, checks, verifiedAt, publishedAt, ...address } = row;
  const decoded = HandoverSelectionSchema.safeParse(selection);
  if (!decoded.success) return;
  const content = documents === undefined ? [] : HandoverDocumentsSchema.parse(documents);
  if (documents !== undefined && handoverDigest(content) !== decoded.data.documentsDigest) return;
  const verification = verifiedAt && HandoverRecordedSchema.parse({ digest: row.digest, destination: decoded.data.details.destination,
    recipientId: decoded.data.details.recipientId, checks, recordedAt: verifiedAt.toISOString() });
  return { ...address, selection: decoded.data, documents: content, publishedAt: publishedAt.toISOString(), ...(verification ? { verification } : {}) };
}

export function postgresRegistryHandovers(pool: Pool, readWorkspaceReview: WorkspaceReviews['readWorkspaceReview'],
  tables: { handovers: string; reviews: string; membership: string; deployments: string }): RegistryHandovers {
  const recipient = "r.document->'details'->>'recipientId'";
  const membership = `JOIN ${tables.membership} m ON m.team_id = r.team_id AND m.person_id = $2`;
  const fields = `r.id, r.actor_id AS "ownerId", r.team_id AS "teamId", r.plan_digest AS digest, r.document AS selection,
    h.created_at AS "publishedAt", h.destination_checks AS checks, h.destination_verified_at AS "verifiedAt"`;
  const scope = `r.id = $1 AND r.document->>'kind' = 'registry-handover' AND r.approval_id IS NOT NULL
    AND r.document->>'installationId' = $3 AND ($4::text IS NULL OR r.team_id = $4)
    AND ($5::text IS NULL OR r.document->>'appId' = $5) AND ($6::text IS NULL OR r.document->>'environment' = $6)
    AND h.documents_digest = r.document->>'documentsDigest'`;
  const scopeArgs = ({ id, personId, installationId, teamId, appId, environment }: HandoverAddress) =>
    [id, personId, installationId, teamId ?? null, appId ?? null, environment ?? null];
  const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

  async function read(input: HandoverAddress, withDocuments = false) {
    if (!uuid.test(input.id)) return;
    const sql = `SELECT ${fields}${withDocuments ? ', h.documents' : ''}
      FROM ${tables.handovers} h JOIN ${tables.reviews} r ON r.id = h.id ${membership}
      WHERE ${scope} AND (m.person_id = ${recipient} OR (m.person_id = r.actor_id AND m.role = 'owner'))`;
    const { rows } = await pool.query<Row>(sql, scopeArgs(input));
    return project(rows[0]);
  }

  return {
    read,
    async publish(input) {
      const documents = HandoverDocumentsSchema.safeParse(input.documents);
      if (!documents.success) return;
      const approved = await approvedHandover({ readWorkspaceReview }, input);
      if (!approved || handoverDigest(documents.data) !== approved.selection.documentsDigest) return;
      const { id, teamId, actorId, approvalId, digest } = input;
      const { installationId, appId, environment, deploymentId, deploymentRevision, documentsDigest } = approved.selection;
      const query = `INSERT INTO ${tables.handovers} (id, documents_digest, documents)
        SELECT r.id, $5, $6::jsonb FROM ${tables.reviews} r
          JOIN ${tables.membership} owner ON owner.team_id = r.team_id AND owner.person_id = r.actor_id AND owner.role = 'owner'
          JOIN ${tables.membership} recipient_member ON recipient_member.team_id = r.team_id AND recipient_member.person_id = ${recipient}
          WHERE r.id = $1 AND r.team_id = $2 AND r.actor_id = $3 AND r.approval_id = $4
            AND r.document->>'kind' = 'registry-handover' AND r.document->>'documentsDigest' = $5 AND r.plan_digest = $11
            AND r.expires_at > statement_timestamp()
            AND ($9::uuid, $10::int) = (SELECT d.id, d.revision FROM ${tables.deployments} d
              WHERE d.team_id = r.team_id AND d.app_id = $7 AND d.environment = $8 AND d.state = 'succeeded'
              ORDER BY d.created_at DESC, d.id DESC LIMIT 1)
        ON CONFLICT (id) DO NOTHING`;
      await pool.query(query, [id, teamId, actorId, approvalId, documentsDigest, JSON.stringify(documents.data),
        appId, environment, deploymentId, deploymentRevision, digest]);
      return read({ id, personId: actorId, installationId, teamId, appId, environment });
    },
    async record(input, confirmation) {
      const current = await read(input);
      const verified = current && scopedHandoverVerification(current, input, confirmation);
      if (!current || !verified) return;
      const { rows } = await pool.query<Row>(`UPDATE ${tables.handovers} h
        SET destination_checks = $7, destination_verified_at = statement_timestamp()
        FROM ${tables.reviews} r ${membership}
        WHERE r.id = h.id AND ${scope} AND m.person_id = ${recipient} AND h.destination_checks IS NULL
        RETURNING ${fields}`, [...scopeArgs(input), verified.checks]);
      const recorded = (project(rows[0]) ?? await read(input))?.verification;
      if (recorded && sameHandoverCheck(recorded, verified)) return recorded;
    },
  };
}
