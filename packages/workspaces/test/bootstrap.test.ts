import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bootstrapDisclosureDigest, bootstrapDisclosureExpiry } from '../src/bootstrap.ts';

test('bootstrap disclosure uses a short window from authentication, independently of refresh', () => {
  const signedAt = '2026-12-05T12:00:00.000Z';
  const start = Date.parse(signedAt);
  assert.equal(bootstrapDisclosureExpiry(signedAt, start + 1000), '2026-12-05T12:05:00.000Z');
  assert.equal(bootstrapDisclosureExpiry(signedAt, start + 5 * 60_000), undefined);
  assert.equal(bootstrapDisclosureExpiry(signedAt, start - 1), undefined);
  assert.equal(bootstrapDisclosureExpiry(undefined, start), undefined);
});

test('first sign-in retries are bound to the original browser request, workspace, and owner', () => {
  const digest = bootstrapDisclosureDigest('spoke', 'owner', 'session-1');
  assert.equal(bootstrapDisclosureDigest('spoke', 'owner', 'session-1'), digest);
  assert.notEqual(bootstrapDisclosureDigest('spoke', 'owner', 'session-2'), digest);
  assert.notEqual(bootstrapDisclosureDigest('other-spoke', 'owner', 'session-1'), digest);
  assert.notEqual(bootstrapDisclosureDigest('spoke', 'other-owner', 'session-1'), digest);
});
