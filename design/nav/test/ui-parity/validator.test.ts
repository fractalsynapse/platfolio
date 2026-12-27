import assert from 'node:assert/strict';
import test from 'node:test';
import { routePattern, specificity } from '../../../viewer/catalog/targets.ts';
import { analyze, type Issue } from './source.ts';
import { compareHandlers, fingerprint } from './audit.ts';
import { compare } from './inspect.ts';
import { baseline, compareBaseline, missingMatrix, type Result } from './evidence.ts';

const a = 'apps/web/src/pages/index.astro',
  b = 'design/nav/src/pages/index.astro';
function pair(left: string, right: string) {
  return compareHandlers(a, b, analyze(a, left), analyze(b, right));
}
test('compare resolved views independent of local aliases, data loaders, comments and parameter values', () => {
  const left =
    '---\nimport X from "@platfolio/ui/views/Home.astro";\nconst data=await load();\n---\n<X title="Hello" rows={data} />';
  const right =
    '---\nimport Y from "../../../../packages/ui/src/views/Home.astro";\n---\n<!-- test --><Y rows={sample} title="Example" />';
  assert.equal(pair(left, right).mode, 'equivalent');
  assert.equal(pair(left, right.replace('Home.astro', 'Members.astro')).mode, 'diverges');
  assert.equal(
    pair(
      left,
      '---\nimport Index from "../../../../apps/web/src/pages/index.astro";\n---\n<Index preview={true} />',
    ).mode,
    'delegates',
  );
});
test('structural compare keeps nesting, guards, slots, static copy and hydration', () => {
  const original = '<Shell>{ready && <Panel client:load slot="aside"><b>Welcome</b></Panel>}</Shell>';
  for (const variant of [
    original.replace('ready', 'pending'),
    original.replace('aside', 'context'),
    original.replace('client:load', 'client:idle'),
    original.replace('Welcome', 'Help'),
    original.replace('<b>', '<b><i></i>'),
  ])
    assert.equal(pair(original, variant).mode, 'diverges', variant);
});
test('CSS and script source rules distinguish tokens, presence, breakpoints and color literals', () => {
  const raw =
    '<p style="color: red">Hello</p>\n<style>/* #eee */@container (width < 45rem) {p{color:#456;gap:2rem}}</style>';
  const issues = analyze(a, raw).issues;
  for (const rule of [
    'ui.page-copy',
    'ui.page-markup',
    'css.inline',
    'css.local',
    'css.dimension',
    'css.breakpoint',
    'css.color',
  ])
    assert.ok(
      issues.some((i) => i.rule === rule),
      rule,
    );
  assert.equal(issues.filter((i) => i.rule === 'css.color').length, 1);
  assert.equal(analyze('packages/ui/src/styles/palette.css', ':root{--color:#456}').issues.length, 0);
  assert.ok(
    analyze('apps/web/src/a.tsx', '<p style={{color:"red"}} />').issues.some((i) => i.rule === 'css.inline'),
  );
});
test('flag artwork and design runtime dependencies without blocking API contracts', () => {
  const issues = analyze(
    a,
    '---\nimport "solitary";\nimport "../../../../design/openapi.yaml?raw";\nimport "../../../../design/fixtures/runtime/session.ts";\n---\n<img src="/logo.png">',
  ).issues;
  assert.equal(issues.filter((i) => i.rule === 'boundary.design').length, 1);
  assert.ok(issues.some((i) => i.rule === 'asset.origin'));
  assert.ok(
    analyze('packages/ui/src/x.ts', 'import("@platfolio/ui/assets/not-there.svg")').issues.some(
      (i) => i.rule === 'asset.missing',
    ),
  );
});
test('fixed pages take priority over a matching dynamic runner or connection path', () => {
  for (const page of [
    'connections/server-runners/index',
    'connections/server-runners/access',
    'connections/server-runners/fabrics/index',
  ]) {
    const routes = ['connections/[id]', 'connections/server-runners/[runnerId]', page];
    const path = '/' + page.replace(/\/index$/, '');
    assert.equal(
      routes.sort(specificity).find((r) => routePattern(r).test(path)),
      page,
    );
  }
  assert.ok(!routePattern('docs/[article]').test('/docs/a/b'));
});
test('moving lines is stable, extra instances and resolved debt are visible', () => {
  const issue: Issue = { file: a, line: 1, rule: 'css.inline', severity: 'error', detail: 'p color:red' };
  const known = baseline(fingerprint([issue]));
  assert.deepEqual(compareBaseline(fingerprint([{ ...issue, line: 12 }]), known), { added: [], stale: [] });
  assert.equal(compareBaseline(fingerprint([issue, issue]), known).added.length, 1);
  assert.equal(compareBaseline([], known).stale.length, 1);
});
test('report semantic and numeric style changes even when pixels are identical', () => {
  const web = {
    nodes: {
      '@page': { structure: 'main', controls: '', text: 'a', style: 'red|10px', assets: '', box: '' },
    },
    css: ['color', 'margin'],
    theme: 'light',
    width: 360,
    title: '',
    aria: '',
  };
  const design = structuredClone(web);
  design.nodes['@page'].style = 'blue|12px';
  design.nodes['@page'].controls = 'disabled';
  assert.deepEqual(
    compare(web, design).map((d) => d.field),
    ['controls', 'css.color', 'css.margin'],
  );
});
test('an interaction capture cannot stand in for a missing viewport', () => {
  const result: Result = {
    id: 'a',
    status: 'match',
    errors: [],
    notes: [],
    results: [
      { width: 360, theme: 'dark', state: 'theme-menu', label: 'a', counts: {}, changed: 0, examples: [] },
    ],
  };
  assert.equal(missingMatrix(result).length, 6);
  result.results[0]!.state = 'entry';
  assert.equal(missingMatrix(result).length, 5);
});

