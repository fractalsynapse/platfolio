import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { changed, parity, type Result } from './evidence.ts';
import { assess } from './isolation.ts';
import { entries, probes } from './probes.ts';
import { requireInventory, type report } from './report.ts';

type Report = ReturnType<typeof report>;
type Row = Record<string, string>;

// The exporter always quotes every field, including empty strings. A line
// split would treat a multiline sample or explanation as another screen.
export function table(dir: string, name: string): Row[] {
  const text = readFileSync(join(dir, name), 'utf8');
  const field = /"((?:[^"]|"")*)"(,|\r\n)/y;
  let columns: string[] | undefined;
  const rows: Row[] = [];
  let row: string[] = [];
  while (field.lastIndex < text.length) {
    const offset = field.lastIndex;
    const cell = field.exec(text);
    assert.ok(cell, name + ' · invalid quoted field at ' + offset);
    row.push(cell[1]!.replaceAll('""', '"'));
    if (cell[2] === ',') continue;
    if (!columns) {
      columns = row;
      assert.equal(new Set(row).size, row.length, name + ' · duplicate column');
    } else {
      assert.equal(row.length, columns.length, name + ' · row ' + (rows.length + 2));
      rows.push(Object.fromEntries(columns.map((key, i) => [key, row[i]!])));
    }
    row = [];
  }
  assert.ok(columns && !row.length, name + ' · missing header or incomplete row');
  return rows;
}

// Compare historical outcomes as recorded, without applying today's evidence
// schema to yesterday's captures. This never authorizes a current action.
export function recordedConfirmations(viewer: NonNullable<Report['viewer']>, rows: Row[]) {
  const flags=new Set<object>();
  const csv=(value:string)=>value.replace(/^[=+@-]/,"'$&");
  let n=0;
  for (const [id,screen] of Object.entries(viewer.screens)) {
    let passed=0;
    for (const edge of screen.actions) {
      const row=rows[n++];
      assert.ok(row,'Missing historical action for '+id);
      assert.deepEqual([row.Screen,row.Kind,row.Label,row['Expected screen'],row.Web,row.Design,row.Errors],
        [id,edge.action.kind,edge.action.label,edge.action.destination,edge.result?.web.status??'',
          edge.result?.design.status??'',edge.errors.join(' | ')].map(csv),'Mismatched historical action for '+id);
      assert.ok(row.Diagnosis);
      if (row.Diagnosis==='confirmed') {
        assert.ok(edge.result?.passed && !edge.errors.length,'Missing successful result for '+id);
        passed++;
        flags.add(edge);
      }
    }
    assert.equal(passed,screen.passed,'Mismatched historical confirmations for '+id);
  }
  assert.equal(n,rows.length);
  assert.equal(n,viewer.summary.actions);
  assert.equal(flags.size,viewer.summary.passed);
  return flags;
}

function equal(label: string, actual: unknown, expected: unknown) {
  if (actual !== expected) throw Error(label + ' · expected ' + expected + ', found ' + actual);
}

