import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { catalog, type Catalog } from '../../../viewer/catalog/index.ts';
import { inputs } from './evidence.ts';
import { requireInventory } from './report.ts';
import { entries } from './probes.ts';

// Explicit, create-only import from an approved local Git revision. The
// verifier never updates its own reference or accepts an incomplete matrix.
const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const ref = process.argv[2];
assert.ok(ref && /^[a-f0-9]{9,40}$/.test(ref), 'Provide an approved commit ID');
const revision = git('rev-parse', '--verify', ref + '^{commit}').trim();
const paths = [
  'apps',
  'packages',
  'integrations',
  'pnpm-lock.yaml',
  'design',
  'pnpm-workspace.yaml',
  ':(exclude)design/nav/test/ui-parity/**',
  ':(exclude)design/nav/test/server.ts',
  ':(exclude)design/viewer/catalog/check.ts',
  ':(exclude)design/index.yaml',
  ':(exclude)design/ui-approved.json',
  ':(exclude)design/viewer/catalog/index.ts',
];
for (const files of [
  git('diff', '--name-only', revision, '--', ...paths),
  git('ls-files', '--others', '--exclude-standard', '--', ...paths),
])
  assert.equal(files, '', 'Changed product files: ' + files);
const before: Catalog = parse(git('show', revision + ':design/index.yaml'));
for (const screen of Object.values(before.screens))
  for (const action of screen.actions ?? []) action.kind ??= 'open';
assert.deepEqual(before, catalog, 'The product catalog must match the source revision');
const loader = 'design/viewer/catalog/index.ts';
const runtime = (text: string) =>
  ts.transpileModule(text, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, removeComments: true },
  }).outputText;
assert.equal(runtime(git('show', revision + ':' + loader)), runtime(readFileSync(loader, 'utf8')));
const manifest = (text: string) => {
  const pkg = JSON.parse(text);
  for (const key of Object.keys(pkg.scripts))
    if (key.startsWith('ui:') || key === 'verify') delete pkg.scripts[key];
  return pkg;
};
assert.deepEqual(
  manifest(git('show', revision + ':package.json')),
  manifest(readFileSync('package.json', 'utf8')),
);
console.log('Verified unchanged product source, fixture data and catalog at', revision);
if (process.argv[3] === '--check-source') process.exit(0);
const read = (file: string) => JSON.parse(readFileSync('test-results/ui-parity/' + file + '.json', 'utf8'));
const run = read('run');
assert.equal(run.signature, inputs(), 'Stale capture inputs');
requireInventory('Captured catalog', Object.keys(entries), run.ids);
const cells: Record<string, unknown> = {};
for (const id of Object.keys(catalog.screens)) {
  const entry = read('screens/' + id);
  assert.equal(entry.id, id);
  assert.deepEqual(entry.errors, [], id);
  for (const width of [1440, 768, 360])
    for (const theme of ['light', 'dark']) {
      const key = id + '/' + width + '/' + theme;
      const rows = entry.results.filter(
        (cell: { width: number; theme: string; state: string }) =>
          cell.width === width && cell.theme === theme && cell.state === 'entry',
      );
      assert.equal(rows.length, 1, key);
      const { pixels, semantics } = rows[0].audit;
      assert.match(pixels, /^[0-9a-f]{64}$/, key);
      assert.match(semantics, /^[0-9a-f]{64}$/, key);
      cells[key] = { pixels, semantics };
    }
}
const output =
  process.argv[3] === '--candidate'
    ? 'test-results/ui-parity/reference-candidate.json'
    : 'design/ui-approved.json';
writeFileSync(output, JSON.stringify({ revision, cells }, null, 2) + '\n', { flag: 'wx' });
console.log('Created reference', revision, Object.keys(cells).length, 'cells');
