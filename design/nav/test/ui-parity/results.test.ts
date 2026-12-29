import assert from 'node:assert/strict';
import test from 'node:test';
import { resultMessage } from '../../../../apps/web/src/server/receipt.ts';
import { context, session, reset } from '../../../fixtures/runtime/session.ts';
import { receipt } from '../../../fixtures/entities/receipt.ts';
import { entries } from './probes.ts';
import type { Scenario } from '../../../fixtures/scenarios/index.ts';

test('a saved result must still belong to this operator, installation, team, event and URL', () => {
  const origin = 'http://127.0.0.1:4328';
  const [id, screen] = Object.entries(entries).find(([, s]) => s.scenario === 'service-bound')!;
  const run = session(crypto.randomUUID(), id, screen.scenario as Scenario, origin);
  try {
    context.run(run, () => {
      const event = receipt(run.state)!;
      const current = {
        ...run.state.session,
        recentResult: { eventId: event.id, teamId: event.target.teamId! },
      };
      const url = new URL(screen.url!, origin);
      assert.equal(resultMessage(current, event, url), event.summary);
      for (const invalid of [
        { ...event, actor: 'another' },
        { ...event, id: 'different' },
        { ...event, target: { ...event.target, installationId: 'other' } },
        { ...event, target: { ...event.target, teamId: 'other' } },
        { ...event, evidence: { ...event.evidence!, freshness: 'stale' as const } },
        { ...event, evidence: { ...event.evidence!, result: 'pending' as const } },
        { ...event, link: { ...event.link!, rel: 'other' } },
        ...[
          'https://example.invalid' + url.pathname + url.search,
          origin + '/dashboard',
          origin + url.pathname,
          url.href + '#fragment',
          'invalid',
        ].map((href) => ({ ...event, link: { rel: 'result', href } })),
      ])
        assert.equal(resultMessage(current, invalid, url), undefined);
      assert.equal(resultMessage(run.state.session, event, url), undefined);
      run.state.services.bindings.length = 0;
      assert.equal(receipt(run.state), undefined);
    });
  } finally {
    reset(run.id);
  }
});

test('a decision can only join its authorized operation, installation and exact resource scope', async () => {
  const { decisionRecord } = await import('../../../../apps/web/src/server/decision.ts');
  const { recordedDecision } = await import('../../../fixtures/operations/decision-context.ts');
  const [id, screen] = Object.entries(entries).find(
    ([, s]) => s.scenario === 'job-activate-field-notes-021',
  )!;
  const run = session(crypto.randomUUID(), id, screen.scenario as Scenario, 'http://127.0.0.1:4328');
  try {
    context.run(run, () => {
      const { state } = run;
      const { decision, decisionSubject } = recordedDecision(state)!;
      const plan = { ...state.change!.plan, decision };
      const job = { ...state.change!.operation!, decisionSubject };
      const team = state.teams.find((t) => t.id === plan.scope.teamId)!;
      const valid = decisionRecord(plan, job, team, state.teams, true);
      assert.equal(valid!.record.title, decisionSubject);
      assert.equal(decisionRecord(plan, undefined, team, state.teams, true), undefined);
      assert.equal(decisionRecord(plan, job, { ...team, id: 'different' }, state.teams, true), undefined);
      assert.equal(
        decisionRecord(
          { ...plan, decision: { ...decision, returnPath: 'https://example.invalid/' } },
          job,
          team,
          state.teams,
          true,
        )!.record.cancel,
        '/dashboard/teams/' + team.slug,
      );
      for (const invalid of [
        { ...job, planId: 'other' },
        { ...job, id: 'other' },
        ...['teamId', 'appId', 'installationId', 'environment', 'spokeId'].map((key) => ({
          ...job,
          scope: { ...job.scope, [key]: 'another' },
        })),
      ])
        assert.equal(decisionRecord(plan, invalid, team, state.teams, true), undefined);
      assert.ok(decisionRecord(plan, job, { ...team, role: 'member' }, state.teams, false)!.record.readOnly);
    });
  } finally {
    reset(run.id);
  }
});

