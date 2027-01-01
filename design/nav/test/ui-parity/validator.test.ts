import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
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
  writeFileSync(join(root, 'images/sample-1440-light-diff.png'), '');
  assert.equal(evidence(root, 'sample').status, 'unverified');
  row.results[0]!.changed = 0;
  row.status = 'match';
  const invalid = { ...row.results[0], changed: null };
  writeFileSync(
    join(root, 'screens/sample.json'),
    JSON.stringify({ ...row, results: [invalid, ...results.slice(1)] }),
  );
  assert.equal(evidence(root, 'sample').status, 'unverified');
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
        scenario !== 'managed' &&
        change?.decision &&
        path.endsWith('/' + change.plan.id) &&
        !pinned &&
        !gatewayDecision(scenario);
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
  entry.results[0]!.examples.push({ path: 'main', field: 'controls', web: 'closed', design: 'open' });
  const details = join(root, 'details', entry.results[0]!.label + '.json');
  writeFileSync(details, JSON.stringify(entry.results[0]!.examples));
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
  writeFileSync(details, '[]');
  assert.equal(classify(replay), 'failed');
  writeFileSync(details, JSON.stringify(entry.results[0]!.examples));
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

test('a shared view cannot hide missing, extra, symlinked or modified handlers or endpoint methods', async (t) => {
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { comparePages } = await import('../../pages.mjs');
  const root = mkdtempSync(join(tmpdir(), 'ui-tree-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const left = join(root, 'apps/web/src/pages');
  const right = join(root, 'design/nav/src/pages');
  for (const dir of [left, right]) mkdirSync(join(dir, 'teams'), { recursive: true });
  const view = '---\nimport Team from "@platfolio/ui/views/Team.astro";\n---\n<Team />';
  for (const dir of [left, right]) {
    writeFileSync(join(dir, 'teams/[slug].astro'), view);
    writeFileSync(join(dir, 'session.ts'), 'export function GET() { return new Response() }');
  }
  const rules = () =>
    comparePages(root)
      .issues.map((issue) => issue.rule)
      .sort();
  assert.deepEqual(rules(), []);
  rmSync(join(right, 'teams/[slug].astro'));
  writeFileSync(join(right, 'teams/[id].astro'), view);
  assert.deepEqual(rules(), ['tree.extra', 'tree.missing']);
  rmSync(join(right, 'teams/[id].astro'));
  symlinkSync(join(left, 'teams/[slug].astro'), join(right, 'teams/[slug].astro'));
  assert.deepEqual(rules(), ['tree.type']);
  rmSync(join(right, 'teams/[slug].astro'));
  writeFileSync(join(right, 'teams/[slug].astro'), view.replace('---\nimport', '---\nload();\nimport'));
  writeFileSync(
    join(right, 'session.ts'),
    '// export function GET() {}\nexport const POST = () => new Response();',
  );
  assert.deepEqual(rules(), ['tree.handler', 'tree.method']);
});

test('every page is physically paired and each issuer challenge has a real owner and an offline document', async () => {
  const { audit } = await import('./audit.ts');
  const { select } = await import('./evidence.ts');
  const a = audit();
  assert.deepEqual(a.tree.issues, []);
  const pages = a.tree.pairs.filter((pair) => pair.web.endsWith('.astro'));
  assert.equal(pages.length, a.pages);
  for (const pair of a.tree.pairs) assert.equal(pair.design, pair.web.replace('apps/web/', 'design/nav/'));
  for (const pair of pages)
    assert.ok(a.pairs.some((p) => p.web === pair.web && p.design === pair.design && p.mode === 'equivalent'));
  const issuer = a.screens.filter((s) => s.owner === 'keycloak');
  assert.ok(issuer.length > 0);
  const selection = select(a, { component: 'apps/identity/themes/platfolio/login/' });
  for (const s of issuer) {
    assert.match(s.web, /^apps\/identity\/themes\/platfolio\/login\//);
    assert.match(s.design, /^design\/fixtures\/identity\/[^/]+\.html$/);
    assert.ok(selection.ids.has(s.id));
  }
  assert.ok(a.screens.every((s) => s.web && s.design));
});

test('unpaired screens, empty captures, identical unexpected error pages and duplicate cells cannot pass', async () => {
  const { parity } = await import('./evidence.ts');
  const item: Result = {
    id: 'page',
    status: 'match',
    statuses: [200, 200],
    notes: [],
    errors: [],
    results: [],
  };
  assert.equal(parity(item), 'failed');
  for (const width of [1440, 768, 360])
    for (const theme of ['light', 'dark'])
      item.results.push({
        width,
        theme,
        label: ['page', width, theme, 'entry'].join('-'),
        state: 'entry',
        changed: 0,
        counts: {},
        examples: [],
      });
  assert.equal(parity(item), 'direct');
  assert.equal(parity({ ...item, status: 'outside' }), 'failed');
  assert.equal(parity({ ...item, statuses: [404, 404] }), 'failed');
  assert.equal(parity({ ...item, statuses: [] }), 'failed');
  assert.equal(parity({ ...item, results: [...item.results, item.results[0]!] }), 'failed');
  item.results[0]!.label = 'another-screen-1440-light-entry';
  assert.equal(parity(item), 'failed');
});

test('a complete local checkout cannot conceal an incomplete committed path or a staging-only file', async () => {
  const { comparePaths, revisionCounts } = await import('./revisions.ts');
  const candidate = new Map([
    ['index.astro', '100644'],
    ['teams/[slug].astro', '100644'],
  ]);
  const working = new Set(candidate.keys());
  const design = new Map(candidate);
  const staging = new Map(candidate);
  assert.ok(comparePaths(candidate, design, staging, working).every((row) => !row.problems.length));
  design.delete('teams/[slug].astro');
  staging.set('status.ts', '100644');
  const issues = comparePaths(
    candidate,
    design,
    staging,
    working,
    new Set(['apps/web/src/pages/index.astro']),
  );
  assert.deepEqual(
    issues.map((row) => row.path),
    ['index.astro', 'status.ts', 'teams/[slug].astro'],
  );
  assert.deepEqual(issues[0]!.problems, ['Uncommitted handler apps/web/src/pages/index.astro']);
  assert.deepEqual(issues[1]!.problems, [
    'Missing from committed web pages',
    'Missing from committed design pages',
    'No local file pair',
  ]);
  assert.deepEqual(issues[2]!.problems, ['Missing from committed design pages']);
  assert.deepEqual(revisionCounts(issues), {
    inventoryMismatches: 2,
    uncommittedPaths: 1,
    uncommittedFiles: 1,
  });
  const both = new Set(['apps/web/src/pages/index.astro', 'design/nav/src/pages/index.astro']);
  assert.deepEqual(revisionCounts(comparePaths(candidate, candidate, candidate, working, both)), {
    inventoryMismatches: 0,
    uncommittedPaths: 1,
    uncommittedFiles: 2,
  });
  staging.delete('status.ts');
  design.set('teams/[slug].astro', '120000');
  assert.ok(
    comparePaths(candidate, design, staging, working)[1]!.problems.includes('Expected a regular file'),
  );
});

test('the branch audit includes the checked out revision and every committed file pair', async () => {
  const { comparePages } = await import('../../pages.mjs');
  const { pageRevisions } = await import('./revisions.ts');
  const { pairs } = comparePages();
  const comparison = pageRevisions(pairs, 'HEAD');
  assert.equal(comparison.reference, comparison.head);
  assert.equal(comparison.rows.length, pairs.length);
  assert.ok(comparison.rows.every((row) => row.web && row.design && row.reference && row.working));
});

test('the repository gate requires one fresh full-catalog UI verification', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8'));
  const steps = (command: string) => command.split('&&').map(step => step.trim());
  assert.deepEqual(steps(scripts.verify).filter(step => step.includes('ui:verify')), ['pnpm run ui:verify']);
  assert.deepEqual(steps(scripts['ui:verify']).filter(step => step.includes('ui-parity/cli.ts')), [
    'tsx design/nav/test/ui-parity/cli.ts verify',
  ]);
});

test('observing a resolved review never substitutes another plan or authorizes it',async()=>{
  const {world}=await import('../../../fixtures/entities/world.ts');
  const {observeReview,reviewObservations}=await import('../../../fixtures/operations/decisions.ts');
  for (const scenario of Object.keys(reviewObservations) as (keyof typeof reviewObservations)[]) {
    const w=world(scenario,'http://127.0.0.1:4328');
    const event=reviewObservations[scenario];
    const {plan}=w.change!;
    const before=structuredClone(plan);
    assert.equal(observeReview(w,'unrelated'),false,scenario);
    assert.deepEqual(plan,before);
    assert.equal(observeReview(w,event),true,scenario);
    assert.equal(observeReview(w,event),false,scenario);
    assert.deepEqual(plan.blockers,[]);
    assert.equal(plan.id,before.id);
    assert.equal(plan.digest,before.digest);
    assert.deepEqual(plan.scope,before.scope);
    assert.deepEqual(plan.changes,before.changes);
    assert.equal(w.change?.approval,undefined);
    assert.equal(w.change?.operation,undefined);
  }
});
