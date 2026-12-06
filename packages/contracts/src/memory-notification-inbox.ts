import { matchingInboxRule, observeAvailability, type AvailabilityState, type InboxItem, type InboxSignal,
  type NotificationInbox } from './notification-inbox.ts';
import type { PersonalNotifications } from './personal-notifications.ts';
import type { Store } from './persistence.ts';

export function memoryNotificationInbox(store: Pick<Store, 'getTeamMember' | 'listTeamMembers' | 'latestAppDeployment' | 'findAppDraft'>,
  settings: PersonalNotifications): NotificationInbox & { publish(signal: InboxSignal): Promise<void>; clear(): void } {
  const signals = new Map<string, Omit<InboxItem, 'read'>>();
  const receipts = new Map<string, Map<string, boolean>>();
  const requests = new Map<string, boolean>();
  const observations = new Map<string, AvailabilityState>();
  const scopeKey = ({ teamId, appId, environment }: Pick<InboxSignal, 'teamId' | 'appId' | 'environment'>) => JSON.stringify([teamId, appId, environment]);
  async function present(person: string, id: string): Promise<InboxItem | undefined> {
    const entry = signals.get(id);
    if (!entry || !(await store.getTeamMember(entry.signal.teamId, person)).ok) return;
    const read = receipts.get(id)?.get(person);
    if (read === undefined && (entry.signal.kind !== 'incident_opened' || entry.resolved)) return;
    return { ...entry, read: read ?? false };
  }
  async function publish(signal: InboxSignal) {
    if (signals.has(signal.id)) return;
    const members = await store.listTeamMembers(signal.teamId);
    const audience = await Promise.all(members.map(async ({ personId }) => [personId,
      signal.kind === 'incident_opened' || Boolean(matchingInboxRule(signal, await settings.read(personId)))] as const));
    if (signals.has(signal.id)) return;
    signals.set(signal.id, { signal, resolved: false });
    receipts.set(signal.id, new Map(audience.filter(([, include]) => include).map(([personId]) => [personId, false])));
    const opened = 'resolves' in signal ? signals.get(signal.resolves) : undefined;
    if (opened) opened.resolved = true;
  }
  return {
    publish,
    clear() { signals.clear(); receipts.clear(); requests.clear(); observations.clear(); },
    async availability(scope) {
      if ((await store.getTeamMember(scope.teamId, scope.personId)).ok) return structuredClone(observations.get(scopeKey(scope)));
    },
    async list(personId) {
      const rows = await Promise.all([...signals.keys()].map((id) => present(personId, id)));
      return rows.filter((item) => item !== undefined).map((item) => structuredClone(item));
    },
    async mark(personId, id, key, read) {
      const row = await present(personId, id);
      if (!row) return { status: 'missing' };
      const request = `${personId}\0${id}\0${key}`;
      const prior = requests.get(request);
      if (prior !== undefined && prior !== read) return { status: 'conflict' };
      if (prior === undefined) {
        receipts.get(id)!.set(personId, read);
        requests.set(request, read);
      }
      return { status: 'marked', item: { ...structuredClone(row), read } };
    },
    async observe(input) {
      const [latest, app] = await Promise.all([store.latestAppDeployment(input), store.findAppDraft(input.teamId, { id: input.appId })]);
      if (app?.kind !== input.platformKind || !latest?.observed?.length || input.deploymentId !== latest.id) return;
      const key = scopeKey(input);
      const next = observeAvailability(observations.get(key), input);
      if (!next) return;
      observations.set(key, next.state);
      if (next.signal) await publish(next.signal);
    },
  };
}