// Check the exported files against the measurements, independently of the
// report's grouping, sorting, pagination and catalog-only counts.
export function verifyArtifacts(dir: string, review: Report, results: Result[]) {
  const { screens, summary, changes } = review;
  const read = (name: string) => readFileSync(join(dir, name), 'utf8');
  assert.ok(read('report.json') === JSON.stringify(review), 'report.json · wrong report data');
  const md = read('summary.md');
  for (const name of [
    'report.html',
    'screens.csv',
    'comparisons.csv',
    'source.csv',
    'page-files.csv',
    'page-revisions.csv',
    'fixture-review.csv',
    'saved-results.csv',
    ...(changes ? ['resolution.csv'] : []),
  ]) {
    assert.ok(md.includes('](' + name + ')') && existsSync(join(dir, name)), 'summary.md · missing ' + name);
  }
  equal('resolution.csv · comparison requested', existsSync(join(dir, 'resolution.csv')), !!changes);
  const ids = results.map((r) => r.id);
  requireInventory(
    'report.json',
    ids,
    screens.map((s) => s.id),
  );
  const records = new Map(results.map((r) => [r.id, r]));
  const catalog = results.filter((r) => !Object.hasOwn(probes, r.id));
  const initial = catalog.flatMap((r) => r.results.filter((v) => v.state === 'entry'));
  equal('Catalog size', summary.screens, catalog.length);
  equal('Supplemental routes', summary.probes, results.length - catalog.length);
  equal('Entry comparisons', summary.comparisons, initial.length);
  equal('Initial differences', summary.changedScreens, catalog.filter((r) => r.results.some(changed)).length);
  const decisions = new Map(results.map((r) => [r.id, assess(entries[r.id]!, r)]));
  const unresolved = [...decisions.values()].filter((d) => d.disposition === 'resolve').length;
  equal('Needs resolution', summary.unresolved, unresolved);
  for (const s of screens) {
    const r = records.get(s.id)!;
    equal(s.id + ' · supplemental route', s.probe, Object.hasOwn(probes, s.id));
    assert.deepEqual(s.assessment, decisions.get(s.id), s.id + ' · incorrect assessment');
    equal(s.id + ' · rendering', s.parity, parity(r));
    equal(s.id + ' · status', s.status, r.status);
  }
  const declared = catalog.filter((r) => entries[r.id]!.parity);
  const saved = catalog.filter((r) => entries[r.id]!.resultActivityTeam);
  for (const [name, expected] of [
    ['screens.csv', results],
    ['fixture-review.csv', declared],
    ['saved-results.csv', saved],
  ] as const) {
    const rows = table(dir, name);
    requireInventory(
      name,
      expected.map((r) => r.id),
      rows.map((r) => r.Screen!),
    );
    for (const row of rows) {
      const id = row.Screen!;
      const d = decisions.get(id)!;
      equal(name + ' · ' + id + ' · verdict', row.Verdict, d.verdict);
      if (name !== 'saved-results.csv')
        equal(name + ' · ' + id + ' · disposition', row.Disposition, d.disposition);
      else {
        const record = records.get(id)!;
        const proof = entries[id]!.parity ? record.control : record;
        equal(
          name + ' · ' + id + ' · returns',
          row['Return comparisons'],
          String(proof?.results.filter((v) => v.state === 'receipt').length ?? 0),
        );
      }
    }
  }
  const cells = new Map<string, string>();
  for (const r of results) {
    function add(record: Result | undefined, prefix: string) {
      for (const v of record?.results ?? []) {
        const key = [r.id, prefix + v.state, v.width, v.theme].join(' / ');
        assert.ok(!cells.has(key), 'Duplicate comparison · ' + key);
        cells.set(key, v.changed + ' · ' + JSON.stringify(v.counts));
      }
    }
    add(r, '');
    add(r.control, 'control ');
    add(r.replay, 'replay ');
    add(r.journey, 'journey ');
    r.repeats?.forEach((repeat, i) => add(repeat, 'repeat ' + (i + 1) + ' '));
  }
  for (const row of table(dir, 'comparisons.csv')) {
    const key = [row.Screen, row.State, row.Width, row.Theme].join(' / ');
    equal(
      'comparisons.csv · ' + key,
      row['Changed pixels'] + ' · ' + row['Changed properties'],
      cells.get(key),
    );
    cells.delete(key);
  }
  if (cells.size) throw Error('comparisons.csv · missing ' + [...cells.keys()].join(', '));
  const pairs = table(dir, 'page-files.csv').filter((r) => r['Web file']);
  requireInventory(
    'page-files.csv',
    review.tree.pairs.map((p) => p.web + ' → ' + p.design),
    pairs.map((r) => r['Web file'] + ' → ' + r['Design file']),
  );
  const revisions = table(dir, 'page-revisions.csv');
  requireInventory(
    'page-revisions.csv',
    review.revisions.rows.map((r) => r.path),
    revisions.map((r) => r['Relative page path']!),
  );
  const paths = new Map(review.revisions.rows.map((r) => [r.path, r]));
  for (const row of revisions) {
    const path = paths.get(row['Relative page path']!)!;
    equal(
      'page-revisions.csv · ' + path.path,
      row['Inventory mismatch'],
      path.inventoryMismatch ? 'yes' : 'no',
    );
    equal('page-revisions.csv · ' + path.path, row['Uncommitted files'], path.pending.join(' · '));
  }
  equal('File gate total', summary.localTreeErrors + summary.revisionErrors, summary.treeErrors);
  equal(
    'Revision gate',
    summary.revisionErrors,
    review.revisions.strict ? review.revisions.differences.length : 0,
  );
  requireInventory(
    'source.csv',
    review.findings.map((f) => f.id),
    table(dir, 'source.csv').map((r) => r['Issue ID']!),
  );
  if (changes) {
    const rows = table(dir, 'resolution.csv');
    const byId = new Map(changes.map((c) => [c.id, c]));
    requireInventory(
      'resolution.csv',
      [...byId.keys()],
      rows.map((r) => r.Screen!),
    );
    const transitions: Record<string, number> = {};
    for (const row of rows) {
      const c = byId.get(row.Screen!)!;
      const label = 'resolution.csv · ' + c.id;
      equal(label, row.Change, c.status);
      equal(label, row['Previous verdict'], c.original.verdict);
      equal(label, row['Current verdict'], decisions.get(c.id)!.verdict);
      const transition = row['Previous verdict'] + ' → ' + row['Current verdict'];
      transitions[transition] = (transitions[transition] ?? 0) + 1;
    }
    assert.deepEqual(summary.transitions, transitions, 'resolution.csv · verdict transitions');
    for (const status of ['resolved', 'outstanding', 'regression'] as const)
      equal(
        'resolution.csv · ' + status,
        summary.changes?.[status],
        rows.filter((r) => r.Change === status).length,
      );
    equal(
      'resolution.csv · unresolved',
      summary.changes!.outstanding + summary.changes!.regression,
      unresolved,
    );
  }
}

