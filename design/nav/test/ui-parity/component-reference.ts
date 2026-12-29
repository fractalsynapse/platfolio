// Import paired state counts only from a complete, Git-pinned approved capture.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { catalog } from '../../../viewer/catalog/index.ts';
import { componentCell } from './components.ts';
const [root, revision] = process.argv.slice(2);
assert.ok(root && revision && /^[a-f0-9]{9,40}$/.test(revision));
const approved = JSON.parse(
  execFileSync('git', ['show', revision + ':design/ui-approved.json'], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  }),
);
const profiles: string[][] = [];
const cells: Record<string, number> = {};
const ids = new Map<string, number>();
for (const id of Object.keys(catalog.screens)) {
  const row = JSON.parse(readFileSync(root + '/screens/' + id + '.json', 'utf8'));
  assert.equal(row.id, id);
  assert.deepEqual(row.errors, []);
  for (const width of [1440, 768, 360])
    for (const theme of ['light', 'dark']) {
      const key = id + '/' + width + '/' + theme;
      const entries = row.results.filter(
        (e: { width: number; theme: string; state: string }) =>
          e.width === width && e.theme === theme && e.state === 'entry',
      );
      assert.equal(entries.length, 1, key);
      const { audit } = entries[0];
      assert.deepEqual({ pixels: audit.pixels, semantics: audit.semantics }, approved.cells[key], key);
      const profile = componentCell(audit);
      const encoded = JSON.stringify(profile);
      if (!ids.has(encoded)) ids.set(encoded, profiles.push(profile) - 1);
      cells[key] = ids.get(encoded)!;
    }
}
assert.deepEqual(Object.keys(cells).sort(), Object.keys(approved.cells).sort());
writeFileSync(
  'design/ui-components.json',
  JSON.stringify({ revision: approved.revision, profiles, cells }, null, 2) + '\n',
  { flag: 'wx' },
);
console.log('Pinned component profiles', profiles.length, 'across', Object.keys(cells).length, 'cells');
