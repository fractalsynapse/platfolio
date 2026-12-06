import { createHash } from 'node:crypto';

export const notificationKinds = ['incident_opened', 'incident_resolved', 'deployment_failed', 'release_applied',
  'release_published', 'proposal_delivered'] as const;
export type NotificationKind = typeof notificationKinds[number];
type PlatformKind = 'starter_template' | 'shared_service' | 'hosted_application';
export type NotificationSource =
  | { kind: 'managed'; teamId: string; platformKind?: PlatformKind; appId?: string; environment?: string }
  | { kind: 'marketplace_follow'; publisherId?: string; platformKind?: PlatformKind; listingId?: string };
export type NotificationRuleInput = {
  source: NotificationSource;
  event: NotificationKind;
  frequency: 'immediate' | 'daily' | 'weekly';
  recipient: { kind: 'primary' } | { kind: 'selected'; emailId: string };
  paused: boolean;
};
export type PersonalRule = NotificationRuleInput & { id: string; revision: number; createdAt: string };
export type NotificationSettings = { email: boolean; revision: number; rules: PersonalRule[]; follows: string[] };
export type NotificationSettingsChange =
  | { action: 'preference'; email: boolean; revision: string }
  | { action: 'create'; input: NotificationRuleInput }
  | { action: 'update'; id: string; input: NotificationRuleInput; revision: string }
  | { action: 'remove'; id: string }
  | { action: 'follow' | 'unfollow'; listingId: string };
type ChangeResult =
  | { kind: 'preference'; email: boolean; revision: number }
  | { kind: 'rule'; rule: PersonalRule }
  | { kind: 'empty' }
  | { kind: 'conflict' | 'stale' | 'hidden' };
type Request = { key: string; intent: string; personId: string; change: NotificationSettingsChange; newId: string; now: string };
export interface PersonalNotifications {
  read(personId: string): Promise<NotificationSettings>;
  change(request: Request): Promise<ChangeResult>;
}

export const defaultNotificationSettings = (): NotificationSettings => ({ email: false, revision: 0, rules: [], follows: [] });
export const notificationRevision = (revision: number) => '"' + revision + '"';
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const scope = (source: NotificationSource) => source.kind === 'managed'
  ? [source.kind, source.teamId, source.platformKind, source.appId, source.environment]
  : [source.kind, source.publisherId, source.platformKind, source.listingId];

export function notificationRequest(personId: string, requestKey: string, change: NotificationSettingsChange, newId: string, now: string): Request {
  const identity = change.action === 'follow' || change.action === 'unfollow' ? change.listingId : 'id' in change ? change.id : null;
  const key = hash([change.action, identity, requestKey]);
  const intent = 'input' in change ? hash([scope(change.input.source), change.input.event, change.input.frequency,
    change.input.recipient.kind, change.input.recipient.kind === 'selected' ? change.input.recipient.emailId : null,
    change.input.paused, 'revision' in change ? change.revision : null]) : hash(change);
  return { key, intent, personId, change, newId, now };
}

export function changeNotificationSettings(current: NotificationSettings, { change, newId, now }: Request): { result: ChangeResult; next?: NotificationSettings } {
  if (change.action === 'preference') {
    if (change.revision !== notificationRevision(current.revision)) return { result: { kind: 'stale' } };
    const next = { ...current, email: change.email, revision: current.revision + 1 };
    return { next, result: { kind: 'preference', email: next.email, revision: next.revision } };
  }
  if ('listingId' in change) {
    const follows = current.follows.filter((id) => id !== change.listingId);
    if (change.action === 'follow') follows.push(change.listingId);
    return { next: { ...current, follows }, result: { kind: 'empty' } };
  }
  const existing = 'id' in change ? current.rules.find(({ id }) => id === change.id) : undefined;
  if ('id' in change && !existing) return { result: { kind: 'hidden' } };
  const rules = current.rules.filter(({ id }) => id !== existing?.id);
  if (change.action === 'remove') return { next: { ...current, rules }, result: { kind: 'empty' } };
  if (change.action === 'update' && change.revision !== notificationRevision(existing!.revision)) return { result: { kind: 'stale' } };
  const identity = hash(scope(change.input.source));
  if (rules.some((rule) => rule.event === change.input.event && hash(scope(rule.source)) === identity)) return { result: { kind: 'conflict' } };
  const rule = { ...change.input, id: existing?.id ?? newId, revision: (existing?.revision ?? 0) + 1, createdAt: existing?.createdAt ?? now };
  return { next: { ...current, rules: [...rules, rule] }, result: { kind: 'rule', rule } };
}

export function memoryPersonalNotifications(): PersonalNotifications {
  const settings = new Map<string, NotificationSettings>();
  const requests = new Map<string, { intent: string; result: ChangeResult }>();
  return {
    async read(personId) { return structuredClone(settings.get(personId) ?? defaultNotificationSettings()); },
    async change(request) {
      const key = request.personId + ':' + request.key;
      const previous = requests.get(key);
      if (previous) return previous.intent === request.intent ? structuredClone(previous.result) : { kind: 'conflict' };
      const { next, result } = changeNotificationSettings(settings.get(request.personId) ?? defaultNotificationSettings(), request);
      if (next) settings.set(request.personId, structuredClone(next));
      requests.set(key, { intent: request.intent, result: structuredClone(result) });
      return result;
    },
  };
}
