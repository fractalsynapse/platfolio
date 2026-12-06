import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchingInboxRule, observeAvailability, type AvailabilityObservation, type InboxSignal } from '../src/notification-inbox.ts';
import type { NotificationSettings, PersonalRule } from '../src/personal-notifications.ts';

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
