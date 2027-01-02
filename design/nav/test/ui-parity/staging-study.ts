import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { existsSync } from 'node:fs';
import { inputs } from './evidence.ts';
import { isolatedCapture } from './network.ts';
// #288: identify exactly which approved controls and displays changed in the staging merge.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalog } from '../../../viewer/catalog/index.ts';
import { regression } from './readiness.ts';
import { componentCell, compareComponents, type ComponentMatrix } from './components.ts';

const [prior, merged] = process.argv.slice(2);
assert.ok(prior && merged);
const read = (...path: string[]) => JSON.parse(readFileSync(join(...path), 'utf8'));
assert.equal(
  read(prior, 'run.json').signature,
  '9487df2004a9302f091d5090117e006dab29a3d9023f89e782ead6235bd1dcae',
);
assert.equal(
  read(merged, 'run.json').signature,
  'e4d10a46f2f9aeadedf2ec7348560cbd861a38e2fd774722c3e7cf663dd474b8',
);
const revision = execFileSync('git', ['rev-parse', 'b09a8c42d^{commit}'], { encoding: 'utf8' }).trim();
const atMerge = (name: string) =>
  JSON.parse(
    execFileSync('git', ['show', revision + ':design/' + name + '.json'], {
      encoding: 'utf8',
      maxBuffer: 16777216,
    }),
  );
const reference = atMerge('ui-approved'),
  components = atMerge('ui-components');
assert.equal(
  execFileSync(
    'git',
    [
      'diff',
      '--name-only',
      revision,
      '--',
      'packages',
      'apps',
      'integrations',
      'design/fixtures',
      'design/nav/src',
      'pnpm-lock.yaml',
    ],
    { encoding: 'utf8' },
  ),
  '',
);
for (const dir of [prior, merged]) {
  const report = read(dir, 'report.json');
  for (const id of Object.keys(catalog.screens)) {
    const rows = report.screens.filter((s: { id: string }) => s.id === id);
    assert.equal(rows.length, 1, id);
    assert.ok(['entry', 'fixture'].includes(rows[0].assessment.disposition), id);
  }
}
const before = read(prior, 'candidate.json'),
  after = read(merged, 'candidate.json');
assert.deepEqual(regression(reference.cells, before), {});
const delta = regression(before, after);
const ids = [...new Set(Object.keys(delta).map((key) => key.split('/')[0]!))];
const current: ComponentMatrix = {},
  original: ComponentMatrix = {};
