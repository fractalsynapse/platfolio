import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Screen } from '../../../viewer/catalog/index.ts';
import { assess } from './isolation.ts';
import { parity, type Result } from './evidence.ts';
import { entries } from './probes.ts';
import { invalidPolicy } from './reach.ts';

const screen: Screen = {
  page: 'global-search',
  title: 'Search',
  review: 'reviewed',
  implementation: 'interactive',
  scenario: 'search',
  state: 'ready',
  references: {},
  evidence: [],
  parity: { journey: 'search', region: 'header', reason: 'Open the search dialog' },
};
function comparison(suffix: string, mode: Result['mode'] = 'entry', state = 'entry'): Result {
  return {
    id: 'screen',
    status: 'match',
    mode,
    notes: [],
    errors: [],
    statuses: [200, 200],
    results: [1440, 768, 360].flatMap((width) =>
      ['light', 'dark'].map((theme) => ({
        label: ['screen' + suffix, width, theme, state].join('-'),
        state,
        width,
        theme,
        changed: 0,
        counts: {},
        examples: [],
      })),
    ),
  };
}
function changedEntry() {
  const row = comparison('');
  row.status = 'initializer';
  for (const v of row.results) v.changed = 1;
  row.replay = comparison('-state', 'controls');
  row.control = comparison('-control');
  row.journey = comparison('-journey', 'journey');
  row.journey.steps = ['search @header', 'Open search'];
  return row;
}

test('entry, rendering, fixture approval and ordinary web controls are different checks', () => {
  const row = changedEntry();
  assert.equal(parity(row), 'controls');
  assert.equal(assess(screen, row).verdict, 'verified-fixture');
  const { parity: _, ...undeclared } = screen;
  assert.equal(assess(undeclared, row).verdict, 'undeclared');
  assert.equal(assess(screen, comparison('')).verdict, 'obsolete-declaration');
  assert.equal(assess(undeclared, comparison('')).disposition, 'entry');
  row.control!.results[3]!.counts['assets'] = 1;
  assert.equal(assess(screen, row).verdict, 'control-failed');
  row.control = comparison('-control');
  row.journey!.results[4]!.counts['aria'] = 1;
  row.journey!.status = 'different';
  assert.equal(assess(screen, row).verdict, 'journey-drift');
  assert.equal(parity(row), 'controls');
  delete row.journey;
  assert.equal(assess(screen, row).disposition, 'resolve');
});

test('a proposal, simulated loader and seeded post-action notice cannot earn fixture approval by rendering alone', () => {
  const row = changedEntry();
  row.replay!.mode = 'inputs';
  row.status = 'seeded';
  const route = { ...screen, parity: { journey: 'route', region: 'content', reason: 'Show the decision' } };
  assert.equal(parity(row), 'inputs');
  assert.equal(assess(route, row).verdict, 'production-input-gap');
  row.status = 'proposed';
  assert.equal(assess({ ...route, proposed: true }, row).verdict, 'proposal-input-gap');
  assert.equal(
    assess({ ...screen, parity: { journey: 'outcome', region: 'outcome', reason: 'Saved' } }, row).verdict,
    'outcome-unverified',
  );
  row.replay!.mode = 'journey';
  assert.equal(parity(row), 'failed');
  assert.equal(assess(route, row).verdict, 'rendering-failed');
});

test('a journey requires the exact task, region, build, screen, expected HTTP and six valid captures', () => {
  for (const corrupt of [
    (j: Result) => {
      j.steps = ['search @content', 'Open search'];
    },
    (j: Result) => {
      j.steps = ['search @header'];
    },
    (j: Result) => {
      j.mode = 'inputs';
    },
    (j: Result) => {
      j.id = 'other';
    },
    (j: Result) => {
      j.statuses = [403, 403];
    },
    (j: Result) => {
      j.results.splice(0, 1);
    },
    (j: Result) => {
      j.results[1] = j.results[0]!;
    },
    (j: Result) => {
      j.results[2]!.label = 'other';
    },
    (j: Result) => {
      j.errors.push('Blocked external request');
    },
    (j: Result) => {
      j.results[0]!.changed = 1;
    },
  ]) {
    const row = changedEntry();
    corrupt(row.journey!);
    assert.equal(assess(screen, row).disposition, 'resolve');
  }
});

test('a named exception requires a second full matrix and fails on any residual field or pixel', () => {
  const row = changedEntry();
  const smtp: Screen = {
    ...screen,
    scenario: 'admin-private',
    parity: {
      journey: 'mail',
      region: 'content',
      reason: 'Protect the SMTP password',
      exception: 'synthetic-password',
    },
  };
  const web = row.journey!;
  web.steps = ['mail @content', 'Type synthetic SMTP password'];
  assert.equal(assess(smtp, row).verdict, 'obsolete-exception');
  web.status = 'different';
  for (const v of web.results) v.counts.controls = 1;
  assert.equal(assess(smtp, row).disposition, 'resolve');
  const proof = comparison('-journey', 'journey', 'isolated').results;
  web.results.push(...proof);
  assert.equal(assess(smtp, row).disposition, 'resolve');
  web.steps.push('Isolate synthetic-password');
  assert.equal(assess(smtp, row).verdict, 'isolated-fixture');
  proof[1]!.changed = 1;
  assert.equal(assess(smtp, row).verdict, 'journey-drift');
  proof[1]!.changed = 0;
  proof[2]!.counts['css.color'] = 1;
  assert.equal(assess(smtp, row).verdict, 'journey-drift');
  web.results[8] = web.results[7]!;
  assert.equal(assess(smtp, row).disposition, 'resolve');
});

