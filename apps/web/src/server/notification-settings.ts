import type { components } from '@platfolio/api-contract/product-types';
import { readProductCollection } from './collection.ts';
import type { productClient } from './product.ts';

type SDK = ReturnType<typeof productClient>;
type Rule = components['schemas']['NotificationRuleWrite'];
const value = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

export function readPlatformFollows(client: SDK) {
  return readProductCollection((cursor) => client.GET('/account/platform-follows', {
    params: { query: { limit: 100, ...(cursor ? { cursor } : {}) } },
  }));
}

export async function applyPlatformFollow(client: SDK, request: Request, listingId: string) {
  const form = await request.formData().catch(() => null);
  const action = form?.get('action');
  const params = { path: { listingId }, header: { 'Idempotency-Key': String(form?.get('request') ?? '') } };
  if (action === 'follow') return client.PUT('/account/platform-follows/{listingId}', { params });
  if (action === 'unfollow') return client.DELETE('/account/platform-follows/{listingId}', { params });
}

export function ruleInput(form: FormData): Rule {
  const platform = value(form, 'platform');
  const kind = value(form, 'kind') as components['schemas']['PlatformKind'] | '';
  const recipient = value(form, 'recipient');
  const environment = value(form, 'environment');
  const publisherId = value(form, 'publisher');
  const source: Rule['source'] = value(form, 'source') === 'managed'
    ? { kind: 'managed', teamId: value(form, 'team'), ...(platform ? { appId: platform, ...(environment ? { environment } : {}) }
      : kind ? { platformKind: kind } : {}) }
    : { kind: 'marketplace_follow', ...(publisherId ? { publisherId } : {}),
      ...(platform ? { listingId: platform } : kind ? { platformKind: kind } : {}) };
  return { source, recipient: recipient ? { kind: 'selected', emailId: recipient } : { kind: 'primary' },
    event: value(form, 'event') as Rule['event'], frequency: value(form, 'frequency') as Rule['frequency'], paused: value(form, 'paused') === '1' };
}

export async function applyNotificationForm(client: SDK, form: FormData) {
  const id = value(form, 'id');
  const path = { ruleId: id };
  const header = { 'Idempotency-Key': value(form, 'request') };
  const revision = value(form, 'revision');
  const action = value(form, 'action');
  if (action === 'email') return client.PUT('/account/notification-preferences', {
    params: { header: { ...header, 'If-Match': revision } }, body: { email: form.has('email') },
  });
  if (action === 'remove') return client.DELETE('/account/notification-rules/{ruleId}', { params: { path, header } });
  if (action === 'save') {
    const body = ruleInput(form);
    return id ? client.PUT('/account/notification-rules/{ruleId}', { params: { path, header: { ...header, 'If-Match': revision } }, body })
      : client.POST('/account/notification-rules', { params: { header }, body });
  }
  if (action === 'pause') {
    const current = await client.GET('/account/notification-rules/{ruleId}', { params: { path } });
    const etag = current.response.headers.get('ETag');
    if (!current.data || !etag) return current;
    const { source, event, frequency, recipient, paused } = current.data;
    const desired = value(form, 'paused') === '1';
    if (paused === desired) return current;
    return client.PUT('/account/notification-rules/{ruleId}', { params: { path, header: { ...header, 'If-Match': etag } },
      body: { source, event, frequency, recipient, paused: desired } });
  }
}
