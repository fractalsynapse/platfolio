import { createHash } from 'node:crypto';
import type { AppDeploymentRecord } from './app-deployment.ts';
import type { AppDraft } from './app-draft.ts';
import type { InstallationJournal } from './installation-journal.ts';
import type { NotificationDelivery, NotificationEmailState } from './notification-delivery.ts';
import type { NotificationSettings, PersonalRule } from './personal-notifications.ts';

type AppScope = Pick<AppDeploymentRecord, 'teamId' | 'appId' | 'environment'> & { platformKind: AppDraft['kind'] };
export type AppInboxSignal = AppScope & { id: string; recordId: string; at: string } & (
  | { kind: 'deployment_failed' | 'release_applied' | 'incident_opened' }
  | { kind: 'incident_resolved'; resolves: string }
);
export type WorkspaceInboxSignal = { id: string; at: string; kind: 'incident_opened'; teamId: string; spokeId: string;
  environment: 'production'; action: 'launch' | 'update'; name: string; partial: boolean };
export type MarketplaceInboxSignal = { id: string; at: string; kind: 'release_published'; listingId: string; releaseId: string;
  publisher: string; platformKind: AppDraft['kind'] };
export type InboxSignal = AppInboxSignal | WorkspaceInboxSignal | MarketplaceInboxSignal;
export type InboxItem = { signal: InboxSignal; read: boolean; resolved: boolean; emailState?: NotificationEmailState };
export type DatabaseAvailability = { instanceId: string; result: 'verified' | 'failed' | 'unknown' };
export type AvailabilityObservation = AppScope & { deploymentId: string; at: string } & (
  | { passing: boolean; databases?: readonly DatabaseAvailability[] }
  | { passing?: undefined; databases: readonly DatabaseAvailability[] }
);
export type AvailabilityState = { at: string; deploymentId: string; failedSamples: number; opened?: string;
  workloadAt?: string | null; databases?: { at: string; results: readonly DatabaseAvailability[] } };

export function workloadObservedAt(state: AvailabilityState | undefined): string | undefined {
  return state?.workloadAt === null ? undefined : state?.workloadAt ?? state?.at;
}
export type MarkInboxResult = { status: 'marked'; item: InboxItem } | { status: 'missing' | 'conflict' };
export interface NotificationInbox {
  readonly delivery: NotificationDelivery;
  list(personId: string): Promise<InboxItem[]>;
  get(personId: string, signalId: string): Promise<InboxItem | undefined>;
  mark(personId: string, signalId: string, key: string, read: boolean): Promise<MarkInboxResult>;
  observe(observation: AvailabilityObservation): Promise<void>;
  availability(scope: Pick<AvailabilityObservation, 'teamId' | 'appId' | 'environment'> & { personId: string }): Promise<AvailabilityState | undefined>;
  refreshWorkspaceAlerts(personId: string, now: string): Promise<void>;
  followedPublications(): Promise<Array<{ listingId: string; since: string }>>;
  publishRelease(record: Omit<MarketplaceInboxSignal, 'id' | 'kind'>): Promise<void>;
}

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const inboxRequestKey = (key: string) => hash(key);

export function marketplaceInboxSignal(record: Omit<MarketplaceInboxSignal, 'id' | 'kind'>): MarketplaceInboxSignal {
  return { ...record, kind: 'release_published', id: 'notice-' + hash(['release', record.listingId, record.releaseId]) };
}

export function workspaceInboxSignal(row: InstallationJournal, now: string): WorkspaceInboxSignal | undefined {
  if (!row.packageReleaseId || row.removedAt || row.maintenance && row.maintenance.action !== 'update') return;
  const expired = row.state === 'running' && row.leaseUntil <= now;
  if (row.state !== 'failed' && !expired) return;
  const action = row.maintenance?.action === 'update' ? 'update' : 'launch';
  const at = expired ? row.leaseUntil : row.events.findLast(({ state }) => state === 'FAILED')?.at ?? now;
  return { kind: 'incident_opened', at, id: 'notice-' + hash(['workspace', row.id, row.updateOperationId ?? row.id]),
    spokeId: row.id, teamId: row.teamId, environment: 'production', action, name: row.name, partial: Boolean(row.projectId) };
}

