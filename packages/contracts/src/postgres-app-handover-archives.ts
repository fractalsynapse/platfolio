import type { Pool } from 'pg';
import { appHandoverApproval, appHandoverPublication, appHandoverReadAddress, AppHandoverReviewSchema, verifiedHandoverArchive,
  type AppHandoverArchives } from './app-handover-archive.ts';
import type { WorkspaceReviews } from './workspace-review.ts';
import { appHandoverVerification, appHandoverVerificationInput, sameHandoverVerification } from './app-handover-verification.ts';

type ArchiveRead = Parameters<AppHandoverArchives['read']>[0];
type VerificationRow = { archive_digest: string; destination: string; recipient_id: string;
  destination_checks: unknown; destination_verified_at: Date | null };

function verification(row: VerificationRow | undefined) {
  if (row?.destination_verified_at) return appHandoverVerification(row.archive_digest, row.destination, row.recipient_id,
    row.destination_checks, row.destination_verified_at.toISOString());
}

export function postgresAppHandoverArchives(pool: Pool, readReview: WorkspaceReviews['readWorkspaceReview'],
  tables: { archives: string; reviews: string; membership: string; deployments: string }): AppHandoverArchives {
  const ownerAndRecipient = `FROM ${tables.reviews} r
    JOIN ${tables.membership} owner ON owner.team_id = r.team_id AND owner.person_id = r.actor_id AND owner.role = 'owner'
    JOIN ${tables.membership} recipient ON recipient.team_id = r.team_id AND recipient.person_id = r.document->>'recipientId'
    WHERE r.id = $1 AND r.team_id = $2 AND r.actor_id = $3 AND r.approval_id = $4
      AND r.document->>'archiveDigest' = $5 AND r.document->>'kind' = 'app-handover'`;
  const membership = `JOIN ${tables.membership} m ON m.team_id = r.team_id AND m.person_id = $5`;
  const scope = `r.approval_id IS NOT NULL AND r.document->>'kind' = 'app-handover'
    AND a.id = $1 AND r.team_id = $2 AND r.document->>'appId' = $3 AND r.document->>'environment' = $4
    AND r.document->>'archiveDigest' = a.archive_digest`;
  const recipient = `r.document->>'recipientId' = m.person_id`;
  const approver = `(r.actor_id = m.person_id AND m.role = 'owner')`;
  const readers = `(${recipient} OR ${approver})`;
  const scopedArchive = `FROM ${tables.archives} a JOIN ${tables.reviews} r ON r.id = a.id ${membership} WHERE ${scope}`;
  const verificationFields = `a.archive_digest, r.document->>'destination' AS destination, r.document->>'recipientId' AS recipient_id,
    a.destination_checks, a.destination_verified_at`;
  const scopeArgs = ({ id, teamId, appId, environment, personId }: ArchiveRead) => [id, teamId, appId, environment, personId];

  async function selectVerification(input: ArchiveRead, ownerMayRead: boolean) {
    const policy = ownerMayRead ? readers : recipient;
    const { rows } = await pool.query<VerificationRow>(
      `SELECT ${verificationFields} ${scopedArchive} AND ${policy}`, scopeArgs(input));
    return verification(rows[0]);
  }

  const published = async (input: Parameters<AppHandoverArchives['published']>[0]) => {
    const parsed = appHandoverApproval(input);
    if (!parsed.success) return false;
    const { id, teamId, actorId, approvalId, archiveDigest } = parsed.data;
    const previous = await pool.query(`SELECT 1 ${ownerAndRecipient} AND EXISTS (
      SELECT 1 FROM ${tables.archives} a WHERE a.id = r.id AND a.archive_digest = $5)`, [id, teamId, actorId, approvalId, archiveDigest]);
    return previous.rowCount === 1;
  };
  return {
    published,
    async publish(input) {
      const candidate = appHandoverPublication(input);
      if (!candidate) return false;
      const { id, teamId, actorId, approvalId, archiveDigest, archive } = candidate;
      const review = await readReview(id, actorId);
      const approved = AppHandoverReviewSchema.safeParse(review?.document);
      if (!approved.success || review?.teamId !== teamId || review.approvalId !== approvalId || approved.data.archiveDigest !== archiveDigest) return false;
      const { appId, environment, deploymentId, deploymentRevision } = approved.data;
      const scope = [id, teamId, actorId, approvalId, archiveDigest];
      const inserted = await pool.query(`INSERT INTO ${tables.archives} (id, archive_digest, archive)
        SELECT r.id, $5, $6 ${ownerAndRecipient}
          AND r.expires_at > statement_timestamp()
          AND ($9::uuid, $10::int) = (SELECT d.id, d.revision FROM ${tables.deployments} d
            WHERE d.team_id = r.team_id AND d.app_id = $7 AND d.environment = $8 AND d.state = 'succeeded'
            ORDER BY d.created_at DESC, d.id DESC LIMIT 1)
        ON CONFLICT (id) DO NOTHING`, [...scope, Buffer.from(archive), appId, environment, deploymentId, deploymentRevision]);
      if (inserted.rowCount === 1) return true;
      // A concurrent apply may have published exactly these bytes. Read it in a fresh snapshot.
      return published({ id, teamId, actorId, approvalId, archiveDigest });
    },
    async read(input) {
      const parsed = appHandoverReadAddress(input);
      if (!parsed.success) return;
      const { rows } = await pool.query<{ archive: Buffer; archive_digest: string; created_at: Date }>(
        `SELECT a.archive, a.archive_digest, a.created_at ${scopedArchive} AND ${readers}`, scopeArgs(parsed.data));
      const row = rows[0];
      if (row) return verifiedHandoverArchive(row.archive, row.archive_digest, row.created_at.toISOString());
    },
    async summarize(input) {
      const parsed = appHandoverReadAddress(input);
      if (!parsed.success) return;
      const { rows: [row] } = await pool.query<VerificationRow & { document: unknown; created_at: Date }>(
        `SELECT r.document, a.created_at, ${verificationFields} ${scopedArchive} AND ${readers}`, scopeArgs(parsed.data));
      if (!row) return;
      const approved = AppHandoverReviewSchema.safeParse(row.document);
      if (!approved.success) return;
      const check = verification(row);
      return { id: parsed.data.id, selection: approved.data, publishedAt: row.created_at.toISOString(), ...(check ? { verification: check } : {}) };
    },
    async recordDestination(input, confirmation) {
      const address = appHandoverReadAddress(input);
      const parsed = appHandoverVerificationInput(confirmation);
      if (!address.success || !parsed.success) return;
      const { archiveDigest, destination, checks } = parsed.data;
      const { rows } = await pool.query<VerificationRow>(`UPDATE ${tables.archives} a
        SET destination_checks = $8, destination_verified_at = statement_timestamp()
        FROM ${tables.reviews} r ${membership}
        WHERE r.id = a.id AND ${scope} AND ${recipient} AND a.destination_checks IS NULL
          AND a.archive_digest = $6 AND r.document->>'destination' = $7
          AND (r.document->>'restorePointId' IS NOT NULL) = $9::boolean
        RETURNING ${verificationFields}`, [...scopeArgs(address.data), archiveDigest, destination, checks, checks.data === 'confirmed']);
      const result = verification(rows[0]) ?? await selectVerification(address.data, false);
      if (result && sameHandoverVerification(result, parsed.data)) return result;
    },
    async readDestination(input) {
      const parsed = appHandoverReadAddress(input);
      if (parsed.success) return selectVerification(parsed.data, true);
    },
  };
}
