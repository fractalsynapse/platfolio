import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { context, operatorSession, reset, session, signOut } from '../../fixtures/runtime/session.ts';
import { world } from '../../fixtures/entities/world.ts';

test('a home session survives fixture additions when opening sign-in after a development reload', async t => {
  const id = crypto.randomUUID();
  const origin = 'http://127.0.0.1:4328';
  const screen = 'home-c14cecec';
  const run = session(id, screen, 'public', origin);
  t.after(() => reset(id));
  run.destination = world('private-marketplace', origin);
  const teams = run.state.teams;
  teams[0]!.displayName = 'Edited before reload';
  run.state.account.email = false;
  for (const state of [run.state, run.destination]) {
    for (const key of ['fleet', 'backups', 'support']) Reflect.deleteProperty(state, key);
  }
  // Re-evaluate the session module like Vite, retaining the process-wide runs.
  const modulePath = '../../fixtures/runtime/session.ts?reload';
  const reloaded: typeof import('../../fixtures/runtime/session.ts') = await import(modulePath);
  assert.notEqual(reloaded.session, session);
  const resumed = reloaded.session(id, screen, 'public', origin);
  assert.equal(resumed.state.fleet.job, undefined);
  assert.ok(resumed.state.backups && resumed.state.support);
  assert.ok(resumed.destination?.fleet && resumed.destination.backups && resumed.destination.support);
  assert.equal(resumed.destination.scenario, 'private-marketplace');
  assert.equal(resumed.state.teams, teams);
  assert.equal(resumed.state.teams[0]!.displayName, 'Edited before reload');
  assert.equal(resumed.state.account.email, false);
});

test('a Feedback-only installation preserves reports and never changes the multi-app default', async t => {
  const { feedbackProject } = await import('../../fixtures/operations/product.ts');
  const id = crypto.randomUUID();
  const open = () => session(id, 'report', 'report-list', 'http://127.0.0.1:4328');
  t.after(() => reset(id));
  const run = open();
  const reports = structuredClone(run.state.reports);
  assert.equal(reports.size, 3);
  const apps = async () => (await context.run(open(), feedbackProject)).applications?.map(a => a.id);
  assert.deepEqual(await apps(), ['chat']);
  run.dock = 'feedback';
  assert.deepEqual(await apps(), []);
  assert.deepEqual(open().state.reports, reports);
  reset(id);
  assert.deepEqual(await apps(), ['chat']);
});

test('public navigation preserves the current operator only in the same fixture installation', t => {
  const id = crypto.randomUUID();
  const open = () => session(id, 'account', 'hub', 'http://127.0.0.1:4328');
  const run = open();
  t.after(() => reset(id));
  const profile = '/people/adrianwebb';
  assert.equal(operatorSession(run, run.state, profile), false);
  assert.equal(operatorSession(run, run.state, '/embed/support/platfolio'), false);
  assert.equal(operatorSession(run, run.state, '/dashboard/account'), true);
  assert.equal(operatorSession(open(), run.state, profile), true);
  run.destination = world('private-marketplace', 'http://127.0.0.1:4328');
  assert.equal(operatorSession(run, run.destination, profile), false);
  signOut({...run,state:run.destination});
  assert.equal(operatorSession(open(),run.state,'/'),true);
  signOut({...run});
  assert.equal(open().state,run.state);
  assert.equal(open().destination,run.destination);
  assert.equal(operatorSession(open(),run.state,'/'),false);
  reset(id);
  const fresh = open();
  assert.equal(operatorSession(fresh, fresh.state, profile), false);
});

test('returning from a ballot preserves the operator only on its own installation',t=>{
  const origin='http://127.0.0.1:4328';
  const run=session(crypto.randomUUID(),'proposals-guided-custom-domains-converted-761a54b9','priorities-converted',origin);
  t.after(()=>reset(run.id));
  const detail='/proposals/guided-custom-domains';
  assert.equal(operatorSession(run,run.state,detail),false);
  assert.equal(operatorSession(run,run.state,detail,new URLSearchParams('ballot=converted')),true);
  assert.equal(operatorSession(run,run.state,'/proposals'),true);
  assert.equal(operatorSession(run,world('spoke',origin),'/proposals'),false);
});

test('renewal reviews plan the selected team quantity without applying it', t => {
  for (const [id, team, quantity] of [
    ['fractal-credit-review-50', 'fractalsynapse', 50],
    ['fractal-credit-review-100', 'fractalsynapse', 100],
    ['harbor-credit-review-50', 'harbor-studio', 50],
  ] as const) {
    const key = crypto.randomUUID();
    t.after(() => reset(key));
    const scenario = ({
      'fractal-credit-review-50': 'commerce-development-fractal-review-50',
      'fractal-credit-review-100': 'commerce-development-fractal-review-100',
      'harbor-credit-review-50': 'commerce-development-harbor-review-50',
    } as const)[id];
    const origin = 'http://127.0.0.1:4328';
    const {state} = session(key, id, scenario, origin);
    assert.equal(state.change?.plan.scope.teamId, team);
    assert.equal(state.change?.plan.changes[0], quantity+' paid credits next month · $'+(quantity/2).toFixed(2));
    assert.ok(!state.change?.approval && !state.change?.operation);
    assert.equal(state.commerce.pending?.id, state.change?.plan.id);
    assert.deepEqual({...state.commerce, pending: undefined}, world(scenario, origin).commerce);
  }
});
