import { marketplaceInboxSignal, matchingInboxRule, observeAvailability, workspaceInboxSignal, type AppInboxSignal, type AvailabilityState, type InboxItem, type InboxSignal,
  type NotificationInbox } from './notification-inbox.ts';
import { publicationWindows, type memoryPersonalNotifications } from './personal-notifications.ts';
import type { InstallationJournal } from './installation-journal.ts';
import { memoryNotificationDelivery } from './memory-notification-delivery.ts';
import { notificationEmailDue } from './notification-delivery.ts';
import type { Store } from './persistence.ts';

export function memoryNotificationInbox(store: Pick<Store, 'getTeamMember' | 'listTeamMembers' | 'latestAppDeployment' | 'findAppDraft' |
  'teamsForPerson' | 'readTeamSpokeJournals'>, settings: ReturnType<typeof memoryPersonalNotifications>): NotificationInbox & {
  publish(signal: InboxSignal): Promise<void>; workspace(row: InstallationJournal, now: string): Promise<void>; clear(): void;
  wake(personId: string, now: string): void;
} {
  const signals = new Map<string, Omit<InboxItem, 'read'>>();
  const mail = memoryNotificationDelivery();
  const receipts = new Map<string, Map<string, boolean>>();
  const requests = new Map<string, boolean>();
  const observations = new Map<string, AvailabilityState>();
  const scopeKey = ({ teamId, appId, environment }: Pick<AppInboxSignal, 'teamId' | 'appId' | 'environment'>) => JSON.stringify([teamId, appId, environment]);
  async function present(person: string, id: string): Promise<InboxItem | undefined> {
    const entry = signals.get(id);
    if (!entry || 'teamId' in entry.signal && !(await store.getTeamMember(entry.signal.teamId, person)).ok) return;
    const read = receipts.get(id)?.get(person);
    if (read === undefined && (entry.signal.kind !== 'incident_opened' || entry.resolved)) return;
    return { ...entry, read: read ?? false, emailState: mail.state(person, id) };
  }
  async function publish(signal: InboxSignal) {
    if (signals.has(signal.id)) return;
    const audience = 'listingId' in signal ? [...settings.snapshots()]
      : await Promise.all((await store.listTeamMembers(signal.teamId)).map(async ({ personId }) => [personId, await settings.read(personId)] as const));
    if (signals.has(signal.id)) return;
    signals.set(signal.id, { signal, resolved: false });
    const people = new Map<string, boolean>();
    receipts.set(signal.id, people);
    for (const [personId, preferences] of audience) {
      const rule = matchingInboxRule(signal, preferences);
      if (signal.kind !== 'incident_opened' && !rule) continue;
      people.set(personId, false);
      const due = notificationEmailDue(signal, preferences, rule);
      if (due) mail.enqueue(personId, signal.id, due);
    }
    const opened = 'resolves' in signal ? signals.get(signal.resolves) : undefined;
    if (opened) opened.resolved = true;
  }
  async function workspace(row: InstallationJournal, now: string) {
    if (row.removedAt || row.state === 'ready') {
      for (const entry of signals.values()) if ('spokeId' in entry.signal && entry.signal.teamId === row.teamId && entry.signal.spokeId === row.id) entry.resolved = true;
      return;
    }
    const signal = workspaceInboxSignal(row, now);
    if (signal) await publish(signal);
  }
  return {
    publish, workspace, delivery: mail.delivery, wake: mail.wake,
    publishRelease: (record) => publish(marketplaceInboxSignal(record)),
    async followedPublications() { return publicationWindows([...settings.snapshots()].map(([, value]) => value)); },
    async refreshWorkspaceAlerts(personId, now) {
      for (const team of await store.teamsForPerson(personId)) {
        for (const row of await store.readTeamSpokeJournals(team, personId) ?? []) {
          if (workspaceInboxSignal(row, now)) await workspace(row, now);
        }
      }
    },
    clear() { mail.clear(); signals.clear(); receipts.clear(); requests.clear(); observations.clear(); },
    async availability(scope) {
      if ((await store.getTeamMember(scope.teamId, scope.personId)).ok) return structuredClone(observations.get(scopeKey(scope)));
    },
    async list(personId) {
      const rows = await Promise.all([...signals.keys()].map((id) => present(personId, id)));
      return rows.filter((item) => item !== undefined).map((item) => structuredClone(item));
    },
    async get(personId, id) { return structuredClone(await present(personId, id)); },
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
