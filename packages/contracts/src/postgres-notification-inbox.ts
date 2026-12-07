import type { Pool, PoolClient } from 'pg';
import { marketplaceInboxSignal, matchingInboxRule, observeAvailability, workspaceInboxSignal, type AvailabilityState, type InboxItem, type InboxSignal,
  type NotificationInbox } from './notification-inbox.ts';
import { publicationWindows, type NotificationSettings } from './personal-notifications.ts';
import { InstallationJournalSchema, type InstallationJournal } from './installation-journal.ts';
import { notificationEmailDue } from './notification-delivery.ts';
import { postgresNotificationDelivery } from './postgres-notification-delivery.ts';
import { activityTransaction } from './postgres-team-activity.ts';

type Tables = { signals: string; items: string; requests: string; membership: string; settings: string;
  deployment: string; app: string; environment: string; availability: string; journals: string; people: string };

export function postgresNotificationInbox(pool: Pool, t: Tables): NotificationInbox & {
  publish(client: PoolClient, signal: InboxSignal): Promise<void>;
  workspace(client: PoolClient, row: InstallationJournal, now: string): Promise<void>;
} {
  async function publish(client: PoolClient, signal: InboxSignal) {
    const inserted = await client.query(`INSERT INTO ${t.signals} (id, team_id, observed_at, document)
      VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING`, [signal.id, 'teamId' in signal ? signal.teamId : null, signal.at, signal]);
    if (!inserted.rowCount) return;
    if ('resolves' in signal) await client.query(`UPDATE ${t.signals} SET resolved = true WHERE id = $1 AND team_id = $2
      AND document ->> 'appId' = $3 AND document ->> 'environment' = $4`, [signal.resolves, signal.teamId, signal.appId, signal.environment]);
    type Recipient = { person_id: string; settings: NotificationSettings | null };
    const { rows } = 'listingId' in signal ? await client.query<Recipient>(
      `SELECT person_id, settings FROM ${t.settings} WHERE (settings -> 'follows') ? $1`, [signal.listingId]) : await client.query<Recipient>(
      `SELECT m.person_id, p.settings FROM ${t.membership} m LEFT JOIN ${t.settings} p ON m.person_id = p.person_id
        WHERE m.team_id = $1`, [signal.teamId]);
    const recipients = rows.flatMap(({ person_id, settings }) => {
      const rule = settings ? matchingInboxRule(signal, settings) : undefined;
      if (signal.kind !== 'incident_opened' && !rule) return [];
      return [{ person_id, due: notificationEmailDue(signal, settings, rule) ?? null }];
    });
    if (recipients.length) await client.query(`INSERT INTO ${t.items} (person_id, signal_id, email_state, email_due_at)
      SELECT person_id, $2, CASE WHEN due IS NULL THEN 'disabled' ELSE 'queued' END, due
      FROM jsonb_to_recordset($1::jsonb) AS r(person_id text, due timestamptz) ON CONFLICT DO NOTHING`, [JSON.stringify(recipients), signal.id]);
  }

  async function workspace(client: PoolClient, row: InstallationJournal, now: string) {
    if (row.removedAt || row.state === 'ready') {
      await client.query(`UPDATE ${t.signals} SET resolved = true WHERE team_id = $1 AND NOT resolved AND document ->> 'spokeId' = $2`, [row.teamId, row.id]);
      return;
    }
    const signal = workspaceInboxSignal(row, now);
    if (signal) await publish(client, signal);
  }

  const visible = (lock = false) => `SELECT s.document AS signal, s.resolved, COALESCE(i.is_read, false) AS read,
      CASE i.email_state WHEN 'sending' THEN 'queued' ELSE COALESCE(i.email_state, 'disabled') END AS "emailState"
      FROM ${t.signals} s LEFT JOIN ${t.items} i ON i.signal_id = s.id AND i.person_id = $1
      WHERE ((s.team_id IS NULL AND i.person_id IS NOT NULL) OR
        (EXISTS (SELECT 1 FROM ${t.membership} m WHERE m.team_id = s.team_id AND m.person_id = $1${lock ? ' FOR NO KEY UPDATE' : ''})
          AND (i.person_id IS NOT NULL OR (NOT s.resolved AND s.document ->> 'kind' = 'incident_opened'))))`;
  return {
    publish, workspace, delivery: postgresNotificationDelivery(pool, t.items, t.people),
    async list(personId) { return (await pool.query<InboxItem>(visible() + ' ORDER BY s.observed_at DESC, s.id DESC', [personId])).rows; },
    async get(personId, id) { return (await pool.query<InboxItem>(visible() + ' AND s.id = $2', [personId, id])).rows[0]; },
    publishRelease: (record) => activityTransaction(pool, (client) => publish(client, marketplaceInboxSignal(record))),
    async followedPublications() {
      const { rows } = await pool.query<{ settings: NotificationSettings }>(`SELECT settings FROM ${t.settings}
        WHERE jsonb_array_length(settings -> 'follows') > 0`);
      return publicationWindows(rows.map(({ settings }) => settings));
    },
    refreshWorkspaceAlerts: (personId, now) => activityTransaction(pool, async (client) => {
      const { rows } = await client.query<{ document: unknown }>(`SELECT j.document FROM ${t.journals} j
        JOIN ${t.membership} m ON m.team_id = j.team_id AND m.person_id = $1
        WHERE j.document ->> 'packageReleaseId' IS NOT NULL AND j.document ->> 'removedAt' IS NULL
          AND (j.document ->> 'state' = 'failed' OR (j.document ->> 'state' = 'running' AND (j.document ->> 'leaseUntil')::timestamptz <= $2::timestamptz))
        ORDER BY j.id FOR NO KEY UPDATE OF j`, [personId, now]);
      for (const { document } of rows) await workspace(client, InstallationJournalSchema.parse(document), now);
    }),
    async availability({ teamId, appId, environment, personId }) {
      const { rows } = await pool.query<{ document: AvailabilityState }>(`SELECT a.document FROM ${t.availability} a
        JOIN ${t.membership} m ON m.team_id = a.team_id WHERE a.team_id = $1 AND a.app_id = $2 AND a.environment = $3 AND m.person_id = $4`,
      [teamId, appId, environment, personId]);
      return rows[0]?.document;
    },
    mark: (personId, signalId, key, read) => activityTransaction(pool, async (client) => {
      const result = await client.query<InboxItem>(visible(true) + ' AND s.id = $2 FOR NO KEY UPDATE OF s', [personId, signalId]);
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
