import type { Pool, PoolClient } from 'pg';
import { marketplaceListingDecisionRevision, type MarketplaceListingScope,
  type MarketplaceListingAvailability, type MarketplaceListingAvailabilityChange } from './marketplace-publication.ts';
import type { AuditEntry } from './persistence.ts';

type Table = (name: string) => string;

// Filter the locked row by its identity so a concurrent retirement cannot yield stale visibility.
export function lockMarketplaceListingVisibility(table: Table) {
  return `SELECT visibility, preview_spoke_id FROM ${table('marketplace_listing_metadata')} WHERE platform_id = $1 FOR SHARE`;
}

export async function marketplaceListingAvailability(db: Pool | PoolClient, table: Table,
  { publisherTeamId, platformId, spokeId, registryDigest }: MarketplaceListingScope, lock: 'none' | 'read' | 'write' = 'none') {
  const { rows: [current] } = await db.query<MarketplaceListingAvailability>(
    `SELECT listing.visibility AS state, listing.visibility_revision AS revision
     FROM ${table('marketplace_listing_metadata')} AS listing
     JOIN ${table('marketplace_platforms')} AS platform ON platform.id = listing.platform_id
     JOIN ${table('marketplace_links')} AS link ON link.team_id = platform.publisher_team_id
     WHERE platform.publisher_team_id = $1 AND listing.platform_id = $2 AND link.installation_id = $3
       AND link.registry_digest = $4 AND NOT link.disconnected AND listing.visibility <> 'draft'
     ${lock === 'write' ? 'FOR UPDATE OF listing FOR SHARE OF link' : lock === 'read' ? 'FOR SHARE OF listing, link' : ''}`,
    [publisherTeamId, platformId, spokeId, registryDigest],
  );
  return current;
}

export async function changeMarketplaceListingAvailability(pool: Pool, table: Table, input: MarketplaceListingAvailabilityChange,
  audit: (client: PoolClient, entry: Omit<AuditEntry, 'id' | 'at'>) => Promise<void>) {
  const client = await pool.connect();
  let committed = false;
  try {
    await client.query('BEGIN');
    const current = await marketplaceListingAvailability(client, table, input, 'write');
    if (!current) return;
    const revision = marketplaceListingDecisionRevision(input);
    if (current.revision === revision && current.state === input.state) return current;
    if (current.revision !== input.expectedRevision) return 'conflict' as const;
    await client.query(`UPDATE ${table('marketplace_listing_metadata')} SET visibility = $2, visibility_revision = $3 WHERE platform_id = $1`,
      [input.platformId, input.state, revision]);
    await audit(client, { actorKind: 'controller', actorRef: input.spokeId, action: 'marketplace.listing.visibility',
      target: input.platformId, detail: { previous: current.state, state: input.state, operationId: input.operationId } });
    await client.query('COMMIT');
    committed = true;
    return { revision, state: input.state };
  } finally {
    try { if (!committed) await client.query('ROLLBACK'); }
    finally { client.release(); }
  }
}