export function matchingInboxRule(signal: InboxSignal, settings: NotificationSettings): PersonalRule | undefined {
  const frequency = { immediate: 0, daily: 1, weekly: 2 };
  const specificity = (source: PersonalRule['source']) => source.kind !== 'managed'
    ? (source.listingId ? 4 : source.platformKind ? 2 : 0) + (source.publisherId ? 1 : 0)
    : source.environment ? 3 : source.appId ? 2 : source.platformKind ? 1 : 0;
  return settings.rules.filter(({ paused, source, event, effectiveAt, createdAt }) => {
    if (paused || event !== signal.kind || (effectiveAt ?? createdAt) > signal.at) return false;
    if ('listingId' in signal) return source.kind === 'marketplace_follow' && settings.follows.includes(signal.listingId) &&
      (settings.followedAt?.[signal.listingId] ?? '') <= signal.at && (!source.listingId || source.listingId === signal.listingId) &&
      (!source.publisherId || source.publisherId === signal.publisher) && (!source.platformKind || source.platformKind === signal.platformKind);
    return source.kind === 'managed' && source.teamId === signal.teamId &&
      (!source.platformKind || 'platformKind' in signal && source.platformKind === signal.platformKind) &&
      (!source.appId || 'appId' in signal && source.appId === signal.appId) && (!source.environment || source.environment === signal.environment);
  })
    .sort((a, b) => specificity(b.source) - specificity(a.source) || frequency[a.frequency] - frequency[b.frequency] ||
      a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0];
}

export function deploymentInboxSignal(record: AppDeploymentRecord, previous: AppDeploymentRecord['state'],
  platformKind: AppDraft['kind']): InboxSignal | undefined {
  if (record.state === previous || record.action === 'remove') return;
  const kind = record.state === 'failed' && record.reason !== 'secret_required' ? 'deployment_failed'
    : record.state === 'succeeded' && record.observed?.length &&
      !['redeploy', 'stop_keep_data', 'resume'].includes(record.action) ? 'release_applied' : undefined;
  if (!kind) return;
  const { teamId, appId, environment, id, revision, updatedAt } = record;
  return { kind, teamId, appId, environment, platformKind, recordId: id, at: updatedAt, id: 'notice-' + hash([kind, id, revision]) };
}

export function observeAvailability(previous: AvailabilityState | undefined, input: AvailabilityObservation):
  { state: AvailabilityState; signal?: InboxSignal } | undefined {
  const { at, passing, databases, deploymentId, ...scope } = input;
  if (previous && previous.at >= at) return;
  const same = previous?.deploymentId === deploymentId ? previous : undefined;
  const lastWorkload = workloadObservedAt(same);
  const opened = previous?.opened;
  const databaseSample = databases?.length ? { at, results: databases } : same?.databases;
  const base = { at, deploymentId, ...(databaseSample ? { databases: databaseSample } : {}), ...(opened && !passing ? { opened } : {}) };
  if (passing === undefined) return { state: { ...base, workloadAt: lastWorkload ?? null, failedSamples: same?.failedSamples ?? 0 } };
  const consecutive = lastWorkload && Date.parse(at) - Date.parse(lastWorkload) <= 180_000;
  const failedSamples = passing ? 0 : Math.min(2, (consecutive ? same?.failedSamples ?? 0 : 0) + 1);
  const state = { ...base, failedSamples };
  if (passing && opened) return { state, signal: { ...scope, id: 'notice-' + hash(['recovery', opened]), kind: 'incident_resolved',
    resolves: opened, at, recordId: deploymentId } };
  if (failedSamples !== 2 || opened) return { state };
  const id = 'notice-' + hash(['outage', scope.appId, scope.environment, deploymentId, at]);
  return { state: { ...state, opened: id }, signal: { ...scope, id, kind: 'incident_opened', at, recordId: deploymentId } };
}
