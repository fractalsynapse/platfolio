import type { Pool, PoolClient } from 'pg';
import { ServiceAdvertisementSchema, type MarketplaceServiceLink } from './service-advertisements.ts';
import { serviceRelay, type RelayTransaction, type StoredRelayMessage, type StoredRelayKey } from './service-relay.ts';
import { activityTransaction } from './postgres-team-activity.ts';

type Tables = { keys: string; messages: string; links: string; advertisements: string };
type MessageRow = Omit<StoredRelayMessage, 'acceptedAt'> & { acceptedAt: Date };

const messageFields = `m.id, m.accepted_at AS "acceptedAt", m.sender_spoke_id AS "senderId", m.sender_grant_digest AS "senderGrant",
  m.recipient_grant_digest AS "recipientGrant", m.intent_digest AS "intentDigest", (m.acknowledged_at IS NOT NULL) AS acknowledged,
  jsonb_build_object('id', k.key_id, 'publicKey', k.public_key, 'algorithm', 'x25519-sealed-box-v1') AS "senderKey",
  jsonb_build_object('purpose', m.purpose, 'requestId', m.request_id, 'serviceId', m.service_id, 'contractVersion', m.contract_version,
    'recipientInstallationId', m.recipient_spoke_id, 'recipientKeyId', m.recipient_key_id, 'expiresAt', m.expires_at_wire) AS route`;

const keyFields = `jsonb_build_object('id', k.key_id, 'publicKey', k.public_key, 'algorithm', 'x25519-sealed-box-v1') AS key,
  k.registry_digest AS "grantDigest", k.request_digest AS "requestDigest", k.current_key AS current`;

function decode(row: MessageRow): StoredRelayMessage {
  return { ...row, acceptedAt: row.acceptedAt.toISOString() };
}

