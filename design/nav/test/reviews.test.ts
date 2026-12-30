import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ReviewStore, current, all, reviewer } from '../../viewer/server/store.ts';
import { status } from '../../viewer/review.ts';
process.argv.push('--isolated-review-test');
const source = all[0]!;
const note = {
  op: 'save',
  ...source,
  details: {
    text: 'Move this',
    expected: '',
    blocking: true,
    scope: 'workflow',
    theme: 'light',
    viewport: 'desktop',
    width: 1440,
    priority: 'normal',
    category: 'layout',
  },
};
test('tracked review round trip and optimistic conflict', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'reviews-'));
  t.after(() => rmSync(base, { recursive: true }));
  const store = new ReviewStore(base);
  const before = store.read().version;
  const human = { human: true };
  assert.throws(() => store.save({ ...note, screen: '../bad' }, before, human));
  store.save(note, before, human);
  assert.throws(() => store.save(note, before, human), /Stale/);
  const [record] = new ReviewStore(base).read().items;
  const item = current(record!);
  assert.equal(status(undefined, [item]), 'changes-requested');
  const decision = {
    ...source,
    op: 'decide',
    confirmation: reviewer(),
    cells: ['1440/light'],
    inspected: [],
    status: 'accepted',
  };
  assert.throws(() => store.save(decision, store.read().version, human), /blocking/);
  const change = { op: 'change', id: item.id, status: 'resolved' };
  assert.throws(() => store.save(change, store.read().version), /verification/);
  store.save(
    { ...change, resolution: { summary: 'Aligned', files: ['button.ts'], verification: ['passed'] } },
    store.read().version,
  );
  assert.equal(status(undefined, store.read().items.map(current)), 'ready-for-review');
  assert.throws(() => store.save(decision, store.read().version), /Human/);
  assert.throws(() => store.save(decision, store.read().version, human), /evidence/);
  assert.throws(() => store.save({ ...change, status: 'accepted' }, store.read().version), /Human/);
  writeFileSync(join(base, 'feedback', source.workflow, 'malformed.yaml'), 'x: 1');
  assert.throws(() => store.read());
});
test('symbolic links cannot escape storage', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'reviews-'));
  t.after(() => rmSync(base, { recursive: true }));
  symlinkSync(tmpdir(), join(base, 'feedback'));
  assert.throws(() => new ReviewStore(base).read(), /symlink/);
});

import { compare } from '../../viewer/server/evidence.ts';
import { reviewStatus } from '../../viewer/status.ts';
import { cells, key } from '../../viewer/review.ts';
import { catalog } from '../../viewer/catalog/index.ts';
import { inputs } from '../../viewer/server/signature.ts';
test('confirmed coverage, provenance, scoped decisions and unchanged content', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'reviews-'));
  t.after(() => rmSync(base, { recursive: true }));
  const store = new ReviewStore(base);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-30T00:00:00Z') });
  const initial = inputs();
  const row = all.find((r) => all.some((s) => s.workflow !== r.workflow && s.screen === r.screen))!;
  const peer = all.find((s) => s.workflow !== row.workflow && s.screen === row.screen)!;
  const signature = 'a'.repeat(64);
  const proof = {
    pixels: 'b'.repeat(64),
    semantics: 'c'.repeat(64),
    components: 'd'.repeat(64),
    scenario: catalog.screens[row.screen]!.scenario!,
    signature,
  };
  const evidence = Object.fromEntries(cells.map((k) => [k, proof]));
  const decision = {
    ...row,
    op: 'decide',
    confirmation: reviewer(),
    signature,
    cells: cells.slice(0, 1),
    inspected: cells.slice(0, 1),
    status: 'accepted',
  };
  const access = { human: true, evidence };
  assert.throws(() => store.save({ ...decision, confirmation: '' }, store.read().version, access), /Confirm/);
  assert.throws(
    () => store.save({ ...decision, signature: 'f'.repeat(64) }, store.read().version, access),
    /evidence/,
  );
  store.save(decision, store.read().version, access);
  assert.equal(reviewStatus(row, store.read().reviews, [], {}), 'in-review');
  store.save({ ...decision, cells }, store.read().version, access);
  const data = store.read();
  const review = data.reviews[0]!;
  assert.equal(reviewStatus(row, data.reviews, [], {}), 'accepted');
  assert.equal(reviewStatus(peer, data.reviews, [], {}), 'unreviewed');
  assert.deepEqual(review.history.at(-1)!.inspected, cells.slice(0, 1));
  assert.deepEqual(
    compare(review, Object.fromEntries(cells.map((k) => [k, { ...proof, signature: '1'.repeat(64) }]))),
    [],
  );
  assert.equal(compare(review).length, 6);
  const changed = compare(review, { ...evidence, '768/dark': { ...proof, pixels: 'e'.repeat(64) } });
  assert.deepEqual(changed, ['768/dark · pixels']);
  assert.equal(reviewStatus(row, data.reviews, [], { [key(row)]: changed }), 're-review-required');
  store.save(
    { ...note, ...row, details: { ...note.details, scope: 'screen', blocking: false } },
    data.version,
    access,
  );
  const feedback = store.read().items.map(current);
  assert(feedback[0]!.affected.includes(key(peer)));
  assert.equal(reviewStatus(row, data.reviews, feedback, {}), 'accepted');
  store.save({ ...note, ...row }, store.read().version, access);
  const blocker = store
    .read()
    .items.map(current)
    .find((f) => f.blocking)!;
  store.save(
    {
      op: 'change',
      id: blocker.id,
      status: 'resolved',
      resolution: { summary: 'Fixed', files: ['home.astro'], verification: ['Visual match'] },
    },
    store.read().version,
  );
  assert.equal(reviewStatus(row, data.reviews, store.read().items.map(current), {}), 'ready-for-review');
  assert.equal(initial, inputs());
});

import { runReview } from '../../viewer/server/commands.ts';
test('agent commands honor context filters, preserve evidence and cannot approve', async (t) => {
  const base = mkdtempSync(join(tmpdir(), 'review-cli-'));
  t.after(() => rmSync(base, { recursive: true }));
  const store = new ReviewStore(base);
  store.save(note, store.read().version, { human: true });
  const item = () => current(store.read().items[0]!);
  const id = item().id;
  const run = (...args: string[]) => runReview(store, ['feedback', ...args], () => {});
  const other = all.find((c) => c.screen !== source.screen)!;
  await assert.rejects(run('--screen', other.screen, '--resolve', id), /outside/);
  await assert.rejects(run('--component', 'unknown', '--claim', id), /outside/);
  await assert.rejects(run('--claim', id, '--next'), /Select/);
  await assert.rejects(run('--accept', id), /Unknown option/);
  assert.equal(item().status, 'open');
  await runReview(store, ['feedback', '--next', '--workflow', source.workflow], (value) =>
    assert.deepEqual(value, item()),
  );
  await run('--claim', id);
  assert.equal(item().status, 'in-progress');
  await run('--decision', id, '--reason', 'Which alignment?');
  assert.equal(item().reason, 'Which alignment?');
  await run('--resolve', id, '--summary', 'Aligned', '--file', 'button.ts', '--verified', 'passed');
  assert.deepEqual(item().resolution?.verification, ['passed']);
  await run('--reopen', id);
  assert.equal(item().status, 'reopened');
  assert.equal(store.read().items[0]!.history.length, 5);
});