const groups = new Map<string, string[]>();
for (const id of ids) {
  const screen = catalog.screens[id]!;
  const entries = (dir: string, baseline: typeof before, result: ComponentMatrix) => {
    const row = read(dir, 'screens', id + '.json');
    assert.equal(row.id, id);
    assert.deepEqual(row.errors, [], id);
    const entries = row.results.filter((cell: { state: string }) => cell.state === 'entry');
    assert.equal(entries.length, 6, id);
    for (const cell of entries) {
      const key = id + '/' + cell.width + '/' + cell.theme;
      assert.ok(!result[key], key);
      assert.deepEqual(baseline[key], { pixels: cell.audit.pixels, semantics: cell.audit.semantics }, key);
      for (const side of ['web', 'design']) assert.deepEqual(cell.audit[side].problems, [], key);
      result[key] = componentCell(cell.audit);
      if (dir === prior) assert.deepEqual(components.profiles[components.cells[key]], result[key], key);
    }
    return row;
  };
  entries(prior, before, original);
  const row = entries(merged, after, current);
  const types = [
    ...new Set(
      Object.keys(current)
        .filter((k) => k.startsWith(id + '/'))
        .map((k) => delta[k]?.join('+') ?? 'unchanged'),
    ),
  ];
  const key =
    screen.page +
    ' ' +
    types.join('/') +
    ' ' +
    (row.results.some((c: { changed: number }) => c.changed) ? 'fixture' : 'direct');
  groups.set(key, [...(groups.get(key) ?? []), id]);
}
const changed = compareComponents(original, current);
console.log(
  ids.length,
  'screens',
  Object.keys(delta).length,
  'cells',
  Object.keys(changed).length,
  'component cells',
);
for (const [group, members] of groups) console.log(group, members.length);
writeFileSync(
  join(merged, 'affected.json'),
  JSON.stringify({ ids, groups: Object.fromEntries(groups), delta, changed }, null, 2) + '\n',
);
const out = process.argv[4];
const focused = process.argv[5];
const selection = focused ? [focused] : ids;
if (focused) assert.ok(ids.includes(focused));
if (out && !existsSync(join(out, 'study.json'))) {
  const signature = inputs();
  isolatedCapture(
    ['exec', 'tsx', 'design/nav/test/ui-parity/browser.ts', out, '--staging-study'],
    selection,
    new Set(),
  );
  assert.equal(signature, inputs());
  writeFileSync(join(out, 'study.json'), JSON.stringify({ ids: selection, signature }));
}
if (out) {
  assert.deepEqual(read(out, 'study.json'), { ids: selection, signature: inputs() });
  const attribution: Record<string, string[]> = {},
    exceptions: Record<string, string[]> = {};
  for (const id of selection) {
    const row = read(out, 'screens', id + '.json');
    assert.equal(row.id, id);
    assert.deepEqual(row.errors, [], id);
    for (const width of [1440, 768, 360])
      for (const theme of ['light', 'dark']) {
        const key = id + '/' + width + '/' + theme;
        const cells = row.results.filter(
          (c: { label: string }) => c.label === id + '-' + width + '-' + theme + '-entry',
        );
        assert.equal(cells.length, 1, key);
        const { previous, audit } = cells[0]!;
        const issues: string[] = [];
        for (const k of ['pixels', 'semantics']) {
          if (previous[k] !== before[key][k]) issues.push('prior ' + k);
          if (audit[k] !== after[key][k]) issues.push('merged ' + k);
        }
        for (const side of ['web', 'design']) assert.deepEqual(audit[side].problems, [], key);
        assert.deepEqual(componentCell(audit), current[key], key);
        const projected = componentCell({ web: previous.design, design: previous.design });
        const forDesign = (s: string) => s.startsWith('design ');
        assert.deepEqual(projected.filter(forDesign), original[key]!.filter(forDesign), key);
        if (!previous.reasons.length) issues.push('missing cause');
        if (issues.length) (exceptions[id] ??= []).push(width + '/' + theme + ' ' + issues.join(','));
        attribution[key] = previous.reasons;
      }
  }
  writeFileSync(join(out, 'attribution.json'), JSON.stringify({ attribution, exceptions }, null, 2) + '\n');
  console.log(
    'Unexplained screens',
    Object.keys(exceptions).length,
    Object.entries(exceptions)
      .slice(0, 12)
      .map(([id, list]) => [id, list[0]]),
  );
  assert.deepEqual(Object.keys(exceptions), []);
  if (!focused) {
    assert.equal(Object.keys(delta).length, 1500);
    assert.equal(Object.keys(changed).length, 168);
    assert.equal(Object.keys(attribution).length, Object.keys(delta).length);
    const audit: Record<string, unknown> = {};
    for (const key of Object.keys(delta)) {
      assert.ok(attribution[key]?.length, key);
      const profile = current[key]!;
      let n = components.profiles.findIndex((entry: string[]) => isDeepStrictEqual(profile, entry));
      if (n === -1) n = components.profiles.push(profile) - 1;
      audit[key] = {
        causes: attribution[key],
        before: before[key],
        priorProfile: components.cells[key],
        after: after[key],
        profile: n,
      };
      components.cells[key] = n;
      reference.cells[key] = after[key];
    }
    reference.presentationRevisions.push({
      revision,
      screens: ids,
      reason:
        'Staging reconciliation #777: Priority credits navigation, invoices, monthly quotes, contributor scroll, proposal links and coverage receipts.',
    });
    // Candidates only. Never mutate the checked-in references.
    for (const [name, data] of [
      ['ui-approved', reference],
      ['ui-components', components],
      ['credit-audit', audit],
    ] as const)
      writeFileSync(join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
  }
}