test('opening the key result never issues a secret, and a member or unrelated grant cannot issue one', async () => {
  const { agentAccess } = await import('../../../../apps/web/src/server/agent-access.ts');
  const { createProductClient } = await import('../../src/server/contracts.ts');
  const { dispatch } = await import('../../../fixtures/operations/product.ts');
  const [id, screen] = Object.entries(entries).find(([, s]) => s.scenario === 'admin-key-issued')!;
  const origin = 'http://127.0.0.1:4328';
  const run = session(crypto.randomUUID(), id, screen.scenario as Scenario, origin);
  try {
    await context.run(run, async () => {
      const { state } = run;
      const url = new URL(screen.url!, origin);
      const client = createProductClient({
        baseUrl: origin + '/api/v2',
        fetch: (req) => dispatch(state, req),
      });
      const team = state.teams.find((t) => t.id === state.admin.grants[0]!.scope.teamId)!;
      const scope = { state: 'ready' as const, team, teams: state.teams, client };
      const page = (request: Request) =>
        ({
          url,
          request,
          locals: { identity: { state: 'authenticated', session: state.session } },
          rewrite: () => new Response(null, { status: 404 }),
        }) as unknown as Parameters<typeof agentAccess>[0];
      const before = state.admin.keys.length;
      const entry = await agentAccess(page(new Request(url)), scope);
      assert.ok(entry && !(entry instanceof Response));
      assert.equal(entry.agents.view, 'issue');
      assert.equal(entry.agents.issued, undefined);
      const issue = () =>
        page(
          new Request(url, {
            method: 'POST',
            body: new URLSearchParams({
              action: 'issue',
              audience: 'mcp',
              key: crypto.randomUUID(),
              label: 'Review',
              grant: 'other',
            }),
          }),
        );
      const member = await agentAccess(issue(), { ...scope, team: { ...team, role: 'member' } });
      assert.ok(member instanceof Response && member.status === 404);
      const unrelated = await agentAccess(issue(), scope);
      assert.ok(unrelated instanceof Response && unrelated.status === 400);
      assert.equal(state.admin.keys.length, before);
      assert.equal(state.traces.filter((t) => t.method === 'POST').length, 0);
    });
  } finally {
    reset(run.id);
  }
});

test('public proposal and integration detail views use anonymous sessions until an authenticated continuation', async () => {
  const { needsOperator } = await import('./host.ts');
  for (const [path, query] of [
    ['/proposals/abc', 'ballot=edit'],
    ['/integrations/service', 'choose=1'],
  ] as const) {
    assert.equal(needsOperator(path, path), false);
    assert.equal(needsOperator(path, path + '?revisionId=old'), false);
    assert.equal(needsOperator(path, path + '?' + query), true);
    assert.equal(needsOperator(path, '/unrelated?' + query), false);
  }
  assert.equal(needsOperator('/dashboard/teams/team'), true);
});

test('each indexed proposal detail has the correct initial visitor or team context', async () => {
  const { needsOperator } = await import('./host.ts');
  for (const s of Object.values(entries)) {
    if (!s.url?.startsWith('/proposals/')) continue;
    const { pathname, searchParams } = new URL(s.url, 'http://127.0.0.1');
    assert.equal(needsOperator(pathname, s.url), searchParams.has('ballot'), s.url);
  }
});

test('decision polling uses the rendered evidence revision and notices changes within one phase', async () => {
  const { operationRevision, decisionRecord } = await import('../../../../apps/web/src/server/decision.ts');
  const { recordedDecision } = await import('../../../fixtures/operations/decision-context.ts');
  const [id, screen] = Object.entries(entries).find(([, s]) => s.scenario === 'job-link-dns-feedback')!;
  const run = session(crypto.randomUUID(), id, screen.scenario as Scenario, 'http://127.0.0.1:4328');
  try {
    context.run(run, () => {
      const {change, teams} = run.state;
      const record = recordedDecision(run.state)!;
      const plan = {...change!.plan,decision:record.decision};
      const job = {...change!.operation!,decisionSubject:record.decisionSubject};
      const view = decisionRecord(plan,job,teams.find(t=>t.id===plan.scope.teamId)!,teams,true);
      assert.ok(view);
      assert.equal(view.record.revision,operationRevision(job));
      job.evidence[0]!.reference = 'New issuer observation';
      assert.notEqual(view.record.revision,operationRevision(job));
    });
  } finally {
    reset(run.id);
  }
});

test('tracker links retain selection, cursor and filters without duplicating the default Active address',async()=>{
  const {trackerHref,trackerQuery}=await import('../../../../packages/ui/src/views/proposals/tracker.ts');
  const team='/dashboard/teams/harbor-studio/projects/platfolio/proposals';
  assert.equal(trackerHref('/proposals',trackerQuery(new URLSearchParams())), '/proposals');
  const active=trackerQuery(new URLSearchParams('delivery=active&state=accepted&q=DNS&cursor=next'));
  assert.equal(trackerHref(team,active,'dns-alert'),team+'?q=DNS&state=accepted&cursor=next&proposalId=dns-alert');
  assert.equal(trackerHref('/proposals',{delivery:'delivered'},'restore-diff'),'/proposals/restore-diff?delivery=delivered');
  assert.equal(trackerHref(team,{delivery:'active',projectId:'platfolio'}),team);
});
