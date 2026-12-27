import type { components } from '@platfolio/api-contract/product-types';
import { eventLabels, inboxHref } from '@platfolio/ui/regions/options.ts';

type Event = components['schemas']['NotificationEventKind'];
type Filters = { view: 'all' | 'unread'; event?: Event; cursor?: string };

export function inboxFilters(params: URLSearchParams): Filters {
  const view = params.get('view') === 'unread' ? 'unread' : 'all';
  const event = params.get('event');
  const cursor = params.get('cursor');
  return { view, ...(event && Object.hasOwn(eventLabels, event) ? { event: event as Event } : {}),
    ...(cursor && cursor.length <= 512 ? { cursor } : {}) };
}

export function filteredInbox({ view, event, cursor }: Filters) {
  const params = new URLSearchParams();
  if (view === 'unread') params.set('view', view);
  if (event) params.set('event', event);
  if (cursor) params.set('cursor', cursor);
  return inboxHref + (params.size ? '?' + params : '');
}
