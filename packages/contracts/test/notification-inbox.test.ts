import assert from 'node:assert/strict';
import { test } from 'node:test';
import { marketplaceInboxSignal, matchingInboxRule, observeAvailability, workloadObservedAt, workspaceInboxSignal,
  type AvailabilityObservation, type InboxSignal } from '../src/notification-inbox.ts';
import type { InstallationJournal } from '../src/installation-journal.ts';
import { changeNotificationSettings, defaultNotificationSettings, notificationRequest, notificationRevision,
  type NotificationSettings, type PersonalRule } from '../src/personal-notifications.ts';

const scope = { teamId: 'internal', appId: 'app', environment: 'production', platformKind: 'shared_service' } as const;
const time = (second: number) => new Date(Date.UTC(2026, 1, 1) + second * 1000).toISOString();

test('notification rules use exact scope before frequency and keep stable ties', () => {
  const signal: InboxSignal = { ...scope, kind: 'release_applied', id: 'signal', recordId: 'deployment', at: time(80) };
  const rule = (id: string, source: PersonalRule['source'], frequency: PersonalRule['frequency'], second = 0): PersonalRule => ({
    id, source, frequency, event: signal.kind, recipient: { kind: 'primary' }, paused: false, revision: 1, createdAt: time(second),
  });
  const team = { kind: 'managed', teamId: scope.teamId } as const;
  const environment = { ...team, appId: scope.appId, environment: scope.environment };
  const settings: NotificationSettings = { email: false, revision: 0, follows: [], rules: [
    rule('team', team, 'immediate'), rule('kind', { ...team, platformKind: scope.platformKind }, 'immediate'),
    rule('app', { ...team, appId: scope.appId }, 'immediate'), rule('weekly', environment, 'weekly'),
    rule('later', environment, 'daily', 1), rule('earlier', environment, 'daily'),
    rule('future', environment, 'immediate', 81), { ...rule('paused', environment, 'immediate'), paused: true },
  ] };
  assert.equal(matchingInboxRule(signal, settings)?.id, 'earlier');
  assert.equal(matchingInboxRule({ ...signal, environment: 'staging' }, settings)?.id, 'app');
  assert.equal(matchingInboxRule({ ...signal, teamId: 'outside' }, settings), undefined);
});

test('availability rejects duplicate samples, resets stale counts, and resolves the original incident once', () => {
  const sample = (second: number, passing = false, deploymentId = 'initial'): AvailabilityObservation => ({ ...scope, deploymentId, passing, at: time(second) });
  const first = observeAvailability(undefined, sample(0))!;
  assert.equal(observeAvailability(first.state, sample(0)), undefined);
  const afterGap = observeAvailability(first.state, sample(240))!;
  assert.equal(afterGap.signal, undefined);
  const opened = observeAvailability(afterGap.state, sample(300))!;
  assert.equal(opened.signal?.kind, 'incident_opened');
  const pinChange = observeAvailability(opened.state, sample(360, false, 'replacement'))!;
  assert.equal(pinChange.signal, undefined);
  const recovered = observeAvailability(pinChange.state, sample(420, true, 'replacement'))!;
  assert.deepEqual(recovered.signal && 'resolves' in recovered.signal && recovered.signal.resolves, opened.signal?.id);
  assert.equal(observeAvailability(recovered.state, sample(480, true, 'replacement'))?.signal, undefined);
});

