import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesSubmittedPlan } from '../../../../apps/web/src/server/decision.ts';
import { world } from '../../../fixtures/entities/world.ts';

test('a submitted plan requires the same immutable record and exact operation scope', () => {
  const { change } = world('job-bind-northline-workbench-staging', 'http://127.0.0.1');
  assert.ok(change?.operation);
  const { plan, operation } = change;
  assert.ok(matchesSubmittedPlan(plan, operation));
  for (const key of ['id', 'planId', 'action'])
    assert.ok(!matchesSubmittedPlan(plan, { ...operation, [key]: 'another' }), key);
  for (const key of ['installationId', 'teamId', 'appId', 'environment', 'spokeId'])
    assert.ok(!matchesSubmittedPlan(plan, { ...operation, scope: { ...operation.scope, [key]: 'another' } }), key);
});
