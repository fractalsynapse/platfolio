import type { components } from '@platfolio/api-contract/product-types';
import { eventLabels, inboxHref } from '../features/notifications/options.ts';
import { readProductCollection } from './collection.ts';
import type { productClient } from './product.ts';
import { redirect, safeDestination } from './session.ts';

type SDK = ReturnType<typeof productClient>;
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

export function readCriticalNotifications(client: SDK) {
  return readProductCollection((cursor) => client.GET('/account/notifications', {
    params: { query: { view: 'critical', limit: 100, ...(cursor ? { cursor } : {}) } },
  }));
}

export async function submitInboxAction(client: SDK, form: FormData, back: string, siteOrigin: string) {
  const notificationId = String(form.get('id') ?? '');
  const key = String(form.get('request') ?? '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/.test(notificationId) || !/^[a-f\d-]{36}$/.test(key)) return;
  const action = form.get('action');
  if (action !== 'open' && action !== 'read' && action !== 'unread') return;
  const result = await client.PUT('/account/notifications/{notificationId}', { params: { path: { notificationId }, header: { 'Idempotency-Key': key } },
    body: { read: action !== 'unread' } }).catch(() => undefined);
  if (!result?.data) return;
  if (action !== 'open') return redirect(back);
  const href = result.data.event.link?.href;
  const target = href && URL.parse(href);
  if (!target || target.origin !== siteOrigin) return redirect(back);
  const path = safeDestination(target.pathname + target.search, '');
  if (!path) return redirect(back);
  target.searchParams.set('from', back);
  return redirect(target.pathname + target.search);
}
