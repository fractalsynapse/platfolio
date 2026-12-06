import { randomUUID } from 'node:crypto';
import { keycloakEmails, operatorEmailSource } from '@platfolio/accounts/email';
import { nextNotificationDigest } from '@platfolio/accounts/notification-schedule';
import { paginateById } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { notificationRequest, notificationRevision, type NotificationRuleInput, type NotificationSettingsChange,
  type PersonalRule } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import type { Operator } from './operator.ts';
import { bindProtectedOperation, type OperatorInput } from './protected-operation.ts';
import type { Groups } from './public-operations.ts';

type Types = components['schemas'];
type ReadListing = (input: Groups) => Promise<object | undefined>;
type Source = NotificationRuleInput['source'];
const managedEvent = new Set(['incident_opened', 'incident_resolved', 'deployment_failed', 'release_applied']);
const followedEvent = new Set(['release_published', 'proposal_delivered']);

function ruleView(rule: PersonalRule, enabled: boolean, emails: Types['EmailEntry'][] | undefined, now: Date): Types['NotificationRule'] {
  const { id, source, event, frequency, recipient, paused } = rule;
  const verified = emails?.some((entry) => entry.verified && (recipient.kind === 'primary' ? entry.primary : entry.id === recipient.emailId));
  const emailStatus = paused ? 'paused' : emails && !verified ? 'recipient_unverified' : enabled && verified ? 'ready' : 'disabled';
  return { id, source, event, frequency, recipient, paused, emailStatus,
    ...(emailStatus === 'ready' && frequency !== 'immediate' ? { nextDigestAt: nextNotificationDigest(frequency, now) } : {}) };
}

