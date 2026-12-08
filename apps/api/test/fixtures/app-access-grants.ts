import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { AppAccessGrantIntent, AppAccessGrantSchema } from '../../../../packages/contracts/src/app-access-authority.ts';

export function fixtureAppAccessGrants() {
  type Grant = z.infer<typeof AppAccessGrantSchema>;
  const grants = new Map<string, Grant>();
  const delivery = new Map<string, string>();
  return (intent: AppAccessGrantIntent) => {
    if (intent.action === 'invite') {
      if (intent.role !== 'member') return { error: 'invalid' };
      const existing = grants.get(intent.idempotencyKey);
      if (existing) return existing.address === intent.address ? { grant: existing } : { error: 'conflict' };
      const grant: Grant = { id: randomUUID(), address: intent.address, role: intent.role, status: 'pending', delivery: 'unknown',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
      grants.set(intent.idempotencyKey, grant);
      return { grant };
    }
    if (intent.action === 'list') return { items: [...grants.values()].filter(({ id }) => !intent.after || id > intent.after).slice(0, intent.limit) };
    const grant = [...grants.values()].find(({ id }) => id === intent.id);
    if (!grant) return { error: 'conflict' };
    if (intent.action === 'claim_delivery') {
      const claimed = !delivery.has(grant.id);
      if (claimed) { delivery.set(grant.id, intent.attempt); grant.delivery = 'queued'; }
      return { grant, claimed };
    }
    if (delivery.get(grant.id) !== intent.attempt) return { error: 'conflict' };
    grant.delivery = intent.delivery;
    return { grant };
  };
}
