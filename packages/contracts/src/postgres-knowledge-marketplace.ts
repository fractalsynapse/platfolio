import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type {
  KnowledgeCatalog, KnowledgeGrant, KnowledgeLocation, KnowledgePublicationInput, KnowledgeReceipt, StoredKnowledgeRelease,
} from './knowledge-marketplace.ts';

const receipt = 'p.id, p.listing_id AS "listingId", p.release_id AS "releaseId", p.status, p.failure';
const projection = `p.release_id AS id, p.listing_id AS "listingId", p.published_at AS "publishedAt", p.location,
  p.input->'descriptor' AS descriptor, p.input->>'title' AS title, p.input->>'summary' AS summary, l.team_id AS "teamId"`;
type ReleaseRow = Omit<StoredKnowledgeRelease, 'publishedAt'> & { publishedAt: Date };
const release = (row: ReleaseRow): StoredKnowledgeRelease => ({ ...row, publishedAt: row.publishedAt.toISOString() });
const status = ({ failure, ...row }: KnowledgeReceipt): KnowledgeReceipt => failure ? { ...row, failure } : row;

export function postgresKnowledgeMarketplace(pool: Pool, tables: { grants: string; listings: string; publications: string; requests: string }): KnowledgeCatalog {
  const { grants, listings, publications, requests } = tables;

  async function transaction<T>(run: (db: PoolClient) => Promise<T>) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const result = await run(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
  }

  async function lockGrant(db: PoolClient, grant: KnowledgeGrant) {
    return (await db.query(`SELECT 1 FROM ${grants} WHERE id=$1 AND team_id=$2 AND source_installation_id=$3
      AND source_origin=$4 AND revoked_at IS NULL FOR SHARE`,
    [grant.id, grant.teamId, grant.sourceInstallationId, grant.sourceOrigin])).rowCount === 1;
  }

  async function owned(grant: KnowledgeGrant, id: string, db: Pool | PoolClient, lock = '') {
    const { rows: [row] } = await db.query<KnowledgeReceipt & { input: KnowledgePublicationInput }>(
      `SELECT ${receipt}, p.input FROM ${publications} p JOIN ${listings} l ON l.id=p.listing_id
       JOIN ${grants} g ON g.id=$4
       WHERE p.id=$1 AND l.team_id=$2 AND l.source_installation_id=$3 AND l.source_origin=g.source_origin AND g.revoked_at IS NULL ${lock}`,
    [id, grant.teamId, grant.sourceInstallationId, grant.id]);
    return row;
  }

  return {
    async grant(grant, digest, requestKey) {
      return (await pool.query(`INSERT INTO ${grants} (id, team_id, source_installation_id, source_origin, credential_digest, request_key)
        VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
      [grant.id, grant.teamId, grant.sourceInstallationId, grant.sourceOrigin, digest, requestKey])).rowCount === 1;
    },
    async authorize(teamId, digest) {
      return (await pool.query<KnowledgeGrant>(`SELECT id, team_id AS "teamId", source_installation_id AS "sourceInstallationId",
        source_origin AS "sourceOrigin" FROM ${grants} WHERE team_id=$1 AND credential_digest=$2 AND revoked_at IS NULL`, [teamId, digest])).rows[0];
    },
    async revoke(teamId, id) {
      return (await pool.query(`UPDATE ${grants} SET revoked_at=COALESCE(revoked_at, now()) WHERE team_id=$1 AND id=$2`, [teamId, id])).rowCount === 1;
    },
    async begin(grant, input, requestKey) {
      return transaction(async db => {
        if (input.descriptor.sourceInstallationId !== grant.sourceInstallationId || !await lockGrant(db, grant)) return;
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 83002))', [JSON.stringify([requests, grant.id, requestKey])]);
        const { rows: [prior] } = await db.query<KnowledgeReceipt & { same: boolean }>(`SELECT ${receipt}, p.input=$3 AS same
          FROM ${requests} r JOIN ${publications} p ON p.id=r.publication_id WHERE r.grant_id=$1 AND r.request_key=$2`,
        [grant.id, requestKey, input]);
        if (prior) {
          const { same, ...saved } = prior;
          return same ? status(saved) : 'conflict';
        }
        const { rows: [listing] } = await db.query<{ id: string }>(`INSERT INTO ${listings} AS l (id, team_id, source_installation_id, source_origin, source_collection_id)
          VALUES ($1, $2, $3, $4, $5) ON CONFLICT (team_id, source_installation_id, source_collection_id)
          DO UPDATE SET source_collection_id=excluded.source_collection_id
          WHERE l.source_origin=excluded.source_origin RETURNING id`,
        [randomUUID(), grant.teamId, grant.sourceInstallationId, grant.sourceOrigin, input.descriptor.sourceCollectionId]);
        if (!listing) return 'conflict';
        const { rows: [row] } = await db.query<KnowledgeReceipt>(`INSERT INTO ${publications} AS p
          (id, listing_id, release_id, source_release_id, grant_id, input, status)
          VALUES ($1, $2, $3, $4, $5, $6, 'awaiting_artifact')
          ON CONFLICT (listing_id, source_release_id) DO UPDATE SET
            grant_id=CASE WHEN p.status IN ('awaiting_artifact', 'verifying') THEN excluded.grant_id ELSE p.grant_id END
          WHERE p.input=excluded.input RETURNING ${receipt}`,
        [randomUUID(), listing.id, randomUUID(), input.descriptor.sourceReleaseId, grant.id, input]);
        if (!row) return 'conflict';
        await db.query(`INSERT INTO ${requests} (grant_id, request_key, publication_id) VALUES ($1, $2, $3)`,
          [grant.id, requestKey, row.id]);
        return status(row);
      });
    },
    async receipt(grant, publicationId) {
      const row = await owned(grant, publicationId, pool);
      if (!row) return;
      const { input, ...result } = row;
      return status(result);
    },
    async upload(grant, publicationId, xml) {
      return transaction(async db => {
        if (!await lockGrant(db, grant)) return;
        const row = await owned(grant, publicationId, db, 'FOR UPDATE OF p');
        if (!row) return;
        const { input, ...result } = row;
        if (xml.byteLength !== input.descriptor.bytes || createHash('sha256').update(xml).digest('hex') !== input.descriptor.sha256) return 'invalid';
        if (row.status !== 'awaiting_artifact') return status(result);
        const { rows: [next] } = await db.query<KnowledgeReceipt>(`UPDATE ${publications} p SET status='verifying',
          pending_xml=$2, ready_at=now(), grant_id=$3 WHERE p.id=$1 RETURNING ${receipt}`, [publicationId, xml, grant.id]);
        return status(next!);
      });
    },
    async claim() {
      const lease = randomUUID();
      return (await pool.query(`WITH ready AS (
        SELECT p.id FROM ${publications} p JOIN ${grants} g ON g.id=p.grant_id
        WHERE p.status='verifying' AND p.ready_at<=now() AND g.revoked_at IS NULL
        ORDER BY p.ready_at, p.id LIMIT 1 FOR UPDATE OF p SKIP LOCKED
      ) UPDATE ${publications} p SET lease_id=$1, ready_at=now()+interval '5 minutes'
        FROM ready WHERE p.id=ready.id
        RETURNING p.id, p.listing_id AS "listingId", p.release_id AS "releaseId", p.input, p.pending_xml AS xml, p.lease_id AS "leaseId"`,
      [lease])).rows[0];
    },
    async complete(work, outcome) {
      return transaction(async db => {
        const { rows: [authority] } = await db.query<{ id: string }>(`SELECT g.id FROM ${grants} g JOIN ${publications} p ON p.grant_id=g.id
          WHERE p.id=$1 AND g.revoked_at IS NULL FOR SHARE OF g`, [work.id]);
        if (!authority) return false;
        const state = outcome === 'retry' ? 'verifying' : 'failure' in outcome ? 'failed' : 'published';
        const location: KnowledgeLocation | null = typeof outcome !== 'string' && 'repositoryId' in outcome ? outcome : null;
        const failure = typeof outcome !== 'string' && 'failure' in outcome ? outcome.failure : null;
        return (await db.query(`UPDATE ${publications} SET status=$3, location=$4, failure=$5, lease_id=NULL,
          ready_at=now()+interval '15 seconds', published_at=CASE WHEN $3='published' THEN now() END,
          pending_xml=CASE WHEN $3='verifying' THEN pending_xml END
          WHERE id=$1 AND lease_id=$2 AND status='verifying' AND grant_id=$6`,
        [work.id, work.leaseId, state, location, failure, authority.id])).rowCount === 1;
      });
    },
    async withdraw(teamId, releaseId, grant) {
      return transaction(async db => {
        if (grant && (grant.teamId !== teamId || !await lockGrant(db, grant))) return false;
        return (await db.query(`UPDATE ${publications} p SET status='withdrawn', pending_xml=NULL, lease_id=NULL, failure=NULL
          FROM ${listings} l WHERE p.release_id=$1 AND p.listing_id=l.id AND l.team_id=$2
            AND ($3::text IS NULL OR (l.source_installation_id=$3 AND l.source_origin=$4))`, [releaseId, teamId, grant?.sourceInstallationId ?? null, grant?.sourceOrigin ?? null])).rowCount === 1;
      });
    },
    async listing(listingId) {
      const { rows: [row] } = await pool.query<ReleaseRow>(`SELECT ${projection} FROM ${publications} p JOIN ${listings} l ON l.id=p.listing_id
        WHERE p.listing_id=$1 AND p.status='published' ORDER BY p.published_at DESC, p.release_id DESC LIMIT 1`, [listingId]);
      return row && release(row);
    },
    async listings({ after, limit, query }) {
      const { rows } = await pool.query<ReleaseRow>(`SELECT current.* FROM ${listings} l JOIN LATERAL (
        SELECT ${projection} FROM ${publications} p WHERE p.listing_id=l.id AND p.status='published'
        ORDER BY p.published_at DESC, p.release_id DESC LIMIT 1
      ) current ON true WHERE l.id > $1 AND ($3::text IS NULL OR
        strpos(lower(current.title), lower($3))>0 OR strpos(lower(current.summary), lower($3))>0)
      ORDER BY l.id LIMIT $2`, [after ?? '', limit, query ?? null]);
      return rows.map(release);
    },
    async releases(listingId, { after, limit }) {
      const { rows } = await pool.query<ReleaseRow>(`SELECT ${projection} FROM ${publications} p JOIN ${listings} l ON l.id=p.listing_id
        WHERE p.listing_id=$1 AND p.status='published' AND p.release_id>$2 ORDER BY p.release_id LIMIT $3`,
      [listingId, after ?? '', limit]);
      return rows.map(release);
    },
    async release(releaseId, listingId) {
      const { rows: [row] } = await pool.query<ReleaseRow>(`SELECT ${projection} FROM ${publications} p JOIN ${listings} l ON l.id=p.listing_id
        WHERE p.release_id=$1 AND p.status='published' AND ($2::text IS NULL OR p.listing_id=$2)`, [releaseId, listingId ?? null]);
      return row && release(row);
    },
  };
}
