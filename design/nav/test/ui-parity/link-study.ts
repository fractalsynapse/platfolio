// Counterfactual review for the operation plan affordance. Output candidates
// only. Never write approved references or replace verification captures.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { catalog } from '../../../viewer/catalog/index.ts';
import { inputs } from './evidence.ts';
import { componentCell } from './components.ts';
import type { Quality } from './quality.ts';

const out = process.argv[2];
assert.ok(out && !existsSync(join(out, 'report.json')));
const source = inputs();
const guide = process.argv.includes('--guide');
const setup=process.argv.includes('--setup-links');
const reconnect=process.argv.includes('--reconnected');
const editions = process.argv.includes('--editions');
const proposals = process.argv.includes('--proposals');
const promotion = process.argv.includes('--promotion');
const ids = Object.keys(catalog.screens).filter((id) =>
  setup ? catalog.screens[id]!.page==='configuration' && catalog.screens[id]!.url?.includes('setup=') :
  reconnect ? catalog.screens[id]!.scenario==='review-deploy-workbench-staging-041-resumed' :
  editions ? catalog.screens[id]!.page==='team-proposal-priorities' :
  proposals ? ['proposals','proposal','team-proposals'].includes(catalog.screens[id]!.page) :
  promotion ? catalog.screens[id]!.page==='operation' && catalog.screens[id]!.scenario?.startsWith('promotion-') :
  catalog.screens[id]!.url?.startsWith(guide ? '/docs/' : '/dashboard/operations/'),
);
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
if (process.argv[3] === '--recorded') {
  assert.equal(read(join(out, 'source.json')), source);
} else {
  mkdirSync(out, { recursive: true });
  execFileSync('pnpm', ['exec', 'tsx', 'design/nav/test/ui-parity/browser.ts', out, '--link-study', ...ids], {
    stdio: 'inherit',
  });
  assert.equal(source, inputs());
  writeFileSync(join(out, 'source.json'), JSON.stringify(source));
}
const reference = read('design/ui-approved.json');
const components = read('design/ui-components.json');
const changed = new Set<string>();
const failures: Record<string, string[]> = {};
for (const id of ids) {
  const row = read(join(out, 'screens', id + '.json'));
  assert.deepEqual(row.errors, [], id);
  for (const width of [1440, 768, 360])
    for (const theme of ['light', 'dark']) {
      const key = id + '/' + width + '/' + theme;
      const cells = row.results.filter(
        (c: { width: number; theme: string; state: string }) =>
          c.width === width && c.theme === theme && c.state === 'entry',
      );
      assert.equal(cells.length, 1, key);
      const { audit, previous, href } = cells[0];
      const { pixels, semantics } = audit;
      const before = reference.cells[key];
      if (isDeepStrictEqual({ pixels, semantics }, before)) continue;
      const fail = (reason: string) => {
        (failures[reason] ??= []).push(key);
      };
      if (!previous || previous.pixels !== before.pixels || previous.semantics !== before.semantics) {
        fail('unexplained change');
        continue;
      }
      if ((promotion || editions) && (cells[0].changed!==0 || Object.keys(cells[0].counts).length)) {
        fail('unequal promotion views');
        continue;
      }
      if (audit.web.problems.length || audit.design.problems.length) {
        fail('quality');
        continue;
      }
      const prior = components.profiles[components.cells[key]];
      if (reconnect) {
        if (cells[0].changed!==0 || Object.keys(cells[0].counts).length ||
            !isDeepStrictEqual(componentCell(audit),prior) || !isDeepStrictEqual(previous.design,audit.design)) {
          fail('unexpected provider recovery difference');
          continue;
        }
        reference.cells[key]={pixels,semantics};
        changed.add(key);
        continue;
      }
      if (setup && (cells[0].count!==1 || cells[0].changed!==0 || Object.keys(cells[0].counts).length)) {
        fail('unexpected setup difference');
        continue;
      }
      if (proposals || setup) {
        if (pixels!==before.pixels || !isDeepStrictEqual(componentCell(audit),prior) ||
            !isDeepStrictEqual(previous.design,audit.design)) {
          fail('unexpected proposal display change');
          continue;
        }
        reference.cells[key]={pixels,semantics};
        changed.add(key);
        continue;
      }
      const removeLink = (quality: Quality) => {
        const controls = { ...quality.controls };
        const name = guide ? 'document/a enabled' : 'content/a enabled';
        if (!controls[name]) return quality;
        controls[name] -= editions ? 2 : 1;
        if (controls[name] === 0) delete controls[name];
        return { ...quality, controls };
      };
      if (
        !isDeepStrictEqual(componentCell({ design: previous.design, web: removeLink(audit.web) }), prior) ||
        !isDeepStrictEqual(removeLink(audit.design), previous.design)
      ) {
        fail('unexpected component change');
        continue;
      }
      const action = catalog.screens[id]!.actions?.find(
        (a) => promotion ? !!a.progressEvent || a.label==='Deployment history' : a.label === (guide ? 'Help and documentation' : 'View plan'),
      );
      if ((promotion && !action) || (!editions && action && catalog.screens[action.destination]!.url !== href)) {
        fail('wrong plan');
        continue;
      }
      const next = componentCell(audit);
      let n = components.profiles.findIndex((p: string[]) => isDeepStrictEqual(p, next));
      if (n < 0) n = components.profiles.push(next) - 1;
      components.cells[key] = n;
      reference.cells[key] = { pixels, semantics };
      changed.add(key);
    }
}
console.log(editions ? 'Revision screens' : proposals ? 'Proposal screens' : guide ? 'Guide screens' : 'Operation screens', ids.length, 'proven link changes', changed.size);
for (const [name, cells] of Object.entries(failures)) console.log(name, cells.length, cells[0]);
writeFileSync(join(out, 'proof.json'), JSON.stringify({ changed: [...changed], failures }, null, 2));
assert.equal(Object.keys(failures).length, 0);
assert.ok(changed.size);
if (reconnect) assert.equal(changed.size,6);
if (editions) assert.equal(changed.size,3*6);
if (promotion) assert.equal(changed.size,4*6);
reference.presentationRevisions = [
  ...(reference.presentationRevisions ?? []),
  {
    revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    reason: setup ? 'Resolve release notes in the active team. Inverting only that URL restores prior semantics with identical pixels and components.' : reconnect ? 'Show verified provider recovery evidence on the resumed staging plan. Removing only that status restores the prior pixels and semantics.' : editions ? 'Shared public revision history on team priority details. Removing only the revision region restores prior pixels and semantics.' : proposals ? 'Canonical Active tracker links. Restoring only delivery=active reproduces prior semantics with identical pixels and components.' : promotion ? 'Shared promotion progress refresh and production history links. Removing the sole added link reproduces each prior reference.' : guide
      ? 'Documentation index link in the shared Starlight article. Removing it reproduces the previous pixels and semantics.'
      : 'View plan link on authorized operations. Removing the link reproduces the prior pixels and semantics.',
    screens: [...new Set([...changed].map((key) => key.split('/')[0]))],
  },
];
for (const [name, value] of [
  ['ui-approved', reference],
  ['ui-components', components],
] as const)
  writeFileSync(join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n');
