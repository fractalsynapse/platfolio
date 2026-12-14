import type { Pool } from 'pg';
import type { MarketplacePairing, MarketplacePairingStore } from './marketplace-pairing.ts';

export function postgresMarketplacePairing(pool: Pool, tables: {
  pairings: string; members: string; journals: string; links: string;
}): MarketplacePairingStore {
  const { pairings, members, journals, links } = tables;
  const owner = `EXISTS (SELECT 1 FROM ${members} WHERE team_id = p.document #>> '{approval,teamId}'
    AND person_id = p.document #>> '{approval,actorId}' AND role = 'owner')`;
  return {
    async register(row, now) {
      await pool.query(`DELETE FROM ${pairings} WHERE expires_at <= $1`, [now]);
      const result = await pool.query(
        `INSERT INTO ${pairings}(id, spoke_id, expires_at, document)
         SELECT $1, $2, $3, $4::jsonb WHERE (SELECT count(*) FROM ${pairings} WHERE spoke_id = $2) < 3
         AND (SELECT count(*) FROM ${pairings}) < 1000 ON CONFLICT DO NOTHING`,
        [row.id, row.spokeId, row.expiresAt, JSON.stringify(row)]);
      return result.rowCount === 1;
    },
    async read(id, now) {
      const { rows } = await pool.query<{ document: MarketplacePairing }>(
        `SELECT document FROM ${pairings} WHERE id = $1 AND expires_at > $2`, [id, now]);
      return rows[0]?.document;
    },
    async approve(id, approval, now) {
      const result = await pool.query(
        `UPDATE ${pairings} AS p SET document = jsonb_set(document, '{approval}', $2::jsonb)
         WHERE id = $1 AND expires_at > $3 AND NOT document ? 'approval'
         AND EXISTS (SELECT 1 FROM ${members} WHERE team_id = $4 AND person_id = $5 AND role = 'owner')`,
        [id, JSON.stringify(approval), now, approval.teamId, approval.actorId]);
      return result.rowCount === 1;
    },
    async redeem(id, input) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows } = await client.query<{ document: MarketplacePairing }>(
          `SELECT document FROM ${pairings} AS p WHERE id = $1 AND expires_at > $2
           AND (document #>> '{approval,verifiedUntil}')::timestamptz > $2 AND ${owner}
           AND NOT EXISTS (SELECT 1 FROM ${journals} j WHERE j.document->>'projectId' = p.spoke_id::text)
           FOR UPDATE OF p`, [id, input.now]);
        const row = rows[0]?.document;
        let sealed: string | undefined;
        if (row?.sealedGrant) {
          const linked = await client.query(`SELECT 1 FROM ${links} WHERE installation_id = $1 AND team_id = $2
            AND registry_digest = $3 AND NOT disconnected`, [row.spokeId, row.approval!.teamId, input.registryDigest]);
          if (linked.rowCount === 1) sealed = row.sealedGrant;
        } else if (row?.approval) {
          const link = await client.query(
            `INSERT INTO ${links}(installation_id, team_id, registry_digest) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
            [row.spokeId, row.approval.teamId, input.registryDigest]);
          if (link.rowCount === 1) {
            await client.query(`UPDATE ${pairings} SET document = jsonb_set(document, '{sealedGrant}', to_jsonb($2::text)) WHERE id = $1`,
              [id, input.sealedGrant]);
            sealed = input.sealedGrant;
          }
        }
        await client.query('COMMIT');
        return sealed;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    },
  };
}
