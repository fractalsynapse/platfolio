import { randomUUID } from 'node:crypto';
import { notificationBatchLimit, notificationLeaseUntil, type NotificationDelivery, type NotificationEmailState } from './notification-delivery.ts';

type Entry = {
  personId: string; signalId: string; dueAt: string; state: NotificationEmailState | 'sending';
  claim?: { lease: string; until: string };
};

export function memoryNotificationDelivery() {
  const rows = new Map<string, Entry>();
  const key = (personId: string, signalId: string) => JSON.stringify([personId, signalId]);
  const delivery: NotificationDelivery = {
    async claim(now) {
      for (const row of rows.values()) if (row.claim && row.claim.until <= now) {
        if (row.state === 'sending') row.state = 'failed';
        delete row.claim;
      }
      const busy = new Set([...rows.values()].filter(({ claim }) => claim).map(({ personId }) => personId));
      const due = [...rows.values()].filter((row) => row.state === 'queued' && row.dueAt <= now && !busy.has(row.personId))
        .sort((a, b) => a.personId.localeCompare(b.personId) || a.dueAt.localeCompare(b.dueAt) || a.signalId.localeCompare(b.signalId));
      const personId = due[0]?.personId;
      if (!personId) return;
      const lease = randomUUID();
      const limit = due.filter((row) => row.personId === personId).slice(0, notificationBatchLimit);
      for (const row of limit) row.claim = { lease, until: notificationLeaseUntil(now) };
      return { personId, lease, signalIds: limit.map(({ signalId }) => signalId) };
    },
    async reschedule({ personId, lease, signalId }, change, now) {
      const row = rows.get(key(personId, signalId));
      if (row?.state !== 'queued' || row.claim?.lease !== lease || row.claim.until <= now) return;
      row.state = change.state;
      if (change.state === 'queued') row.dueAt = change.dueAt;
      delete row.claim;
    },
    async begin({ personId, lease, signalIds }, now) {
      const selected = signalIds.map((signalId) => rows.get(key(personId, signalId)));
      if (!selected.length || !selected.every((row) => row?.state === 'queued' && row.claim?.lease === lease && row.claim.until > now)) return false;
      for (const row of selected) row!.state = 'sending';
      return true;
    },
    async finish({ personId, lease, signalIds }, state) {
      for (const signalId of signalIds) {
        const row = rows.get(key(personId, signalId));
        if (row?.state !== 'sending' || row.claim?.lease !== lease) continue;
        row.state = state;
        delete row.claim;
      }
    },
  };
  return {
    delivery,
    enqueue(personId: string, signalId: string, dueAt: string) {
      rows.set(key(personId, signalId), { personId, signalId, dueAt, state: 'queued' });
    },
    state(personId: string, signalId: string): NotificationEmailState {
      const state = rows.get(key(personId, signalId))?.state;
      return state === 'sending' ? 'queued' : state ?? 'disabled';
    },
    wake(personId: string, now: string) {
      for (const row of rows.values()) if (row.personId === personId && row.state === 'queued') {
        if (row.dueAt > now) row.dueAt = now;
        delete row.claim;
      }
    },
    clear() { rows.clear(); },
  };
}