test('database-only samples preserve workload time, incident counts, and deployment isolation', () => {
  const sample = (second: number, deploymentId = 'initial') => ({ ...scope, deploymentId, at: time(second) });
  const databases = [{ instanceId: 'private-instance', result: 'verified' }] as const;
  const databaseOnly = observeAvailability(undefined, { ...sample(1), databases })!;
  assert.equal(workloadObservedAt(databaseOnly.state), undefined);
  assert.deepEqual(databaseOnly.state.databases, { at: time(1), results: databases });
  const failure = observeAvailability(databaseOnly.state, { ...sample(2), passing: false })!;
  assert.equal(workloadObservedAt(failure.state), time(2));
  const changed = observeAvailability(failure.state, { ...sample(3), databases: [{ ...databases[0], result: 'unknown' }] })!;
  assert.equal(workloadObservedAt(changed.state), time(2));
  assert.equal(changed.state.failedSamples, 1);
  assert.equal(changed.signal, undefined);
  assert.equal(observeAvailability(changed.state, { ...sample(2), databases }), undefined);
  const opened = observeAvailability(changed.state, { ...sample(4), passing: false, databases })!;
  assert.equal(opened.signal?.kind, 'incident_opened');
  assert.ok(!Object.hasOwn(opened.signal!, 'databases'));
  const replacement = observeAvailability(opened.state, { ...sample(5, 'replacement'), databases })!;
  assert.equal(workloadObservedAt(replacement.state), undefined);
  assert.equal(replacement.state.failedSamples, 0);
  const recovered = observeAvailability(replacement.state, { ...sample(6, 'replacement'), passing: true })!;
  assert.equal(recovered.signal?.kind, 'incident_resolved');
});

test('marketplace notifications begin at the active follow and rule window', () => {
  let settings = defaultNotificationSettings();
  const change = (action: Parameters<typeof notificationRequest>[2], second: number) => {
    const result = changeNotificationSettings(settings, notificationRequest('person', String(second), action, 'release-rule', time(second)));
    if (result.next) settings = result.next;
  };
  const listingId = 'starter-web';
  const input = { source: { kind: 'marketplace_follow', publisherId: 'platfolio' }, event: 'release_published',
    frequency: 'weekly', recipient: { kind: 'primary' }, paused: false } as const;
  const signal = (second: number, publisher = 'platfolio') => marketplaceInboxSignal({ listingId, publisher, releaseId: 'immutable',
    at: time(second), platformKind: 'starter_template' });
  change({ action: 'create', input }, 0);
  change({ action: 'follow', listingId }, 20);
  assert.equal(matchingInboxRule(signal(19), settings), undefined);
  assert.equal(matchingInboxRule(signal(21, 'different-publisher'), settings), undefined);
  assert.equal(matchingInboxRule(signal(21), settings)?.id, 'release-rule');
  change({ action: 'update', id: 'release-rule', revision: notificationRevision(1), input: { ...input, paused: true } }, 25);
  change({ action: 'update', id: 'release-rule', revision: notificationRevision(2), input }, 30);
  assert.equal(matchingInboxRule(signal(26), settings), undefined);
  assert.equal(matchingInboxRule(signal(31), settings)?.id, 'release-rule');
  change({ action: 'unfollow', listingId }, 40);
  change({ action: 'follow', listingId }, 45);
  assert.equal(matchingInboxRule(signal(31), settings), undefined);
  assert.equal(matchingInboxRule(signal(46), settings)?.id, 'release-rule');
});

test('workspace alerts survive retry and bind to the approved launch or update operation', () => {
  const row: InstallationJournal = { id: '91ae4449-c941-4fc1-8b96-f9e0a9fb413d', teamId: 'hub-team', personId: 'operator', name: 'workspace',
    workspaceId: 'fixture-workspace', provider: 'railway', revision: 'a'.repeat(40), packageReleaseId: '0.1.0',
    state: 'running', version: 2, requested: ['production'], submitted: ['production'], projectId: 'fixture-project',
    environments: [], events: [], leaseUntil: time(5) };
  assert.equal(workspaceInboxSignal(row, time(4)), undefined);
  const expire = workspaceInboxSignal(row, time(6));
  assert.equal(expire?.at, time(5));
  assert.equal(expire?.partial, true);
  const failed = workspaceInboxSignal({ ...row, state: 'failed', events: [{ at: time(3), step: 'Verify application', state: 'FAILED' }] }, time(6));
  assert.equal(failed?.id, expire.id);
  assert.equal(failed?.at, time(3));
  assert.equal(workspaceInboxSignal({ ...row, removedAt: time(4) }, time(6)), undefined);
  const update = workspaceInboxSignal({ ...row, updateOperationId: '25fcf4ec-47f6-4f4f-8d65-55a1d3ac0a4f',
    maintenance: { action: 'update', environment: 'production', revision: 'b'.repeat(40) } }, time(6));
  assert.equal(update?.action, 'update');
  assert.notEqual(update?.id, expire.id);
});
