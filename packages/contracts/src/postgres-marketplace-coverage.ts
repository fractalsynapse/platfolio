import type { Pool, PoolClient } from 'pg';
import { effectiveCoverage, publisherCoverage, type CoverageScope, type SavedCoverageGrant } from './marketplace-coverage.ts';

type Table = (name: string) => string;
type BuyerScope = Pick<CoverageScope, 'buyerTeamId' | 'platformId' | 'spokeId' | 'registryDigest'>;

export async function readMarketplaceCoverageGrant(db: Pool | PoolClient, table: Table, platformId: string, buyerTeamId: string) {
  const { rows: [row] } = await db.query<{ term: Date; revision: string; revoked: boolean }>(
    `SELECT eligible_through AS term, revision, revoked FROM ${table('marketplace_maintenance')}
      WHERE platform_id = $1 AND buyer_team_id = $2`, [platformId, buyerTeamId]);
  return row && { endsAt: row.term.toISOString(), revoked: row.revoked, revision: row.revision };
}

export async function saveMarketplaceCoverageGrant(db: PoolClient, table: Table, platformId: string, buyerTeamId: string, grant: SavedCoverageGrant) {
  await db.query(`INSERT INTO ${table('marketplace_maintenance')} (platform_id, buyer_team_id, eligible_through, revoked, revision)
    VALUES ($1, $2, $3, $4, $5) ON CONFLICT (platform_id, buyer_team_id) DO UPDATE
    SET eligible_through = EXCLUDED.eligible_through, revoked = EXCLUDED.revoked, revision = EXCLUDED.revision`,
  [platformId, buyerTeamId, grant.endsAt, grant.revoked, grant.revision]);
}

export async function readMarketplaceBuyerCoverage(db: Pool, table: Table, scope: BuyerScope) {
  const { buyerTeamId, platformId, spokeId, registryDigest } = scope;
  const { rows: [row] } = await db.query<{
    publisher: string; term: Date | null; revision: string | null; revoked: boolean | null; paid: Date | null; now: Date;
  }>(`SELECT platform.publisher_team_id AS publisher, term.eligible_through AS term, term.revision, term.revoked,
      (SELECT max(benefit.through) FROM ${table('marketplace_purchased_benefits')} AS benefit
       WHERE benefit.buyer_team_id = $1 AND benefit.project_id = $2 AND benefit.kind = 'release') AS paid,
      statement_timestamp() AS now
    FROM ${table('marketplace_platforms')} AS platform
    JOIN ${table('marketplace_listing_metadata')} AS listing ON listing.platform_id = platform.id AND listing.visibility <> 'draft'
    JOIN ${table('marketplace_links')} AS link ON link.team_id = $1
    LEFT JOIN ${table('marketplace_maintenance')} AS term ON term.platform_id = platform.id AND term.buyer_team_id = link.team_id
    WHERE platform.id = $2 AND link.installation_id = $3 AND link.registry_digest = $4 AND NOT link.disconnected`,
  [buyerTeamId, platformId, spokeId, registryDigest]);
  if (!row) return;
  const grant = row.term && row.revision ? { endsAt: row.term.toISOString(), revision: row.revision, revoked: row.revoked === true } : undefined;
  const direct = publisherCoverage({ ...scope, publisherTeamId: row.publisher }, grant, row.now.getTime());
  return effectiveCoverage(direct.coverage, row.paid?.toISOString(), row.now.getTime());
}
