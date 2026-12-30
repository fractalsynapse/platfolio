import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ReviewStore, current, all, reviewer } from '../../viewer/server/store.ts';
import { status } from '../../viewer/review.ts';
process.argv.push('--isolated-review-test')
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