test('catalog policies are constrained, including on proposed screens and synthetic probes', () => {
  for (const [id, s] of Object.entries(entries)) {
    assert.equal(invalidPolicy(s), undefined, id);
    if (id.startsWith('probe-')) assert.equal(s.parity, undefined, id);
  }
  for (const patch of [
    { region: 'page' },
    { journey: 'unknown' },
    { reason: ' ' },
    { allowed: 'all' },
    { exception: 'chat-registration' as const },
  ]) {
    assert.ok(invalidPolicy({ ...screen, parity: { ...screen.parity!, ...patch } }));
  }
});

for(const scenario of ['report-list','report-attachments'] as const)
test('the feedback API fixture requires the isolated origin and a one-use frame handoff '+scenario, async (t) => {
  const { createServer } = await import('node:http');
  const { listen } = await import('../server.ts');
  const { session, reset } = await import('../../../fixtures/runtime/session.ts');
  const { reporterApi } = await import('./reach-feedback.ts');
  const origin = 'http://127.0.0.1:4328';
  const id = crypto.randomUUID();
  const state = session(id, 'local-review', scenario, origin).state;
  const respond = reporterApi(state);
  const server = createServer(async (req, res) => {
    const result = await respond(req);
    res.writeHead(result.status).end(Buffer.from(await result.arrayBuffer()));
  });
  t.after(() => {
    reset(id);
    server.closeAllConnections();
    server.close();
  });
  const base = (await listen(server)) + '/api/v2/support/projects/platfolio';
  const request = (path: string, token: string, body?: unknown) =>
    fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const frameNonce = crypto.randomUUID();
  assert.equal((await request('/reports', 's'.repeat(43))).status, 403);
  assert.equal(
    (await request('/embed/handoffs', 'fixture', { origin: 'https://another.example', frameNonce })).status,
    403,
  );
  const { code } = await (await request('/embed/handoffs', 'fixture', { origin, frameNonce })).json();
  const exchange = () => request('/session', code, { origin, frameNonce, handoff: code, issuer: 'private' });
  const result = await exchange();
  assert.equal(result.status, 200);
  assert.equal((await exchange()).status, 403);
  const { sessionCredential } = await result.json();
  const { items } = await (await request('/reports', sessionCredential)).json();
  assert.match(items[0].id, /^[0-9a-f-]{36}$/);
  assert.equal(
    (await (await request('/reports/' + items[0].id, sessionCredential)).json()).message,
    items[0].message,
  );
  assert.ok(state.reports.has('pf-1047'));
  if(scenario==='report-list') return;
  const file=items[0].attachments[0];
  assert.equal(file.name,'dns-check.txt');
  assert.equal(items[1].attachments,undefined);
  const download=(id:string)=>request('/reports/'+id+'/attachments/'+file.id,sessionCredential);
  const evidence=await download(items[0].id);
  assert.equal(evidence.status,200);
  assert.equal(await evidence.text(),'Expected CNAME for preview.studio.example');
  assert.equal((await download(items[1].id)).status,404);
  assert.equal((await download(items[2].id)).status,404);
  const image=items[0].attachments[1];
  assert.equal(image.name,'dns-check.png');
  assert.equal(image.mediaType,'image/png');
  assert.equal(image.screenshotRedacted,true);
  const screenshot=(id:string)=>request('/reports/'+id+'/attachments/'+image.id,sessionCredential);
  const screenshotResponse=await screenshot(items[0].id);
  assert.equal(screenshotResponse.status,200);
  assert.equal(createHash('sha256').update(new Uint8Array(await screenshotResponse.arrayBuffer())).digest('hex'),
    '60196295b74f8b0288bd296810d7126c4f1ceb00be7355c868aefd7f3738f37a');
  for(const other of items.slice(1)) assert.equal((await screenshot(other.id)).status,404);
});

test('repeat captures flag instability and never turn a failed first observation into fixture approval', () => {
  const { parity: _, ...undeclared } = screen;
  const row = changedEntry();
  row.repeats = [comparison(''), comparison('')];
  assert.equal(assess(undeclared, row).verdict, 'unstable-entry');
  assert.equal(assess(undeclared, row).disposition, 'resolve');
  row.repeats[1]!.results[0]!.changed = 1;
  assert.equal(assess(undeclared, row).verdict, 'undeclared');
});