function operations(client: PoolClient, tables: Tables, links: RelayTransaction['links']): RelayTransaction {
  const messages = `FROM ${tables.messages} m JOIN ${tables.keys} k ON k.spoke_id = m.sender_spoke_id AND k.key_id = m.sender_key_id`;
  async function lookup(where: string, params: string[]) {
    const { rows } = await client.query<MessageRow>(`SELECT ${messageFields} ${messages} WHERE ${where}`, params);
    if (rows[0]) return decode(rows[0]);
  }
  return {
    links,
    async publication(id) {
      const { rows } = await client.query<{ advertisement: unknown; spokeId: string; teamId: string }>(`SELECT a.advertisement,
        a.spoke_id AS "spokeId", a.hub_team_id AS "teamId" FROM ${tables.advertisements} a JOIN ${tables.links} p ON
        p.installation_id = a.spoke_id AND p.team_id = a.hub_team_id AND p.registry_digest IS NOT NULL AND NOT p.disconnected
        WHERE a.service_id = $1 AND a.retired_at IS NULL`, [id]);
      const match = rows[0];
      if (match) return { ...match, advertisement: ServiceAdvertisementSchema.parse(match.advertisement) };
    },
    async activeKey(id) {
      const { rows } = await client.query<StoredRelayKey>(`SELECT ${keyFields} FROM ${tables.keys} k JOIN ${tables.links} p ON
        p.installation_id = k.spoke_id AND p.registry_digest = k.registry_digest AND NOT p.disconnected
        WHERE k.spoke_id = $1 AND k.current_key`, [id]);
      return rows[0];
    },
    async keyUse(id, keyId, grantDigest, requestDigest) {
      const { rows } = await client.query<StoredRelayKey>(`SELECT ${keyFields} FROM ${tables.keys} k WHERE k.spoke_id = $1 AND
        (k.key_id = $2 OR (k.registry_digest = $3 AND k.request_digest = $4))
        ORDER BY (k.registry_digest = $3 AND k.request_digest = $4) DESC LIMIT 1`, [id, keyId, grantDigest, requestDigest]);
      return rows[0];
    },
    async replaceKey(id, { key, grantDigest, requestDigest }) {
      await client.query(`UPDATE ${tables.keys} SET current_key = false WHERE spoke_id = $1 AND current_key`, [id]);
      await client.query(`INSERT INTO ${tables.keys} (spoke_id, key_id, public_key, registry_digest, request_digest, current_key)
        VALUES ($1, $2, $3, $4, $5, true)`, [id, key.id, key.publicKey, grantDigest, requestDigest]);
    },
    message: (id) => lookup('m.id = $1', [id]),
    request: (senderId, requestId) => lookup("m.sender_spoke_id = $1 AND m.request_id = $2 AND m.purpose = 'request'", [senderId, requestId]),
    async insert({ id, acceptedAt, route, senderId, senderGrant, senderKey, recipientGrant, intentDigest, ciphertext }) {
      const result = await client.query(`INSERT INTO ${tables.messages} (id, sender_spoke_id, sender_key_id, sender_grant_digest,
        recipient_spoke_id, recipient_key_id, recipient_grant_digest, purpose, request_id, service_id, contract_version,
        accepted_at, expires_at, expires_at_wire, intent_digest, ciphertext)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::text::timestamptz, $13, $14, $15)
        ON CONFLICT DO NOTHING`, [id, senderId, senderKey.id, senderGrant, route.recipientInstallationId, route.recipientKeyId, recipientGrant,
        route.purpose, route.requestId, route.serviceId, route.contractVersion, acceptedAt, route.expiresAt, intentDigest, ciphertext]);
      return result.rowCount === 1;
    },
    async inbox(source, time, after, limit) {
      const { rows } = await client.query<MessageRow & { sequence: string; ciphertext: string }>(`SELECT ${messageFields},
        m.sequence::text AS sequence, m.ciphertext ${messages} JOIN ${tables.links} s ON
        s.installation_id = m.sender_spoke_id AND s.registry_digest = m.sender_grant_digest AND NOT s.disconnected
        WHERE m.recipient_spoke_id = $1 AND m.recipient_grant_digest = $2 AND m.expires_at > $3 AND m.ciphertext IS NOT NULL
        AND m.sequence > $4::bigint ORDER BY m.sequence LIMIT $5`, [source.spokeId, source.registryDigest, time, after ?? '0', limit]);
      return rows.map(({ ciphertext, sequence, ...row }) => {
        const { id, acceptedAt, senderId, senderKey, route } = decode(row);
        return { id, sequence, acceptedAt, senderInstallationId: senderId, senderKey, envelope: { ...route, ciphertext } };
      });
    },
    async acknowledge(id, time) {
      await client.query(`UPDATE ${tables.messages} SET acknowledged_at = $2, ciphertext = NULL WHERE id = $1 AND acknowledged_at IS NULL`, [id, time]);
    },
  };
}

export function postgresServiceRelay(pool: Pool, tables: Tables, now: () => number) {
  return serviceRelay({
    transact: (ids, run) => activityTransaction(pool, async (client) => {
      const { rows } = await client.query<{ id: string; teamId: string; disconnected: boolean; registryDigest: string | null }>(`SELECT
        installation_id AS id, team_id AS "teamId", disconnected, registry_digest AS "registryDigest" FROM ${tables.links}
        WHERE installation_id = ANY($1::uuid[]) ORDER BY installation_id FOR UPDATE`, [ids]);
      const links = new Map<string, MarketplaceServiceLink>(rows.map(({ id, teamId, disconnected, registryDigest }) =>
        [id, { teamId, disconnected, ...(registryDigest ? { registryDigest } : {}) }]));
      return run(operations(client, tables, links));
    }),
    async expire(time) {
      await pool.query(`UPDATE ${tables.messages} SET ciphertext = NULL WHERE ciphertext IS NOT NULL AND expires_at <= $1`, [time]);
    },
  }, now);
}