export function bindNotificationSettings(contract: ProductContract, context: KernelContext, config: { issuer: string; jwksUri?: string },
  readListing: ReadListing, request: typeof fetch, now = () => new Date()) {
  const { store } = context;
  const settings = store.personalNotifications;
  const emailDirectory = keycloakEmails(operatorEmailSource(config, request));
  async function addresses(operator: Operator) {
    if (operator.claims.issuer !== config.issuer || operator.claims.clientId !== 'platfolio-web') return;
    const result = await emailDirectory.addresses(operator.person.id, operator.credential).catch(() => undefined);
    return result && 'list' in result ? result.list : undefined;
  }
  async function listing(id: string): Promise<Types['Listing'] | undefined> {
    const value = await readListing({ path: { listingId: id }, query: {} }) as Types['Listing'] | undefined;
    return value?.id === id && value.status === 'published' ? value : undefined;
  }
  async function followed(ids: string[]) {
    const visible: Types['Listing'][] = [];
    for (let index = 0; index < ids.length; index += 10) {
      for (const value of await Promise.all(ids.slice(index, index + 10).map(listing))) if (value) visible.push(value);
    }
    return visible;
  }
  async function authorized(personId: string, source: Source, follows: string[]) {
    if (source.kind === 'marketplace_follow') {
      if (source.listingId) {
        if (!follows.includes(source.listingId)) return false;
        const published = await listing(source.listingId);
        return Boolean(published && (!source.publisherId || published.publisher.handle === source.publisherId));
      }
      if (!source.publisherId) return true;
      return (await followed(follows)).some(({ publisher }) => publisher.handle === source.publisherId);
    }
    if (!(await store.getTeamMember(source.teamId, personId)).ok) return false;
    if (!source.appId) return true;
    const app = await store.findAppDraft(source.teamId, { id: source.appId });
    if (!app) return false;
    return source.environment === undefined || (await store.listAppEnvironments(source.teamId, app.id)).some(({ name }) => name === source.environment);
  }
  const update = (input: OperatorInput, change: NotificationSettingsChange) =>
    settings.change(notificationRequest(input.operator.person.id, input.headers.get('Idempotency-Key')!, change, randomUUID(), now().toISOString()));
  const error = (kind: string) => kind === 'hidden' ? { status: 404 as const } : kind === 'stale'
    ? { status: 412 as const, reason: 'Reload your notification settings and try again' }
    : { status: 409 as const, reason: 'This request or a rule for the same event and source already exists' };
  const reader = (name: string, fn: Parameters<typeof bindProtectedOperation>[3]) => bindProtectedOperation(contract, context, name, fn);

  async function writeRule(input: OperatorInput, editing: boolean) {
    const rule = input.body as NotificationRuleInput;
    const personId = input.operator.person.id;
    const current = await settings.read(personId);
    const id = String(input.path.ruleId);
    if (editing && !current.rules.some((entry) => entry.id === id)) return { status: 404 } as const;
    if (!await authorized(personId, rule.source, current.follows)) return { status: 404 } as const;
    if (!(rule.source.kind === 'managed' ? managedEvent : followedEvent).has(rule.event)) {
      return { status: 422, reason: 'Choose an event that matches the source' } as const;
    }
    const emails = await addresses(input.operator);
    const recipient = rule.recipient;
    const previous = current.rules.find((entry) => entry.id === id)?.recipient;
    const recipientChanged = !editing || previous?.kind !== 'selected' || recipient.kind !== 'selected' || previous.emailId !== recipient.emailId;
    if (recipient.kind === 'selected' && recipientChanged) {
      if (!emails) return { status: 503, reason: 'Platfolio couldn’t check your verified email addresses' } as const;
      if (!emails.some(({ id, verified }) => id === recipient.emailId && verified)) {
        return { status: 422, reason: 'Choose a verified email address', code: 'verification_required' } as const;
      }
    }
    const result = await update(input, editing ? { action: 'update', id, input: rule, revision: input.headers.get('If-Match')! }
      : { action: 'create', input: rule });
    if (result.kind !== 'rule') return error(result.kind);
    const body = ruleView(result.rule, current.email, emails, now());
    return editing ? { status: 200, body } as const
      : { status: 201, body, location: contract.base + '/account/notification-rules/' + result.rule.id } as const;
  }

  return [
    reader('getNotificationPreferences', async ({ operator }) => {
      const { email, revision } = await settings.read(operator.person.id);
      return { status: 200, body: { email }, etag: notificationRevision(revision) };
    }),
    reader('setNotificationPreferences', async (input) => {
      const { email } = input.body as Types['NotificationPreference'];
      const result = await update(input, { action: 'preference', email, revision: input.headers.get('If-Match')! });
      return result.kind === 'preference' ? { status: 200, body: { email: result.email } } : error(result.kind);
    }),
    reader('listNotificationRules', async ({ operator, query }) => {
      const current = await settings.read(operator.person.id);
      const emails = await addresses(operator);
      const visible: Types['NotificationRule'][] = [];
      for (const rule of current.rules) {
        if (await authorized(operator.person.id, rule.source, current.follows)) visible.push(ruleView(rule, current.email, emails, now()));
      }
      return { status: 200, body: paginateById(visible, Number(query.limit ?? 30), typeof query.cursor === 'string' ? query.cursor : undefined,
        ['notification-rules', operator.person.id]) };
    }),
    reader('getNotificationRule', async ({ operator, path }) => {
      const current = await settings.read(operator.person.id);
      const rule = current.rules.find(({ id }) => id === path.ruleId);
      if (!rule || !await authorized(operator.person.id, rule.source, current.follows)) return { status: 404 };
      return { status: 200, body: ruleView(rule, current.email, await addresses(operator), now()), etag: notificationRevision(rule.revision) };
    }),
    reader('createNotificationRule', (input) => writeRule(input, false)),
    reader('updateNotificationRule', (input) => writeRule(input, true)),
    reader('removeNotificationRule', async (input) => {
      const result = await update(input, { action: 'remove', id: String(input.path.ruleId) });
      return result.kind === 'empty' ? { status: 204 } : error(result.kind);
    }),
    reader('listPlatformFollows', async ({ operator, query }) => {
      const current = await settings.read(operator.person.id);
      return { status: 200, body: paginateById(await followed(current.follows), Number(query.limit ?? 30),
        typeof query.cursor === 'string' ? query.cursor : undefined, ['platform-follows', operator.person.id]) };
    }),
    reader('followPlatform', async (input) => {
      const listingId = String(input.path.listingId);
      if (!await listing(listingId)) return { status: 404 };
      const result = await update(input, { action: 'follow', listingId });
      return result.kind === 'empty' ? { status: 204 } : error(result.kind);
    }),
    reader('unfollowPlatform', async (input) => {
      const result = await update(input, { action: 'unfollow', listingId: String(input.path.listingId) });
      return result.kind === 'empty' ? { status: 204 } : error(result.kind);
    }),
  ];
}