test('persisted results require an independent, actor-specific return and all six exact comparisons', () => {
  const { parity: _, ...plain } = screen;
  const saved = { ...plain, resultActivityTeam: 'studio' };
  const evidence = (suffix = '') => {
    const baseline = comparison(suffix);
    baseline.steps = ['Filter completed actions', 'Open verified result from studio activity'];
    baseline.results.push(...comparison(suffix, 'entry', 'receipt').results);
    return baseline;
  };
  assert.equal(assess(saved, comparison('')).verdict, 'outcome-unverified');
  assert.equal(assess(saved, evidence()).disposition, 'entry');
  for (const alter of [
    (r: Result) => {
      r.steps!.shift();
    },
    (r: Result) => {
      r.steps![1] = 'Open verified result from another activity';
    },
    (r: Result) => {
      r.results.pop();
    },
    (r: Result) => {
      r.results[11] = r.results[10]!;
    },
    (r: Result) => {
      r.results[9]!.changed = 1;
    },
    (r: Result) => {
      r.results[8]!.counts.aria = 1;
    },
    (r: Result) => {
      r.errors.push('Request failure');
    },
    (r: Result) => {
      r.statuses = [403, 403];
    },
  ]) {
    const row = evidence();
    alter(row);
    assert.equal(assess(saved, row).disposition, 'resolve');
  }
  const interactive = { ...screen, resultActivityTeam: 'studio' };
  const row = changedEntry();
  assert.equal(assess(interactive, row).disposition, 'resolve');
  row.control = evidence('-control');
  assert.equal(assess(interactive, row).disposition, 'fixture');
  row.journey!.results[0]!.counts.text = 1;
  assert.equal(assess(interactive, row).disposition, 'resolve');
});

test('previous results cannot hide a regression, failed case or missing screen', async () => {
  const { compareRuns } = await import('./report.ts');
  const accepted = assess(screen, changedEntry());
  const failure = assess(screen, comparison(''));
  const before = [
    { id: 'a', assessment: failure },
    { id: 'b', assessment: failure },
    { id: 'c', assessment: accepted },
  ];
  const after = [
    { id: 'b', assessment: failure },
    { id: 'a', assessment: accepted },
    { id: 'c', assessment: failure },
  ];
  const changes = compareRuns(before, after);
  assert.deepEqual(
    changes.map((c) => [c.id, c.status]),
    [
      ['a', 'resolved'],
      ['b', 'outstanding'],
      ['c', 'regression'],
    ],
  );
  assert.throws(() => compareRuns(before, after.slice(1)), /same set/);
  assert.throws(() => compareRuns(before, [...after, after[0]!]), /duplicate/);
  assert.throws(() => compareRuns(before, [{ id: 'a', assessment: assess(screen) }]), /incomplete/);
});

test('the managed Railway repair needs the real confirmation and save after entering the token', () => {
  const id = 'managed-app-hosting-repair';
  const target = entries[id]!;
  const row = changedEntry();
  for (const part of [row, row.replay!, row.journey!, row.control!]) {
    part.id = id;
    for (const cell of part.results) cell.label = cell.label.replace(/^screen/, id);
  }
  const journey = row.journey!;
  journey.steps = ['credential @content', 'Enter synthetic workspace token'];
  assert.equal(assess(target, row).disposition, 'resolve');
  for (const [step, state] of [
    ['Check token', 'token-review'],
    ['Save replacement token', 'token-saved'],
  ] as const) {
    journey.steps.push(step);
    journey.results.push(
      ...comparison('-journey', 'journey', state).results.map((v) => ({
        ...v,
        label: v.label.replace(/^screen/, id),
      })),
    );
    if (state === 'token-review') assert.equal(assess(target, row).disposition, 'resolve');
  }
  assert.equal(assess(target, row).verdict, 'verified-fixture');
  journey.results[6]!.counts.controls = 1;
  assert.equal(assess(target, row).verdict, 'journey-drift');
});

test('external reporter grants require the exact approved origin, nonce, issuer and bearer once',async()=>{
  const {ReporterGrant,reporterOrigin}=await import('../../../fixtures/operations/external-feedback.ts');
  const grant=new ReporterGrant();
  const frameNonce=crypto.randomUUID();
  const origin=reporterOrigin;
  assert.equal(grant.issue({origin:'https://unknown.example',frameNonce}),undefined);
  const result=grant.issue({origin,frameNonce});
  assert.ok(result);
  assert.equal(grant.issue({origin,frameNonce}),undefined);
  const request={origin,frameNonce,issuer:'hub',handoff:result.code};
  const auth='Bearer '+result.code;
  for (const invalid of [{origin:'https://unknown.example'},{issuer:'private'},{handoff:'invalid'},{frameNonce:crypto.randomUUID()}])
    assert.equal(grant.redeem({...request,...invalid},auth),undefined);
  assert.equal(grant.redeem(request,null),undefined);
  assert.equal(grant.redeem(request,auth)?.sessionCredential.length,43);
  assert.equal(grant.redeem(request,auth),undefined);
});
