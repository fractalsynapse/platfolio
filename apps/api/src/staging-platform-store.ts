import { Client } from 'pg';
import type { MarketplaceCatalogPublication, RetainedCatalogRelease } from '@platfolio/contracts';
import { marketplacePublicationDigest } from '../../../packages/contracts/src/marketplace-publication.ts';
import { safeSchema } from '../../../packages/contracts/src/migrations.ts';

export async function retainStagingPlatform(connectionString: string, schema: string | undefined,
  release: RetainedCatalogRelease, spokeId: string, scopedTeamId: string): Promise<MarketplaceCatalogPublication> {
  const table = (name: string) => '"' + safeSchema(schema) + '"."' + name + '"';
  const { platform, descriptor, summary } = release;
  const { id, publisherTeamId, slug, variant, title } = platform;
  const { version } = descriptor;
  const privateListing = id.startsWith('platform-staging-');
  if (!privateListing && (descriptor.bundle?.offer !== 'free' || publisherTeamId !== scopedTeamId)) {
    throw new Error('Only the publisher can rehearse a free update to an existing listing');
  }
  const releaseId = 'release-staging-' + marketplacePublicationDigest([release.sourceCommit, descriptor]).slice(7, 47);
  const db = new Client({ connectionString, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  await db.connect();
  try {
    await db.query('BEGIN');
    const { rows: [publisher] } = await db.query<{ name: string }>(`SELECT publisher.name
      FROM ${table('marketplace_links')} link JOIN ${table('teams')} publisher ON publisher.id = $3
      WHERE link.installation_id = $1 AND link.team_id = $2 AND NOT link.disconnected
        AND link.registry_digest IS NOT NULL FOR SHARE OF link`, [spokeId, scopedTeamId, publisherTeamId]);
    if (!publisher) throw new Error('The staging spoke has no active marketplace link for the approved team');
    if (privateListing) await db.query(`INSERT INTO ${table('marketplace_platforms')} (id, publisher_team_id, slug, variant, title)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [id, publisherTeamId, slug, variant, title]);
    const { rows: [platformRow] } = await db.query(`SELECT publisher_team_id = $2 AND slug = $3 AND variant = $4 AND title = $5 AS matches
      FROM ${table('marketplace_platforms')} WHERE id = $1 FOR UPDATE`, [id, publisherTeamId, slug, variant, title]);
    if (!platformRow?.matches) throw new Error('The staging platform identifier is already in use');

    if (privateListing) await db.query(`INSERT INTO ${table('marketplace_listing_metadata')} (platform_id, visibility, summary, published_at, preview_spoke_id)
      VALUES ($1, 'draft', $2, now(), $3) ON CONFLICT (platform_id) DO NOTHING`, [id, summary, spokeId]);
    const { rows: [listing] } = await db.query<{ firstPublishedAt: Date; presentation: unknown; visibility: 'published' | 'unlisted' }>(
      `SELECT published_at AS "firstPublishedAt", presentation, visibility
       FROM ${table('marketplace_listing_metadata')} WHERE platform_id = $1 AND summary = $3
         AND (preview_spoke_id = $2 OR (NOT $4 AND preview_spoke_id IS NULL AND visibility IN ('published', 'unlisted')))
       FOR SHARE`, [id, spokeId, summary, privateListing]);
    if (!listing?.firstPublishedAt) throw new Error('The staging platform scope or listing details changed');

    await db.query(`INSERT INTO ${table('marketplace_platform_releases')} (platform_id, version, descriptor)
      VALUES ($1, $2, $3) ON CONFLICT (platform_id, version) DO NOTHING`, [id, version, descriptor]);
    const { rows: [pin] } = await db.query(`SELECT descriptor = $3::jsonb AS matches
      FROM ${table('marketplace_platform_releases')} WHERE platform_id = $1 AND version = $2`, [id, version, descriptor]);
    if (!pin?.matches) throw new Error('Use a different staging Platform version for a different pin');
    await db.query(`INSERT INTO ${table('marketplace_release_metadata')} (id, platform_id, version, published_at, delivery, preview_spoke_id)
      VALUES ($1, $2, $3, now(), 'hub_registry', $4) ON CONFLICT (platform_id, version) DO NOTHING`, [releaseId, id, version, spokeId]);
    const { rows: [saved] } = await db.query<{ publishedAt: Date }>(`SELECT published_at AS "publishedAt"
      FROM ${table('marketplace_release_metadata')} WHERE id = $1 AND platform_id = $2 AND version = $3
        AND delivery = 'hub_registry' AND withdrawn_at IS NULL AND preview_spoke_id = $4`, [releaseId, id, version, spokeId]);
    if (!saved) throw new Error('The staging release metadata changed or the release was withdrawn');
    await db.query('COMMIT');
    return { platform, descriptor, summary, publisher: publisher.name, visibility: privateListing ? 'published' : listing.visibility, releaseId,
      ...(listing.presentation ? { presentation: listing.presentation } : {}),
      firstPublishedAt: listing.firstPublishedAt.toISOString(), publishedAt: saved.publishedAt.toISOString(), delivery: 'hub_registry', acquisitions: 0 };
  } finally {
    await db.end();
  }
}

export async function enrollStagingPriorityTeam(connectionString: string, schema: string | undefined,
  projectId: string, teamId: string, cutover: string) {
  const table = (name: string) => '"' + safeSchema(schema) + '"."' + name + '"';
  const db = new Client({ connectionString, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  await db.connect();
  try {
    await db.query('BEGIN');
    const { rowCount } = await db.query(`SELECT id FROM ${table('teams')} WHERE id = $1 FOR SHARE`, [teamId]);
    if (!rowCount) throw new Error('The reviewed staging team is missing');
    await db.query(`INSERT INTO ${table('priority_credit_programs')} (project_id, cutover_at)
      VALUES ($1, $2) ON CONFLICT DO NOTHING`, [projectId, cutover]);
    const result = await db.query(`SELECT project_id FROM ${table('priority_credit_programs')}
      WHERE project_id = $1 AND cutover_at = $2 FOR SHARE`, [projectId, cutover]);
    if (!result.rowCount) throw new Error('Use the existing credit program cutover');
    await db.query(`INSERT INTO ${table('team_priority_enrollments')} (project_id, team_id, admitted_at)
      VALUES ($1, $2, statement_timestamp()) ON CONFLICT DO NOTHING`, [projectId, teamId]);
    await db.query('COMMIT');
  } finally {
    await db.end();
  }
}

export async function enablePriorityCreditProgram(connectionString: string, schema: string | undefined,
  projectId: string, cutover: string) {
  const table = '"' + safeSchema(schema) + '"."priority_credit_programs"';
  const db = new Client({ connectionString, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  await db.connect();
  try {
    const result = await db.query(`INSERT INTO ${table} AS program (project_id, cutover_at, open_enrollment)
      VALUES ($1, $2, true) ON CONFLICT (project_id) DO UPDATE SET open_enrollment = true
      WHERE program.cutover_at = EXCLUDED.cutover_at`, [projectId, cutover]);
    if (result.rowCount !== 1) throw new Error('Use the existing priority-credit program cutover.');
  } finally {
    await db.end();
  }
}
