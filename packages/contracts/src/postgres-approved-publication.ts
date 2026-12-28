import type { Pool, PoolClient } from 'pg';
import { newId, type AuditEntry } from './persistence.ts';
import type { ApprovedHubMarketplacePublication, ApprovedMarketplacePublication } from './marketplace-publication.ts';
import type { CatalogRecoveryResult } from './marketplace-release.ts';

export async function recordApprovedMarketplacePublication(pool: Pool, table: (name: string) => string,
  input: ApprovedMarketplacePublication, audit: (client: PoolClient, entry: Omit<AuditEntry, 'id' | 'at'>) => Promise<void>): Promise<CatalogRecoveryResult> {
  return recordPublication(pool, table, input, audit);
}

type Audit = (client: PoolClient, entry: Omit<AuditEntry, 'id' | 'at'>) => Promise<void>;

export function recordApprovedHubMarketplacePublication(pool: Pool, table: (name: string) => string,
  input: ApprovedHubMarketplacePublication, audit: Audit): Promise<CatalogRecoveryResult> {
  return recordPublication(pool, table, input, audit);
}

async function recordPublication(pool: Pool, table: (name: string) => string,
  input: ApprovedMarketplacePublication | ApprovedHubMarketplacePublication, audit: (client: PoolClient, entry: Omit<AuditEntry, 'id' | 'at'>) => Promise<void>): Promise<CatalogRecoveryResult> {
  const { platform, descriptor, publicationDigest, recipeDigest, summary, visibility, presentation, changes, delivery } = input;
  const { id, publisherTeamId, slug, title, variant } = platform;
  const { version } = descriptor;
  const composeDigest = descriptor.source?.materials?.compose.digest ?? null;
  const client = await pool.connect();
  let committed = false;
  try {
    await client.query('BEGIN');
    const grant = 'hubApproval' in input
      ? await client.query(`SELECT review.id FROM ${table('workspace_reviews')} review
        JOIN ${table('team_members')} member ON member.team_id = review.team_id AND member.person_id = review.actor_id
        WHERE review.id = $1 AND review.team_id = $2 AND review.actor_id = $3 AND review.plan_digest = $4
          AND review.approval_id IS NOT NULL AND review.document->>'kind' = 'release-publication'
          AND member.role = 'owner' FOR SHARE OF review, member`,
        [input.hubApproval.planId, publisherTeamId, input.hubApproval.personId, input.hubApproval.digest])
      : await client.query(`SELECT team_id FROM ${table('marketplace_links')}
        WHERE installation_id = $1 AND team_id = $2 AND registry_digest = $3 AND NOT disconnected FOR SHARE`,
        [input.spokeId, publisherTeamId, input.registryDigest]);
    if (!grant.rowCount) return 'not-found';
    await client.query(`INSERT INTO ${table('marketplace_platforms')} (id, variant, publisher_team_id, slug, title)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [id, variant, publisherTeamId, slug, title]);
    const platformRow = await client.query(`SELECT publisher_team_id = $2 AND variant = $3 AND slug = $4 AND title = $5 AS matches
      FROM ${table('marketplace_platforms')} WHERE id = $1 FOR UPDATE`, [id, publisherTeamId, variant, slug, title]);
    if (platformRow.rows[0]?.matches !== true) return 'conflict';
    if ('hubApproval' in input && input.expectedAutomation) {
      const automation = await client.query(
        `SELECT platform_id FROM ${table('marketplace_listing_metadata')}
         WHERE platform_id = $1 AND tagged_compose_automation = $2::jsonb FOR SHARE`, [id, input.expectedAutomation]);
      if (!automation.rowCount) return 'not-found';
    }
    const previous = await client.query(`SELECT approved_projection_digest AS digest FROM ${table('marketplace_release_metadata')}
      WHERE platform_id = $1 AND version = $2`, [id, version]);
    if (previous.rows.length) return previous.rows[0]?.digest === publicationDigest ? 'existing' : 'conflict';
    const releases = await client.query(`INSERT INTO ${table('marketplace_platform_releases')} (platform_id, version, descriptor)
      VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [id, version, descriptor]);
    if (!releases.rowCount) return 'conflict';
    await client.query(`INSERT INTO ${table('marketplace_listing_metadata')} (platform_id, visibility, summary, presentation, published_at)
      VALUES ($1, $2, $3, $4, now()) ON CONFLICT (platform_id) DO NOTHING`, [id, visibility, summary, presentation ?? null]);
    const listing = await client.query(`SELECT visibility = $2 AND summary = $3 AND
      presentation IS NOT DISTINCT FROM $4::jsonb AS matches FROM ${table('marketplace_listing_metadata')}
      WHERE platform_id = $1`, [id, visibility, summary, presentation ?? null]);
    if (listing.rows[0]?.matches !== true) return 'conflict';
    await client.query(`INSERT INTO ${table('marketplace_release_metadata')}
      (id, platform_id, version, published_at, delivery, approved_projection_digest, approved_recipe_digest, changes, compose_digest)
      VALUES ($1, $2, $3, now(), $4, $5, $6, $7, $8)`,
      [newId('release'), id, version, delivery, publicationDigest, recipeDigest, changes ?? null, composeDigest]);
    if ('hubApproval' in input && !input.expectedAutomation) {
      const automation = input.automation ? { ...input.automation, grant: input.hubApproval } : null;
      await client.query(`UPDATE ${table('marketplace_listing_metadata')} SET tagged_compose_automation = $2 WHERE platform_id = $1`,
        [id, automation]);
    }
    await audit(client, { actorKind: 'controller', actorRef: 'hubApproval' in input ? input.hubApproval.personId : input.spokeId, action: 'marketplace.platform.approved-publication',
      target: id + '@' + version, detail: { publisherTeamId, publicationDigest } });
    await client.query('COMMIT');
    committed = true;
    return 'created';
  } finally {
    try { if (!committed) await client.query('ROLLBACK'); }
    finally { client.release(); }
  }
}
