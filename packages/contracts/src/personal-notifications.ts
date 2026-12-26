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
export type PersonalRule = NotificationRuleInput & { id: string; revision: number; createdAt: string; effectiveAt?: string };
export type NotificationSettings = { email: boolean; revision: number; rules: PersonalRule[]; follows: string[]; followedAt?: Record<string, string> };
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

export function followedPublicationScopes(settings: NotificationSettings) {
  const rules = settings.rules.filter(({ source, event, paused }) => source.kind === 'marketplace_follow' && event === 'release_published' && !paused);
  return settings.follows.flatMap((listingId) => {
    const firstRule = rules.filter(({ source }) => source.kind === 'marketplace_follow' && (!source.listingId || source.listingId === listingId))
      .map(({ effectiveAt, createdAt }) => effectiveAt ?? createdAt).sort()[0];
    const followedAt = settings.followedAt?.[listingId];
    return !firstRule ? [] : [{ listingId, since: followedAt && followedAt > firstRule ? followedAt : firstRule }];
  });
}

export function publicationWindows(settings: Iterable<NotificationSettings>) {
  const oldest = new Map<string, string>();
  for (const row of settings) for (const { listingId, since } of followedPublicationScopes(row)) {
    const known = oldest.get(listingId);
    if (!known || since < known) oldest.set(listingId, since);
  }
  return [...oldest].map(([listingId, since]) => ({ listingId, since }));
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
    // Keep the opt-in time in the stored document without changing the settings response.
    const { emailEnabledAt, ...previous } = current as NotificationSettings & { emailEnabledAt?: string };
    const enabledAt = change.email ? (current.email ? emailEnabledAt : now) : undefined;
    const next = { ...previous, email: change.email, revision: current.revision + 1,
      ...(enabledAt ? { emailEnabledAt: enabledAt } : {}) };
    return { next, result: { kind: 'preference', email: next.email, revision: next.revision } };
  }
  if ('listingId' in change) {
    if (change.action === 'follow' && current.follows.includes(change.listingId)) return { result: { kind: 'empty' } };
    const follows = current.follows.filter((id) => id !== change.listingId);
    const followedAt = { ...current.followedAt };
    if (change.action === 'follow') {
      follows.push(change.listingId);
      Object.defineProperty(followedAt, change.listingId, { value: now, enumerable: true, configurable: true });
    } else delete followedAt[change.listingId];
    return { next: { ...current, follows, followedAt }, result: { kind: 'empty' } };
  }
  const existing = 'id' in change ? current.rules.find(({ id }) => id === change.id) : undefined;
  if ('id' in change && !existing) return { result: { kind: 'hidden' } };
  const rules = current.rules.filter(({ id }) => id !== existing?.id);
  if (change.action === 'remove') return { next: { ...current, rules }, result: { kind: 'empty' } };
  if (change.action === 'update' && change.revision !== notificationRevision(existing!.revision)) return { result: { kind: 'stale' } };
  const identity = hash(scope(change.input.source));
  if (rules.some((rule) => rule.event === change.input.event && hash(scope(rule.source)) === identity)) return { result: { kind: 'conflict' } };
  const effectiveAt = existing && !existing.paused && existing.event === change.input.event && hash(scope(existing.source)) === identity
    ? existing.effectiveAt ?? existing.createdAt : now;
  const rule = { ...change.input, id: existing?.id ?? newId, revision: (existing?.revision ?? 0) + 1,
    createdAt: existing?.createdAt ?? now, effectiveAt };
  return { next: { ...current, rules: [...rules, rule] }, result: { kind: 'rule', rule } };
}

export function memoryPersonalNotifications(): Pick<PersonalNotifications, 'read'> & {
  snapshots(): Iterable<[string, NotificationSettings]>;
  follows(personId: string): readonly string[];
  change(request: Request, wake?: (personId: string, now: string) => void): Promise<ChangeResult>;
} {
  const settings = new Map<string, NotificationSettings>();
  const requests = new Map<string, { intent: string; result: ChangeResult }>();
  return {
    snapshots: () => settings.entries(),
    follows: (personId) => settings.get(personId)?.follows.slice() ?? [],
    async read(personId) { return structuredClone(settings.get(personId) ?? defaultNotificationSettings()); },
    async change(request, wake) {
      const key = request.personId + ':' + request.key;
      const previous = requests.get(key);
      if (previous) return previous.intent === request.intent ? structuredClone(previous.result) : { kind: 'conflict' };
      const { next, result } = changeNotificationSettings(settings.get(request.personId) ?? defaultNotificationSettings(), request);
      if (next) {
        settings.set(request.personId, structuredClone(next));
        wake?.(request.personId, request.now);
      }
      requests.set(key, { intent: request.intent, result: structuredClone(result) });
      return result;
    },
  };
}
