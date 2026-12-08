import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import type { AppAccessGrantIntent, AppAccessGrantSchema } from '../../../../packages/contracts/src/app-access-authority.ts';

export function fixtureAppAccessGrants() {
  type Grant = z.infer<typeof AppAccessGrantSchema>;
  const grants = new Map<string, Grant>();
  const delivery = new Map<string, string>();
  const revisions = new Map<string, string>();
  const operations = new Map<string, string>();
  let hostingDeploymentId = 'fixture-hosting-deployment';
  let loseRevocation = false;
  let loseRead = false;
  let changes = 0;
  const find = (id: string) => [...grants.values()].find((grant) => grant.id === id);
  function reply(intent: AppAccessGrantIntent) {
    if (intent.action === 'invite') {
      if (intent.role !== 'member') return { error: 'invalid' };
      const existing = grants.get(intent.idempotencyKey);
      if (existing) return existing.address === intent.address ? { grant: existing } : { error: 'conflict' };
      const grant: Grant = { id: randomUUID(), address: intent.address, role: intent.role, status: 'pending', delivery: 'unknown',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
      grants.set(intent.idempotencyKey, grant);
      revisions.set(grant.id, randomUUID());
      return { grant };
    }
    if (intent.action === 'list') return { items: [...grants.values()].filter(({ id }) => !intent.after || id > intent.after).slice(0, intent.limit) };
    const grant = find(intent.id);
    if (!grant) return { error: 'not_found' };
    const observed = () => ({ grant, revision: revisions.get(grant.id), hostingDeploymentId, revocationId: operations.get(grant.id) });
    if (intent.action === 'inspect_grant') {
      if (loseRead) { loseRead = false; return; }
      return observed();
    }
    if (intent.action === 'revoke_grant') {
      if (operations.get(grant.id) === intent.operationId) return observed();
      if (grant.status === 'revoked' || revisions.get(grant.id) !== intent.revision || Date.parse(intent.approvedUntil) <= Date.now()) return { error: 'conflict' };
      grant.status = 'revoked';
      operations.set(grant.id, intent.operationId);
      revisions.set(grant.id, randomUUID());
      changes++;
      if (loseRevocation) { loseRevocation = false; loseRead = true; return; }
      return observed();
    }
    if (intent.action === 'claim_delivery') {
      const claimed = !delivery.has(grant.id);
      if (claimed) { delivery.set(grant.id, intent.attempt); grant.delivery = 'queued'; }
      return { grant, claimed };
    }
    if (delivery.get(grant.id) !== intent.attempt) return { error: 'conflict' };
    grant.delivery = intent.delivery;
    return { grant };
  }
  return Object.assign(reply, {
    host(id: string) { hostingDeploymentId = id; },
    active(id: string) { const grant = find(id); if (grant) { grant.status = 'active'; revisions.set(id, randomUUID()); } },
    loseNextRevocation() { loseRevocation = true; },
    changes: () => changes,
  });
}
