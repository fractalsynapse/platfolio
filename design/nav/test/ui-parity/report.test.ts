import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { audit } from './audit.ts';
import { report, requireInventory } from './report.ts';
import { recordedConfirmations, table, verifyArtifacts, verifyDashboard } from './verify-report.ts';

test('inventory errors identify every missing, unexpected and duplicate screen', () => {
  assert.throws(
    () => requireInventory('records', ['a', 'b'], ['b', 'b', 'c']),
    /duplicate b · missing a · unexpected c/,
  );
});

test('CSV verification handles multiline quoted samples and rejects truncated rows', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ui-csv-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'sample.csv');
  const header = '"Screen","Sample"\r\n';
  writeFileSync(file, header + '"a","first, ""a""\r\nsecond"\r\n');
  assert.deepEqual(table(dir, 'sample.csv'), [{ Screen: 'a', Sample: 'first, "a"\r\nsecond' }]);
  writeFileSync(file, header + '"a","truncated');
  assert.throws(() => table(dir, 'sample.csv'), /invalid quoted field/);
});

test('historical comparisons preserve recorded outcomes across evidence schema changes',()=>{
  const edge={action:{kind:'submit',label:'Save secret',destination:'saved'},errors:[],
    result:{passed:true,web:{status:'reached'},design:{status:'reached'}}};
  const review={screens:{editor:{actions:[edge],passed:1}},summary:{actions:1,passed:1}} as unknown as
    Parameters<typeof recordedConfirmations>[0];
  const row={Screen:'editor',Kind:'submit',Label:'Save secret','Expected screen':'saved',Web:'reached',
    Design:'reached',Errors:'',Diagnosis:'confirmed'};
  assert.ok(recordedConfirmations(review,[row]).has(edge));
  for(const change of [{Screen:'other'},{'Expected screen':'other'},{Diagnosis:'unconfirmed'},{Design:'missing control'}])
    assert.throws(()=>recordedConfirmations(review,[{...row,...change}]));
  assert.throws(()=>recordedConfirmations(review,[]));
  assert.throws(()=>recordedConfirmations(review,[row,row]));
  edge.result.passed=false;
  assert.throws(()=>recordedConfirmations(review,[row]));
});

test('a failed supplemental route is actionable even when no catalog screen was selected', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ui-report-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const a = audit();
  const route = a.screens.find((s) => s.probe)!;
  const failed = {
    id: route.id,
    status: 'missing',
    errors: ['No comparison result'],
    notes: [],
    results: [],
  };
  const previous = join(dir, 'previous.json');
  const generate = (prior?: string) =>
    report(dir, { ...a, screens: [route] }, [failed], { added: [], stale: [] }, 'test', prior);
  const original = generate();
  writeFileSync(previous, JSON.stringify(original));
  const current = generate(previous);
  assert.equal(current.summary.unresolved, 1);
  assert.deepEqual(current.summary.changes, { resolved: 0, outstanding: 1, regression: 0 });
  assert.deepEqual(current.summary.transitions, { 'rendering-failed → rendering-failed': 1 });
  verifyArtifacts(dir, current, [failed]);
  await verifyDashboard(dir, current);
  const resolution = join(dir, 'resolution.csv');
  writeFileSync(resolution, readFileSync(resolution, 'utf8').replace('"outstanding"', '"resolved"'));
  assert.throws(() => verifyArtifacts(dir, current, [failed]), /resolution.csv · .*expected outstanding/);
  const fresh = generate();
  verifyArtifacts(dir, fresh, [failed]);
  const csv = join(dir, 'screens.csv');
  writeFileSync(csv, readFileSync(csv, 'utf8').replace('"rendering-failed"', '"direct"'));
  assert.throws(() => verifyArtifacts(dir, fresh, [failed]), /screens.csv · .*verdict/);
  original.summary.unresolved = 0;
  writeFileSync(previous, JSON.stringify(original));
  assert.throws(() => generate(previous), /Previous report totals/);
});

test('a clean journey cannot hide the failed matched-state sample', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ui-render-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const a = audit();
  const screen = a.screens.find(s => s.scenario === 'priorities-edit')!;
  const base = { id: screen.id, notes: [], errors: [], results: [], status: 'match' };
  const example = { path: 'main/input', field: 'box', web: '10', design: '11' };
  const replay = { ...base, status: 'different', results: [{
    label: 'state', theme: 'light', width: 1440, state: 'entry', changed: 1,
    counts: { box: 1 }, examples: [example],
  }] };
  const review = report(dir, { ...a, screens: [screen] }, [{ ...base, replay, journey: base }],
    { added: [], stale: [] }, 'test');
  assert.deepEqual(review.screens[0]!.remaining, example);
  assert.deepEqual(review.screens[0]!.remainingFields, ['box', 'pixels']);
});
