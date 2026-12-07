import type { Pool, PoolClient } from 'pg';
import { changeNotificationSettings, defaultNotificationSettings, type NotificationSettings, type PersonalNotifications } from './personal-notifications.ts';

type Result = Awaited<ReturnType<PersonalNotifications['change']>>;
type Tables = { people: string; settings: string; requests: string; inboxItems: string; profiles: string };

export function postgresPersonalNotifications(pool: Pool, tables: Tables): PersonalNotifications {
  async function read(query: Pool | PoolClient, personId: string) {
    const { rows } = await query.query<{ settings: NotificationSettings }>(`SELECT settings FROM ${tables.settings} WHERE person_id = $1`, [personId]);
    return rows[0]?.settings ?? defaultNotificationSettings();
  }
  return {
    read: (personId) => read(pool, personId),
    async change(request) {
      const client = await pool.connect();
      const { personId, key, intent } = request;
      try {
        await client.query('BEGIN');
        const locked = await client.query(`SELECT 1 FROM ${tables.people} WHERE id = $1 FOR NO KEY UPDATE`, [personId]);
        const { rows } = await client.query<{ intent: string; result: Result }>(
          `SELECT intent, result FROM ${tables.requests} WHERE person_id = $1 AND request_key = $2`, [personId, key]);
        const previous = rows[0];
        let reply: Result = { kind: 'hidden' };
        if (previous) reply = previous.intent === intent ? previous.result : { kind: 'conflict' };
        else if (locked.rowCount) {
          const { next, result } = changeNotificationSettings(await read(client, personId), request);
          if (next) {
            await client.query(`INSERT INTO ${tables.settings} (person_id, settings) VALUES ($1, $2)
              ON CONFLICT (person_id) DO UPDATE SET settings = EXCLUDED.settings`, [personId, next]);
            if (request.change.action === 'unfollow') await client.query(`UPDATE ${tables.profiles}
              SET profile = jsonb_set(profile, '{sharedFollowIds}', (profile->'sharedFollowIds') - $2::text),
                revision = revision + 1 WHERE person_id = $1 AND (profile->'sharedFollowIds') ? $2`,
            [personId, request.change.listingId]);
            // Changing the recipient or cadence also invalidates any plans a dispatcher has not started.
            await client.query(`UPDATE ${tables.inboxItems}
              SET email_due_at = LEAST(email_due_at, $2), email_lease = NULL, email_lease_until = NULL
              WHERE person_id = $1 AND email_state = 'queued'`, [personId, request.now]);
          }
          await client.query(`INSERT INTO ${tables.requests} (person_id, request_key, intent, result)
            VALUES ($1, $2, $3, $4)`, [personId, key, intent, result]);
          reply = result;
        }
        await client.query('COMMIT');
        return reply;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
