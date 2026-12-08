import { InvalidCursor, scopedCursor } from '@platfolio/api-contract';
import type { components } from '@platfolio/api-contract/product-types';
import type { productClient } from './product.ts';

type Event = components['schemas']['Event'];

export async function readActivityPage(client: ReturnType<typeof productClient>, teamId: string,
  filters: { type?: string; appId?: string; environment?: string }, initial?: string) {
  const items: Event[] = [];
  const seen = new Set<string>();
  const pageCursor = scopedCursor(['activity-page', teamId, filters.type, filters.appId, filters.environment]);
  let cursor: string | undefined;
  try {
    if (initial) cursor = pageCursor.decode(initial);
  } catch (error) {
    if (error instanceof InvalidCursor) return { status: 400 } as const;
    throw error;
  }
  // Read bounded windows with the approved activity query. The cursor never skips an unexamined event.
  for (let page = 0; page < 8 && items.length < 30; page++) {
    const result = await client.GET('/teams/{teamId}/activity', { params: { path: { teamId }, query: { limit: 30 - items.length,
      ...(cursor ? { cursor } : {}), ...(filters.type ? { type: filters.type } : {}) } } }).catch(() => null);
    if (!result?.data) return { status: result?.response.status ?? 503 } as const;
    items.push(...result.data.items.filter(({ target }) => (!filters.appId || target.appId === filters.appId) &&
      (!filters.environment || target.environment === filters.environment)));
    cursor = result.data.nextCursor;
    if (!cursor) break;
    if (seen.has(cursor)) return { status: 503 } as const;
    seen.add(cursor);
  }
  return { status: 200, items, ...(cursor ? { nextCursor: pageCursor.encode(cursor) } : {}) } as const;
}
