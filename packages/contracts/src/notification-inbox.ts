import { createHash } from 'node:crypto';
import type { AppDeploymentRecord } from './app-deployment.ts';
import type { AppDraft } from './app-draft.ts';
import type { NotificationSettings, PersonalRule } from './personal-notifications.ts';

type AppScope = Pick<AppDeploymentRecord, 'teamId' | 'appId' | 'environment'> & { platformKind: AppDraft['kind'] };
export type InboxSignal = AppScope & { id: string; recordId: string; at: string } & (
  | { kind: 'deployment_failed' | 'release_applied' | 'incident_opened' }
  | { kind: 'incident_resolved'; resolves: string }
);
export type InboxItem = { signal: InboxSignal; read: boolean; resolved: boolean };
export type AvailabilityObservation = AppScope & { deploymentId: string; at: string; passing: boolean };
export type AvailabilityState = { at: string; deploymentId: string; failedSamples: number; opened?: string };
export type MarkInboxResult = { status: 'marked'; item: InboxItem } | { status: 'missing' | 'conflict' };
export interface NotificationInbox {
  list(personId: string): Promise<InboxItem[]>;
  mark(personId: string, signalId: string, key: string, read: boolean): Promise<MarkInboxResult>;
  observe(observation: AvailabilityObservation): Promise<void>;
  availability(scope: Pick<AvailabilityObservation, 'teamId' | 'appId' | 'environment'> & { personId: string }): Promise<AvailabilityState | undefined>;
}

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const inboxRequestKey = (key: string) => hash(key);

export function matchingInboxRule(signal: InboxSignal, settings: NotificationSettings): PersonalRule | undefined {
  const frequency = { immediate: 0, daily: 1, weekly: 2 };
  const specificity = (source: PersonalRule['source']) => source.kind !== 'managed' ? 0 :
    source.environment ? 3 : source.appId ? 2 : source.platformKind ? 1 : 0;
  return settings.rules.filter(({ paused, source, event, createdAt }) => !paused && event === signal.kind && createdAt <= signal.at &&
    source.kind === 'managed' && source.teamId === signal.teamId && (!source.platformKind || source.platformKind === signal.platformKind) &&
    (!source.appId || source.appId === signal.appId) && (!source.environment || source.environment === signal.environment))
    .sort((a, b) => specificity(b.source) - specificity(a.source) || frequency[a.frequency] - frequency[b.frequency] ||
      a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0];
}

export function deploymentInboxSignal(record: AppDeploymentRecord, previous: AppDeploymentRecord['state'],
  platformKind: AppDraft['kind']): InboxSignal | undefined {
  if (record.state === previous) return;
  const kind = record.state === 'failed' && record.reason !== 'secret_required' ? 'deployment_failed'
    : record.state === 'succeeded' && record.observed?.length && record.action !== 'redeploy' ? 'release_applied' : undefined;
  if (!kind) return;
  const { teamId, appId, environment, id, revision, updatedAt } = record;
  return { kind, teamId, appId, environment, platformKind, recordId: id, at: updatedAt, id: 'notice-' + hash([kind, id, revision]) };
}

export function observeAvailability(previous: AvailabilityState | undefined, input: AvailabilityObservation):
  { state: AvailabilityState; signal?: InboxSignal } | undefined {
  const { at, passing, deploymentId, ...scope } = input;
  if (previous && previous.at >= at) return;
  const consecutive = previous?.deploymentId === deploymentId && Date.parse(at) - Date.parse(previous.at) <= 180_000;
  const failedSamples = passing ? 0 : Math.min(2, (consecutive ? previous.failedSamples : 0) + 1);
  const opened = previous?.opened;
  const state = { at, deploymentId, failedSamples, ...(opened && !passing ? { opened } : {}) };
  if (passing && opened) return { state, signal: { ...scope, id: 'notice-' + hash(['recovery', opened]), kind: 'incident_resolved',
    resolves: opened, at, recordId: deploymentId } };
  if (failedSamples !== 2 || opened) return { state };
  const id = 'notice-' + hash(['outage', scope.appId, scope.environment, deploymentId, at]);
  return { state: { ...state, opened: id }, signal: { ...scope, id, kind: 'incident_opened', at, recordId: deploymentId } };
}
