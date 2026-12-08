import type { Pool } from 'pg';
import { isDeepStrictEqual } from 'node:util';
import { ServiceAdvertisementSchema, type PublishedServiceAdvertisement, type ServiceAdvertisements } from './service-advertisements.ts';
import { activityTransaction } from './postgres-team-activity.ts';

export function postgresServiceAdvertisements(pool: Pool, tables: { advertisements: string; links: string }): ServiceAdvertisements {
  const visible = (teams: string) => `a.retired_at IS NULL AND p.registry_digest IS NOT NULL AND NOT p.disconnected AND (
    a.advertisement->>'audience' = 'public' OR a.hub_team_id = ANY(${teams})
    OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(a.advertisement->'allowedHubTeamIds') member WHERE member = ANY(${teams})))`;
  const linked = `installation_id = $1 AND team_id = $2 AND registry_digest = $3 AND NOT disconnected`;
  const pages = `FROM ${tables.advertisements} a JOIN ${tables.links} p ON p.installation_id = a.spoke_id AND p.team_id = a.hub_team_id`;
  type Record = Omit<PublishedServiceAdvertisement, 'advertisement'> & { advertisement: unknown };
  const fields = `a.spoke_id AS "spokeId", a.hub_team_id AS "teamId", a.advertisement`;
  const parse = (record: Record): PublishedServiceAdvertisement => ({ ...record, advertisement: ServiceAdvertisementSchema.parse(record.advertisement) });
  return {
    async forTeams(teamIds) {
      const { rows } = await pool.query<Record>(`SELECT ${fields} ${pages} WHERE ${visible('$1::text[]')}`, [teamIds]);
      return rows.map(parse);
    },
    async forEnrollment({ spokeId, hubTeamId, registryDigest }) {
      const { rows } = await pool.query<{ advertisements: Record[] }>(`SELECT COALESCE((SELECT jsonb_agg(
        jsonb_build_object('spokeId', a.spoke_id, 'teamId', a.hub_team_id, 'advertisement', a.advertisement))
        ${pages} WHERE ${visible('ARRAY[$2]::text[]')}), '[]'::jsonb) advertisements FROM ${tables.links} WHERE ${linked}`,
      [spokeId, hubTeamId, registryDigest]);
      return rows[0]?.advertisements.map(parse);
    },
    async publish({ spokeId, hubTeamId, registryDigest }, input) {
      const advertisement = ServiceAdvertisementSchema.parse(input);
      const args = [spokeId, hubTeamId, registryDigest, advertisement.serviceId];
      const stored = await pool.query<{ advertisement: unknown }>(`INSERT INTO ${tables.advertisements}
        (spoke_id, hub_team_id, service_id, advertisement) SELECT installation_id, team_id, $4, $5 FROM ${tables.links}
        WHERE ${linked} ON CONFLICT (service_id) DO NOTHING RETURNING advertisement`, [...args, advertisement]);
      if (stored.rows[0]) return { status: 'published', advertisement: ServiceAdvertisementSchema.parse(stored.rows[0].advertisement) };
      const prior = await pool.query<{ advertisement: unknown; retired: boolean }>(`SELECT a.advertisement, a.retired_at IS NOT NULL AS retired
        FROM ${tables.advertisements} a
        WHERE a.service_id = $4 AND a.spoke_id = $1 AND a.hub_team_id = $2 AND EXISTS (SELECT 1 FROM ${tables.links} WHERE ${linked})`, args);
      if (!prior.rows[0]) return { status: 'hidden' };
      const known = ServiceAdvertisementSchema.parse(prior.rows[0].advertisement);
      return !prior.rows[0].retired && isDeepStrictEqual(known, advertisement) ? { status: 'published', advertisement: known } : { status: 'conflict' };
    },
    withdraw({ spokeId, hubTeamId, registryDigest }, serviceId) {
      return activityTransaction(pool, async (client) => {
        // Serialize against relay admission and enrollment changes for the publishing installation.
        const link = await client.query(`SELECT 1 FROM ${tables.links} WHERE ${linked} FOR UPDATE`, [spokeId, hubTeamId, registryDigest]);
        if (!link.rowCount) return;
        const { rows } = await client.query<{ advertisement: unknown }>(`UPDATE ${tables.advertisements}
          SET retired_at = COALESCE(retired_at, statement_timestamp()) WHERE service_id = $1 AND spoke_id = $2 AND hub_team_id = $3
          RETURNING advertisement`, [serviceId, spokeId, hubTeamId]);
        if (rows[0]) return ServiceAdvertisementSchema.parse(rows[0].advertisement);
      });
    },
  };
}
