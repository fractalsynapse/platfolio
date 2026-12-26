import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeDestination } from '../src/server/session.ts';
import { isOperatorActivity } from '../src/server/session-activity.ts';
import { runnerPlanContinuation } from '../../../integrations/server/web/runner-expired-review.ts';

const origin = 'https://installation.example.test';

test('browser navigation and same-origin form submissions extend an idle session while polls do not', () => {
  const request = (init?: RequestInit) => new Request(origin + '/dashboard', init);
  assert.equal(isOperatorActivity(request({ headers: {
    'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-User': '?1',
  } }), origin), true);
  assert.equal(isOperatorActivity(request(), origin), false);
  assert.equal(isOperatorActivity(request({ headers: {
    'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document',
  } }), origin), false);
  assert.equal(isOperatorActivity(request({ method: 'POST', headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin' } }), origin), true);
  assert.equal(isOperatorActivity(request({ method: 'POST', headers: {
    Origin: 'https://other.example.test', 'Sec-Fetch-Site': 'cross-site',
  } }), origin), false);
});

test('sign-in resumes only the exact same-origin feedback consent route', () => {
  const continuation = '/feedback-connect?origin=https%3A%2F%2Fstarter.example.test&project=platfolio&nonce=2d543ed5-69fc-4767-a3b7-3d2f7839b14f';
  assert.equal(safeDestination(continuation), continuation);
  assert.equal(safeDestination('/feedback-connect/elsewhere'), '/dashboard');
  assert.equal(safeDestination('/feedback-connect%2f'), '/dashboard');
  assert.equal(safeDestination('//starter.example.test' + continuation), '/dashboard');
});

test('an expired Server review retains the submitted digest and request key for the original account', async () => {
  const path = '/dashboard/changes/plan-fixture';
  const session = { installationId: 'hub-fixture', subjectId: 'owner-fixture', issuer: origin + '/realms/platfolio' };
  const form = new URLSearchParams({ digest: 'sha256:' + '0'.repeat(64), requestKey: 'original-request', continuationTeam: 'team-fixture' });
  const request = () => new Request(origin + path, { method: 'POST', body: form });
  assert.deepEqual(await runnerPlanContinuation(request(), path, session), {
    session,
    intent: { operation: 'approvePlan', path: { planId: 'plan-fixture' }, teamId: 'team-fixture',
      key: 'original-request', combinedPlan: 'operation', body: { digest: form.get('digest') } },
  });
  assert.equal(await runnerPlanContinuation(request(), '/dashboard/operations/plan-fixture', session), undefined);
  form.append('digest', 'sha256:' + '1'.repeat(64));
  assert.equal(await runnerPlanContinuation(request(), path, session), undefined);
});
