import type { Pool, PoolClient } from 'pg';
import { matchingInboxRule, observeAvailability, type AvailabilityState, type InboxItem, type InboxSignal,
  type NotificationInbox } from './notification-inbox.ts';
import { type NotificationSettings } from './personal-notifications.ts';
import { activityTransaction } from './postgres-team-activity.ts';

type Tables = { signals: string; items: string; requests: string; membership: string; settings: string;
  deployment: string; app: string; environment: string; availability: string };

export function postgresNotificationInbox(pool: Pool, t: Tables): NotificationInbox & {
  publish(client: PoolClient, signal: InboxSignal): Promise<void>;
} {
  async function publish(client: PoolClient, signal: InboxSignal) {
    const inserted = await client.query(`INSERT INTO ${t.signals} (id, team_id, observed_at, document)
      VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING`, [signal.id, signal.teamId, signal.at, signal]);
    if (!inserted.rowCount) return;
    if ('resolves' in signal) await client.query(`UPDATE ${t.signals} SET resolved = true WHERE id = $1 AND team_id = $2
      AND document ->> 'appId' = $3 AND document ->> 'environment' = $4`, [signal.resolves, signal.teamId, signal.appId, signal.environment]);
    const { rows } = await client.query<{ person_id: string; settings: NotificationSettings | null }>(
      `SELECT m.person_id, p.settings FROM ${t.membership} m LEFT JOIN ${t.settings} p ON m.person_id = p.person_id
        WHERE m.team_id = $1`, [signal.teamId]);
    const recipients = rows.filter(({ settings }) => signal.kind === 'incident_opened' || Boolean(settings && matchingInboxRule(signal, settings)));
    if (recipients.length) await client.query(`INSERT INTO ${t.items} (person_id, signal_id)
      SELECT unnest($1::text[]), $2 ON CONFLICT DO NOTHING`, [recipients.map(({ person_id }) => person_id), signal.id]);
  }

  const visible = `SELECT s.document AS signal, s.resolved, COALESCE(i.is_read, false) AS read
      FROM ${t.signals} s JOIN ${t.membership} m ON m.team_id = s.team_id AND m.person_id = $1
      LEFT JOIN ${t.items} i ON i.signal_id = s.id AND i.person_id = m.person_id
      WHERE (i.person_id IS NOT NULL OR (NOT s.resolved AND s.document ->> 'kind' = 'incident_opened'))`;
  return {
    publish,
    async list(personId) { return (await pool.query<InboxItem>(visible + ' ORDER BY s.observed_at DESC, s.id DESC', [personId])).rows; },
    async availability({ teamId, appId, environment, personId }) {
      const { rows } = await pool.query<{ document: AvailabilityState }>(`SELECT a.document FROM ${t.availability} a
        JOIN ${t.membership} m ON m.team_id = a.team_id WHERE a.team_id = $1 AND a.app_id = $2 AND a.environment = $3 AND m.person_id = $4`,
      [teamId, appId, environment, personId]);
      return rows[0]?.document;
    },
    mark: (personId, signalId, key, read) => activityTransaction(pool, async (client) => {
      const result = await client.query<InboxItem>(visible + ' AND s.id = $2 FOR NO KEY UPDATE OF s, m', [personId, signalId]);
      const item = result.rows[0];
      if (!item) return { status: 'missing' };
      const values = [personId, signalId, key, read];
      const inserted = await client.query(`INSERT INTO ${t.requests} (person_id, signal_id, request_key, is_read)
        VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, values);
      if (inserted.rowCount) await client.query(`INSERT INTO ${t.items} (person_id, signal_id, is_read) VALUES ($1, $2, $3)
        ON CONFLICT (person_id, signal_id) DO UPDATE SET is_read = EXCLUDED.is_read`, [personId, signalId, read]);
      else {
        const prior = await client.query<{ is_read: boolean }>(`SELECT is_read FROM ${t.requests} WHERE person_id = $1 AND signal_id = $2 AND request_key = $3`, values.slice(0, 3));
        if (prior.rows[0]?.is_read !== read) return { status: 'conflict' };
      }
      return { status: 'marked', item: { ...item, read } };
    }),
    observe: (input) => activityTransaction(pool, async (client) => {
      const key = [input.teamId, input.appId, input.environment];
      const current = await client.query(`SELECT 1 FROM ${t.environment} e JOIN ${t.app} a ON a.id = e.app_id
        WHERE a.team_id = $1 AND e.app_id = $2 AND e.name = $3 AND a.document ->> 'kind' = $4
          AND $5 = (SELECT id::text FROM ${t.deployment} d WHERE d.team_id = $1 AND d.app_id = $2 AND d.environment = $3 AND d.state = 'succeeded'
            ORDER BY d.created_at DESC, d.id DESC LIMIT 1) FOR NO KEY UPDATE OF e`, [...key, input.platformKind, input.deploymentId]);
      if (!current.rowCount) return;
      const result = await client.query<{ document: AvailabilityState }>(`SELECT document FROM ${t.availability}
        WHERE team_id = $1 AND app_id = $2 AND environment = $3`, key);
      const next = observeAvailability(result.rows[0]?.document, input);
      if (!next) return;
      await client.query(`INSERT INTO ${t.availability} (team_id, app_id, environment, document) VALUES ($1, $2, $3, $4)
        ON CONFLICT (team_id, app_id, environment) DO UPDATE SET document = EXCLUDED.document`, [...key, next.state]);
      if (next.signal) await publish(client, next.signal);
    }),
  };
}
