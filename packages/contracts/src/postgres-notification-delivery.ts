import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { notificationBatchLimit, notificationLeaseUntil, type NotificationDelivery } from './notification-delivery.ts';
import { activityTransaction } from './postgres-team-activity.ts';

export function postgresNotificationDelivery(pool: Pool, items: string, people: string): NotificationDelivery {
  return {
    claim: (now) => activityTransaction(pool, async (client) => {
      // After an interrupted SMTP attempt, the relay may have accepted the message.
      await client.query(`UPDATE ${items} SET email_state = 'failed', email_lease = NULL, email_lease_until = NULL
        WHERE email_state = 'sending' AND email_lease_until <= $1`, [now]);
      const { rows: [person] } = await client.query<{ id: string }>(`SELECT p.id FROM ${people} p
        WHERE EXISTS (SELECT 1 FROM ${items} d WHERE d.person_id = p.id AND d.email_state = 'queued' AND d.email_due_at <= $1)
          AND NOT EXISTS (SELECT 1 FROM ${items} a WHERE a.person_id = p.id AND a.email_lease_until > $1)
        ORDER BY p.id LIMIT 1 FOR NO KEY UPDATE OF p SKIP LOCKED`, [now]);
      if (!person) return;
      const lease = randomUUID();
      const { rows } = await client.query<{ signal_id: string }>(`WITH due AS (
        SELECT signal_id FROM ${items} WHERE person_id = $1 AND email_state = 'queued' AND email_due_at <= $2
          AND (email_lease_until IS NULL OR email_lease_until <= $2)
        ORDER BY email_due_at, signal_id LIMIT $3 FOR NO KEY UPDATE
      ) UPDATE ${items} i SET email_lease = $4, email_lease_until = $5
        FROM due WHERE i.person_id = $1 AND i.signal_id = due.signal_id
        AND NOT EXISTS (SELECT 1 FROM ${items} active WHERE active.person_id = $1 AND active.email_lease_until > $2)
        RETURNING i.signal_id`, [person.id, now, notificationBatchLimit, lease, notificationLeaseUntil(now)]);
      if (rows.length) return { personId: person.id, lease, signalIds: rows.map(({ signal_id }) => signal_id) };
    }),
    async reschedule({ personId, lease, signalId }, change, now) {
      await pool.query(`UPDATE ${items} SET email_state = $4, email_due_at = $5, email_lease = NULL, email_lease_until = NULL
        WHERE person_id = $1 AND email_lease = $2 AND signal_id = $3 AND email_state = 'queued' AND email_lease_until > $6`,
      [personId, lease, signalId, change.state, change.state === 'queued' ? change.dueAt : null, now]);
    },
    async begin({ personId, lease, signalIds }, now) {
      if (!signalIds.length) return false;
      const result = await pool.query(`WITH claimed AS (
        SELECT signal_id FROM ${items} WHERE person_id = $1 AND email_lease = $2 AND signal_id = ANY($3::text[])
          AND email_state = 'queued' AND email_lease_until > $4 ORDER BY signal_id FOR NO KEY UPDATE
      ) UPDATE ${items} SET email_state = 'sending', email_due_at = NULL
        WHERE person_id = $1 AND signal_id IN (SELECT signal_id FROM claimed)
          AND (SELECT count(*) FROM claimed) = cardinality($3::text[])`, [personId, lease, signalIds, now]);
      return result.rowCount === signalIds.length;
    },
    async finish({ personId, lease, signalIds }, state) {
      await pool.query(`UPDATE ${items} SET email_state = $4, email_lease = NULL, email_lease_until = NULL
        WHERE person_id = $1 AND email_lease = $2 AND signal_id = ANY($3::text[]) AND email_state = 'sending'`,
      [personId, lease, signalIds, state]);
    },
  };
}
