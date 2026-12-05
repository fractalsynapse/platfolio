import { createHash, randomUUID } from 'node:crypto';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { ReviewOwner } from './connection-reviews.ts';

export async function beginWorkspaceMarketplaceConnection({ store }: KernelContext, owner: ReviewOwner,
  input: components['schemas']['ConnectionCreate'], requestKey: string) {
  if (input.continuation !== 'marketplace-setup' || !input.resource) {
    return { status: 422, reason: 'Start marketplace authorization from the private workspace on the hub.' } as const;
  }
  const rows = await store.readTeamSpokeJournals(owner.teamId, owner.personId);
  const row = rows?.find((item) => item.id === input.resource);
  const production = row?.environments.find(({ name }) => name === 'production');
  const site = production && URL.parse(production.origin);
  if (!row?.projectId || !row.packageReleaseId || row.removedAt || row.state !== 'ready' ||
      !site || site.origin !== production?.origin || site.protocol !== 'https:') return { status: 404 } as const;

  const now = Date.now();
  const authorized = await store.reserveMarketplaceReauthorization({
    id: randomUUID(), installationId: row.projectId, teamId: row.teamId, actorId: owner.personId,
    requestKey: createHash('sha256').update(requestKey).digest('hex'), now: new Date(now).toISOString(),
    expiresAt: new Date(now + 10 * 60_000).toISOString(),
  });
  if (!authorized) return { status: 409, reason: 'A disconnected marketplace link is required. An open authorization can be reused from its original action.' } as const;
  const href = new URL('/dashboard/setup', site);
  href.searchParams.set('enrollmentIntentId', authorized.id);
  return { status: 200, body: { ...authorized, href: href.href } } as const;
}
