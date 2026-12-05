import type { components } from '@platfolio/api-contract/product-types';
import type { productClient } from '../../server/product.ts';

type Connection = components['schemas']['Connection'];
export const connectionLabels = { pending: 'Pending', verified: 'Verified', expired: 'Expired', revoked: 'Revoked',
  failed: 'Unavailable' } satisfies Record<Connection['status'], string>;

const disconnectedProviderNames = new Map([
  ['disconnect_railway', 'Railway'],
  ['disconnect_github', 'GitHub'],
  ['disconnect_marketplace', 'Marketplace'],
]);
export const connectionChangeName = (action: string) => disconnectedProviderNames.get(action);

export async function readConnections(client: ReturnType<typeof productClient>, teamId: string) {
  const connections: Connection[] = [];
  let cursor: string | undefined;
  do {
    const response = await client.GET('/teams/{teamId}/connections', { params: { path: { teamId },
      query: { limit: 100, ...(cursor ? { cursor } : {}) } } }).catch(() => null);
    if (!response?.data || response.data.nextCursor && response.data.nextCursor === cursor) return;
    connections.push(...response.data.items);
    cursor = response.data.nextCursor;
  } while (cursor);
  return connections;
}