test('primary evidence is retained when a control matches and missing files fail closed', async (t) => {
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { evidence } = await import('./evidence.ts');
  const root = mkdtempSync(join(tmpdir(), 'ui-evidence-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['screens', 'controls']) mkdirSync(join(root, dir));
  const results = [1440, 768, 360].flatMap((width) =>
    ['light', 'dark'].map((theme) => ({
      width,
      theme,
      state: 'entry',
      label: 'sample-' + width + '-' + theme,
      counts: {},
      changed: 0,
      examples: [],
    })),
  );
  const row: Result = { id: 'sample', status: 'match', errors: [], notes: [], results };
  writeFileSync(join(root, 'controls/sample.json'), JSON.stringify(row));
  row.status = 'different';
  row.results[0]!.changed = 2;
  writeFileSync(join(root, 'screens/sample.json'), JSON.stringify(row));
  assert.equal(evidence(root, 'sample').status, 'unverified');
  mkdirSync(join(root, 'images'));
  for (const name of ['web', 'design', 'diff'])
    writeFileSync(join(root, 'images/sample-1440-light-' + name + '.png'), 'sample');
  const observed = evidence(root, 'sample');
  assert.equal(observed.status, 'initializer');
  assert.equal(observed.results[0]?.changed, 2);
  assert.equal(observed.control?.results[0]?.changed, 0);
});

test('application documents retain a separately audited operator route', async () => {
  const { audit } = await import('./audit.ts');
  const { screens, pairs, findings } = audit();
  const hosts = pairs.filter((pair) => pair.mode === 'external');
  assert.deepEqual(hosts.map((pair) => pair.design.split('/').pop()).sort(), [
    'enroll.astro',
    'report-host.astro',
  ]);
  for (const host of hosts) {
    assert.equal(host.web, '');
    assert.ok(host.to.components.length > 0);
    for (const id of host.screens) {
      const screen = screens.find((s) => s.id === id)!;
      assert.match(screen.url, /^\/external\//);
      assert.match(screen.gateway!, /^\/dashboard\//);
      assert.equal(screen.host, host.design);
      const route = pairs.find((p) => p.web === screen.web && p.design === screen.design);
      assert.ok(route);
      assert.ok(route.screens.includes(id));
      assert.ok(route.web.startsWith('apps/web/src/pages/'));
      assert.ok(route.mode === 'equivalent' || route.mode === 'shared');
    }
  }
  // Any new structural divergence must be resolved, even if someone regenerates the baseline.
  assert.deepEqual(
    findings.filter((issue) => issue.severity === 'error'),
    [],
  );
});

test('the impact graph follows the actual fixture handler for every plan and operation', async () => {
  const { catalog } = await import('../../../viewer/catalog/index.ts');
  const { alternatePage } = await import('../../../viewer/catalog/targets.ts');
  const { gatewayDecision } = await import('../../../fixtures/scenarios/decisions.ts');
  const { session, reset } = await import('../../../fixtures/runtime/session.ts');
  for (const [id, screen] of Object.entries(catalog.screens)) {
    const path = screen.url?.split('?')[0];
    if (!path || !/^\/dashboard\/(changes|operations)\//.test(path)) continue;
    const scenario = screen.scenario!;
    const run = session(id, id, scenario, 'http://127.0.0.1:4328');
    try {
      const change = run.state.change;
      const pinned = change?.plan.action === 'redeploy' && change.plan.expected;
      const decision =
        change?.decision && path.endsWith('/' + change.plan.id) && !pinned && !gatewayDecision(scenario);
      const target = path.startsWith('/dashboard/operations/') ? 'operation-decision' : 'decision';
      assert.equal(alternatePage(screen), decision ? target : undefined, id);
    } finally {
      reset(id);
    }
  }
});

test('equivalent inputs require independent complete replay evidence even on a proposed screen', async (t) => {
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { withState, parity } = await import('./evidence.ts');
  const root = mkdtempSync(join(tmpdir(), 'ui-states-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['screens', 'states', 'details']) mkdirSync(join(root, dir));
  const results = [1440, 768, 360].flatMap((width) =>
    ['light', 'dark'].map((theme) => ({
      label: 'sample-state-' + width + '-' + theme + '-entry',
      width,
      theme,
      state: 'entry',
      changed: 0,
      counts: {},
      examples: [],
    })),
  );
  const replay: Result = {
    id: 'sample',
    status: 'match',
    mode: 'inputs',
    errors: [],
    notes: [],
    results,
    statuses: [200, 200],
  };
  const entry = structuredClone(replay);
  entry.status = 'proposed';
  entry.mode = 'entry';
  for (const item of entry.results) item.label = item.label.replace('-state-', '-');
  entry.results[0]!.counts['controls'] = 1;
  writeFileSync(join(root, 'details', entry.results[0]!.label + '.json'), '[]');
  writeFileSync(join(root, 'screens/sample.json'), JSON.stringify(entry));
  const read = () => withState(root, 'sample');
  const classify = (row: Result) => {
    writeFileSync(join(root, 'states/sample.json'), JSON.stringify(row));
    return parity(read());
  };
  assert.equal(parity(read()), 'failed');
  assert.equal(classify({ ...replay, results: results.slice(1) }), 'failed');
  assert.equal(classify({ ...replay, mode: 'entry' }), 'failed');
  assert.equal(classify({ ...replay, statuses: [403, 200] }), 'failed');
  assert.equal(classify({ ...replay, errors: ['Missing fixture'] }), 'failed');
  assert.equal(classify(replay), 'inputs');
  assert.equal(read().status, 'proposed');
  assert.deepEqual(read().results, entry.results);
  assert.equal(classify({ ...replay, mode: 'controls' }), 'controls');
  replay.results[0]!.changed = 1;
  assert.equal(classify(replay), 'failed');
  replay.results[0]!.changed = 0;
  replay.results[0]!.counts['aria'] = 1;
  writeFileSync(join(root, 'details', replay.results[0]!.label + '.json'), '[]');
  assert.equal(classify(replay), 'failed');
});

test('the state adapter reads a fresh projection, bound to the current installation and screen', async () => {
  const { catalog } = await import('../../../viewer/catalog/index.ts');
  const { context, session, reset } = await import('../../../fixtures/runtime/session.ts');
  const { serverInputs } = await import('./inputs.ts');
  for (const scenario of [
    'admin-current',
    'review-agent-grant',
    'admin-key-issued',
    'domains-review',
    'priorities-edit',
    'job-activate-field-notes-021',
  ] as const) {
    const [id, screen] = Object.entries(catalog.screens).find(([, s]) => s.scenario === scenario)!;
    const run = session(crypto.randomUUID(), id, scenario, 'http://127.0.0.1:4328');
    try {
      await context.run(run, async () => {
        await assert.rejects(serverInputs('/dashboard/account'), /Unexpected request/);
        const { pageInputs, workspaceOutcome } = await serverInputs(screen.url!);
        if (scenario === 'admin-current') assert.ok(workspaceOutcome);
        else assert.equal(Object.keys(pageInputs).length, 1, scenario);
        assert.ok(!run.state.traces.some((t) => t.issue));
      });
    } finally {
      reset(run.id);
    }
  }
});

test('an unavailable invitation leaves capture available outside feedback scenarios', async () => {
  const { catalog } = await import('../../../viewer/catalog/index.ts');
  const { session, reset, context } = await import('../../../fixtures/runtime/session.ts');
  const { serverInputs } = await import('./inputs.ts');
  for (const scenario of ['unavailable', 'report-unavailable', 'report-unsupported'] as const) {
    const [id, screen] = Object.entries(catalog.screens).find(([, s]) => s.scenario === scenario)!;
    const run = session(crypto.randomUUID(), id, scenario, 'http://127.0.0.1:4328');
    try {
      const { pageInputs } = await context.run(run, () => serverInputs(screen.url!));
      assert.equal(pageInputs.captureIssue, scenario === 'unavailable' ? undefined : scenario.slice(7));
    } finally {
      reset(run.id);
    }
  }
});