// Exercise the actual generated, standalone report in an offline browser.
// This also checks the zero-results case and probe-only runs.
export async function verifyDashboard(dir: string, { screens, summary, viewer }: Report) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ offline: true });
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(pathToFileURL(join(dir, 'report.html')).href + '#resolve');
    const count = async (filter: string, expected: number) => {
      equal('report.html · selected filter', await page.locator('#rule').inputValue(), filter);
      equal(
        'report.html · ' + filter,
        await page.locator('#count').textContent(),
        expected + (expected === 1 ? ' result' : ' results'),
      );
    };
    assert.deepEqual(errors, [], 'report.html · runtime errors: ' + errors.join(', '));
    await count('Needs resolution', summary.unresolved);
    const catalog = screens.filter((s) => !s.probe);
    const overview = (await page.locator('#overview').textContent())!.split(' · ');
    for (const value of [
      summary.screens + ' screens',
      summary.probes + ' direct route checks',
      summary.comparisons + ' entry comparisons',
    ])
      assert.ok(overview.includes(value), 'report.html · missing ' + value);
    for (const [filter, rows] of [
      ['Initial matches', catalog.filter((s) => s.assessment.disposition === 'entry')],
      ['Declared tasks', catalog.filter((s) => s.policy)],
      ['Verified fixtures', catalog.filter((s) => s.assessment.disposition === 'fixture')],
      ['Needs resolution', screens.filter((s) => s.assessment.disposition === 'resolve')],
    ] as const) {
      const button = page.locator('#review [data-filter="' + filter + '"]');
      equal(
        'report.html · ' + filter + ' badge',
        await button.locator('b').textContent(),
        rows.length.toLocaleString('en-US'),
      );
      await button.click();
      await count(filter, rows.length);
      const visible = await page.locator('#rows > details > summary').allTextContents();
      equal('report.html · ' + filter + ' visible rows', visible.length, Math.min(40, rows.length));
      for (const [i, text] of visible.entries())
        assert.ok(text.includes(' · ' + rows[i]!.id + ' · '), 'report.html · wrong row for ' + rows[i]!.id);
    }
    if (viewer) {
      const details = JSON.parse(readFileSync(join(dir, 'readiness.json'), 'utf8'));
      assert.deepEqual(details.summary, viewer.summary);
      const actions=table(dir,'actions.csv');
      recordedConfirmations(viewer,actions);
      equal('Action CSV size',actions.length,viewer.summary.actions);
      equal('Action CSV confirmations',actions.filter(row=>row.Diagnosis==='confirmed').length, viewer.summary.passed);
      assert.deepEqual(details.screens, viewer.screens);
      assert.deepEqual(details.workflows, viewer.workflows);
      requireInventory(
        'Readiness screens',
        catalog.map((s) => s.id),
        Object.keys(viewer.screens),
      );
      const rows = Object.values(viewer.screens);
      for (const [filter, total] of [
        ['Disconnected in index',new Set(Object.values(viewer.workflows).flatMap(w=>w.disconnected)).size],
        ['No confirmed path',new Set(Object.values(viewer.workflows).flatMap(w=>w.unreachable)).size],
        ['Unconfirmed actions', rows.filter((s) => s.actions.length !== s.passed).length],
        ['Layout or accessibility', rows.filter((s) => s.issues > 0).length],
      ] as const) {
        await page.locator('#rule').selectOption({ label: filter });
        await count(filter, total);
      }
    }
    assert.deepEqual(errors, [], 'report.html · runtime errors: ' + errors.join(', '));
  } finally {
    await browser.close();
  }
}
