import type { Pool } from 'pg';
import { appHandoverApproval, appHandoverPublication, appHandoverReadAddress, AppHandoverReviewSchema, verifiedHandoverArchive,
  type AppHandoverArchives } from './app-handover-archive.ts';
import type { WorkspaceReviews } from './workspace-review.ts';

export function postgresAppHandoverArchives(pool: Pool, readReview: WorkspaceReviews['readWorkspaceReview'],
  tables: { archives: string; reviews: string; membership: string; deployments: string }): AppHandoverArchives {
  const ownerAndRecipient = `FROM ${tables.reviews} r
    JOIN ${tables.membership} owner ON owner.team_id = r.team_id AND owner.person_id = r.actor_id AND owner.role = 'owner'
    JOIN ${tables.membership} recipient ON recipient.team_id = r.team_id AND recipient.person_id = r.document->>'recipientId'
    WHERE r.id = $1 AND r.team_id = $2 AND r.actor_id = $3 AND r.approval_id = $4
      AND r.document->>'archiveDigest' = $5 AND r.document->>'kind' = 'app-handover'`;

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
      const { id, teamId, appId, environment, personId } = parsed.data;
      const { rows } = await pool.query<{ archive: Buffer; archive_digest: string; created_at: Date }>(`SELECT a.archive, a.archive_digest, a.created_at
        FROM ${tables.archives} a JOIN ${tables.reviews} r ON r.id = a.id AND r.approval_id IS NOT NULL
        JOIN ${tables.membership} m ON m.team_id = r.team_id AND m.person_id = $5
        WHERE a.id = $1 AND r.team_id = $2 AND r.document->>'appId' = $3 AND r.document->>'environment' = $4
          AND r.document->>'recipientId' = m.person_id AND r.document->>'archiveDigest' = a.archive_digest`,
      [id, teamId, appId, environment, personId]);
      const row = rows[0];
      if (row) return verifiedHandoverArchive(row.archive, row.archive_digest, row.created_at.toISOString());
    },
  };
}
