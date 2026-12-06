import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextNotificationDigest } from '../src/notification-schedule.ts';

test('daily and weekly digests keep their local morning time across daylight saving changes', () => {
  assert.equal(nextNotificationDigest('daily', new Date('2026-03-07T14:00:00Z')), '2026-03-08T13:00:00.000Z');
  assert.equal(nextNotificationDigest('daily', new Date('2026-10-31T14:00:00Z')), '2026-11-01T14:00:00.000Z');
  assert.equal(nextNotificationDigest('weekly', new Date('2026-03-02T14:00:00Z')), '2026-03-09T13:00:00.000Z');
  assert.equal(nextNotificationDigest('weekly', new Date('2026-03-02T13:59:00Z')), '2026-03-02T14:00:00.000Z');
});
