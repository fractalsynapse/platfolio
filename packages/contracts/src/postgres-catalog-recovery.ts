import type { Pool, PoolClient } from 'pg';
import { RetainedCatalogReleaseSchema, type CatalogRecoveryResult, type RetainedCatalogRelease } from './marketplace-release.ts';
import { newId, type AuditEntry } from './persistence.ts';

type Audit = Omit<AuditEntry, 'id' | 'at'>;

/** Catalog publication and deployable bytes share one commit boundary. */
export async function recoverMarketplaceCatalogRelease(pool: Pool, table: (name: string) => string,
  input: RetainedCatalogRelease, audit: (client: PoolClient, entry: Audit) => Promise<void>): Promise<CatalogRecoveryResult> {
  const { platform, descriptor, summary, sourceCommit, visibility = 'published' } = RetainedCatalogReleaseSchema.parse(input);
  const { id, variant, publisherTeamId, slug, title } = platform;
  const { version } = descriptor;
  const client = await pool.connect();
  let committed = false;
  try {
    await client.query('BEGIN');
    const publisher = await client.query(`SELECT id FROM ${table('teams')} WHERE id = $1 FOR KEY SHARE`, [publisherTeamId]);
    if (!publisher.rowCount) return 'not-found';
    await client.query(`INSERT INTO ${table('marketplace_platforms')} (id, variant, publisher_team_id, slug, title)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [id, variant, publisherTeamId, slug, title]);
    const listing = await client.query(`SELECT publisher_team_id = $2 AND variant = $3 AND slug = $4 AS matches
      FROM ${table('marketplace_platforms')} WHERE id = $1 FOR UPDATE`, [id, publisherTeamId, variant, slug]);
    if (listing.rows[0]?.matches !== true) return 'conflict';
    await client.query(`INSERT INTO ${table('marketplace_platform_releases')} (platform_id, version, descriptor)
      VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [id, version, descriptor]);
    const release = await client.query(`SELECT descriptor = $3::jsonb AS matches
      FROM ${table('marketplace_platform_releases')} WHERE platform_id = $1 AND version = $2`, [id, version, descriptor]);
    if (release.rows[0]?.matches !== true) return 'conflict';

    const recorded = await client.query(`INSERT INTO ${table('marketplace_release_metadata')}
      (id, platform_id, version, published_at, delivery) VALUES ($1, $2, $3, now(), 'hub_registry')
      ON CONFLICT (platform_id, version) DO NOTHING`, [newId('release'), id, version]);
    if (!recorded.rowCount) {
      const previous = await client.query(`SELECT delivery FROM ${table('marketplace_release_metadata')}
        WHERE platform_id = $1 AND version = $2`, [id, version]);
      if (previous.rows[0]?.delivery !== 'hub_registry') return 'conflict';
    }
    // Leave intentional unlisting, retirement, withdrawal, and any changed presentation intact.
    await client.query(`INSERT INTO ${table('marketplace_listing_metadata')} (platform_id, visibility, summary, published_at)
      VALUES ($1, $2, $3, now()) ON CONFLICT (platform_id) DO NOTHING`, [id, visibility, summary]);
    if (recorded.rowCount) await audit(client, { actorKind: 'controller', actorRef: 'catalog-recovery',
      action: 'marketplace.platform.recover-publication', target: id + '@' + version, detail: { publisherTeamId, sourceCommit } });
    await client.query('COMMIT');
    committed = true;
    return recorded.rowCount ? 'created' : 'existing';
  } finally {
    try { if (!committed) await client.query('ROLLBACK'); }
    finally { client.release(); }
  }
}
