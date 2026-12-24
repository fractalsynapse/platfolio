import { Client } from 'pg';
import type { MarketplaceCatalogPublication, RetainedCatalogRelease } from '@platfolio/contracts';
import { marketplacePublicationDigest } from '../../../packages/contracts/src/marketplace-publication.ts';
import { safeSchema } from '../../../packages/contracts/src/migrations.ts';

export async function retainStagingPlatform(connectionString: string, schema: string | undefined,
  release: RetainedCatalogRelease, spokeId: string): Promise<MarketplaceCatalogPublication> {
  const table = (name: string) => '"' + safeSchema(schema) + '"."' + name + '"';
  const { platform, descriptor, summary } = release;
  const { id, publisherTeamId, slug, variant, title } = platform;
  const { version } = descriptor;
  const releaseId = 'release-staging-' + marketplacePublicationDigest([release.sourceCommit, descriptor]).slice(7, 47);
  const db = new Client({ connectionString, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  await db.connect();
  try {
    await db.query('BEGIN');
    const { rows: [publisher] } = await db.query<{ name: string }>(`SELECT team.name
      FROM ${table('marketplace_links')} link JOIN ${table('teams')} team ON team.id = link.team_id
      WHERE link.installation_id = $1 AND team.id = $2 AND NOT link.disconnected
        AND link.registry_digest IS NOT NULL FOR SHARE OF link`, [spokeId, publisherTeamId]);
    if (!publisher) throw new Error('The staging spoke has no active marketplace link for the publisher team');
    await db.query(`INSERT INTO ${table('marketplace_platforms')} (id, publisher_team_id, slug, variant, title)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [id, publisherTeamId, slug, variant, title]);
    const { rows: [platformRow] } = await db.query(`SELECT publisher_team_id = $2 AND slug = $3 AND variant = $4 AND title = $5 AS matches
      FROM ${table('marketplace_platforms')} WHERE id = $1 FOR UPDATE`, [id, publisherTeamId, slug, variant, title]);
    if (!platformRow?.matches) throw new Error('The staging platform identifier is already in use');

    await db.query(`INSERT INTO ${table('marketplace_listing_metadata')} (platform_id, visibility, summary, published_at, preview_spoke_id)
      VALUES ($1, 'draft', $2, now(), $3) ON CONFLICT (platform_id) DO NOTHING`, [id, summary, spokeId]);
    const { rows: [listing] } = await db.query<{ firstPublishedAt: Date }>(`SELECT published_at AS "firstPublishedAt"
      FROM ${table('marketplace_listing_metadata')} WHERE platform_id = $1 AND preview_spoke_id = $2 AND summary = $3 FOR SHARE`,
    [id, spokeId, summary]);
    if (!listing?.firstPublishedAt) throw new Error('The staging platform scope or listing details changed');

    await db.query(`INSERT INTO ${table('marketplace_platform_releases')} (platform_id, version, descriptor)
      VALUES ($1, $2, $3) ON CONFLICT (platform_id, version) DO NOTHING`, [id, version, descriptor]);
    const { rows: [pin] } = await db.query(`SELECT descriptor = $3::jsonb AS matches
      FROM ${table('marketplace_platform_releases')} WHERE platform_id = $1 AND version = $2`, [id, version, descriptor]);
    if (!pin?.matches) throw new Error('Use a different staging Platform version for a different pin');
    await db.query(`INSERT INTO ${table('marketplace_release_metadata')} (id, platform_id, version, published_at, delivery)
      VALUES ($1, $2, $3, now(), 'hub_registry') ON CONFLICT (platform_id, version) DO NOTHING`, [releaseId, id, version]);
    const { rows: [saved] } = await db.query<{ publishedAt: Date }>(`SELECT published_at AS "publishedAt"
      FROM ${table('marketplace_release_metadata')} WHERE id = $1 AND platform_id = $2 AND version = $3
        AND delivery = 'hub_registry' AND withdrawn_at IS NULL`, [releaseId, id, version]);
    if (!saved) throw new Error('The staging release metadata changed or the release was withdrawn');
    await db.query('COMMIT');
    return { platform, descriptor, summary, publisher: publisher.name, visibility: 'published', releaseId,
      firstPublishedAt: listing.firstPublishedAt.toISOString(), publishedAt: saved.publishedAt.toISOString(), delivery: 'hub_registry', acquisitions: 0 };
  } finally {
    await db.end();
  }
}
