import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InvalidCursor } from '@platfolio/api-contract';
import type { AppWorkEntry, AppWorkWindow } from '../../contracts/src/app-deployment.ts';
import { deploymentHistory } from '../src/deployment-history.ts';

const scope = { teamId: 'fixture-team', appId: 'fixture-app', environment: 'staging', personId: 'fixture-owner' };
const first: AppWorkEntry = { id: 'f84ccafb-896a-4694-84d3-29d717a8a0f1', appId: scope.appId, environment: scope.environment,
  createdAt: '2026-12-01T12:30:00.000Z', kind: 'build' };
const older = { ...first, id: 'd10fd26b-64a9-4486-8afb-bef95b0b4934', createdAt: '2026-12-01T12:20:00.000Z' };
const summary = { change: 'build_source', updatedAt: '2026-12-01T12:35:00.000Z', requestedBy: scope.personId } as const;

test('history uses the same build states as the operator view and scopes the cursor to the status', async () => {
  const windows: AppWorkWindow[] = [];
  const history = deploymentHistory({
    getTeamMember: async (teamId, personId) => ({ ok: true, value: { teamId, personId, role: 'member', addedAt: first.createdAt } }),
    findAppDraft: async () => ({ id: scope.appId, teamId: scope.teamId, authorId: scope.personId, operationId: first.id,
      slug: 'starter-web', displayName: 'Starter Web', kind: 'hosted_application', createdAt: first.createdAt, inputDigest: '', requestDigest: '' }),
    listAppEnvironments: async () => [],
    readWorkspaceReview: async () => undefined,
    async listAppWork(window) {
      windows.push(window);
      if (window.states?.includes('running')) return window.before ? [older] : [first, older];
      return [];
    },
  }, async ({ id }) => ({ summary, deployment: { id, state: id === first.id ? 'applying' : 'succeeded', evidence: [],
    scope: { installationId: 'fixture-spoke', teamId: scope.teamId, appId: scope.appId, environment: scope.environment } } }), 'fixture-spoke');
  const options = { exactEnvironment: false, limit: 1, state: 'applying' } as const;
  const page = await history(scope, options);
  assert.deepEqual(windows[0]?.states, ['applying', 'dispatching', 'running']);
  assert.deepEqual(page?.items.map(({ deployment: { id, state }, summary }) => [id, state, summary]), [[first.id, 'applying', summary]]);
  assert.ok(page?.nextCursor);
  const cursor = page.nextCursor;
  await assert.rejects(history(scope, { ...options, cursor, state: 'failed' }), InvalidCursor);
  await assert.rejects(history({ ...scope, personId: 'another-member' }, { ...options, cursor }), InvalidCursor);
  const duringTransition = await history(scope, { ...options, cursor });
  assert.deepEqual(windows[1]?.before, { createdAt: first.createdAt, id: first.id });
  assert.deepEqual(duringTransition?.items, []);

  await history(scope, { ...options, state: 'verifying' });
  assert.deepEqual(windows[2]?.states, ['awaiting_artifacts']);
  await history(scope, { ...options, state: 'waiting' });
  assert.deepEqual(windows[3]?.states, []);
});
