import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootstrapDisclosureDigest, bootstrapAccessExpiry } from '../src/bootstrap.ts';

test('bootstrap disclosure expires five minutes after the authorized request', () => {
  const start = Date.parse('2026-12-05T12:00:00.000Z');
  assert.equal(bootstrapAccessExpiry(start), '2026-12-05T12:05:00.000Z');
  assert.equal(bootstrapAccessExpiry(start + 600_000), '2026-12-05T12:15:00.000Z');
});

test('first sign-in retries are bound to the original browser request, workspace, and owner', () => {
  const digest = bootstrapDisclosureDigest('spoke', 'owner', 'session-1');
  assert.equal(bootstrapDisclosureDigest('spoke', 'owner', 'session-1'), digest);
  assert.notEqual(bootstrapDisclosureDigest('spoke', 'owner', 'session-2'), digest);
  assert.notEqual(bootstrapDisclosureDigest('other-spoke', 'owner', 'session-1'), digest);
  assert.notEqual(bootstrapDisclosureDigest('spoke', 'other-owner', 'session-1'), digest);
});
