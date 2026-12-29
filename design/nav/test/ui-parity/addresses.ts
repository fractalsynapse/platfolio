// Explain which sibling states cannot be distinguished at a shared location.
// Never award action credit from a direct visit.
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalog } from '../../../viewer/catalog/index.ts';
import { inputs } from './evidence.ts';
import { diagnosis, type readiness } from './readiness.ts';
import type { Inventory } from './inventory.ts';
const { values } = parseArgs({
  options: { inventory: { type: 'string' }, run: { type: 'string', default: 'test-results/ui-parity' } },
});
assert.ok(values.inventory);
const read = (dir: string, key: string) => JSON.parse(readFileSync(join(dir, key + '.json'), 'utf8'));
const manifest = read(values.inventory, 'selection');
assert.equal(manifest.kind, 'inventory');
assert.equal(manifest.signature, inputs());
assert.equal(read(values.run, 'run').signature, manifest.signature);
const evidence: ReturnType<typeof readiness> = read(values.run, 'readiness');
const reference = read(values.run, 'candidate');
const screens = Object.keys(catalog.screens);
const signature = (id: string) => reference[id + '/1440/light'].semantics;
const inventory = Object.fromEntries(
  screens.map((id) => {
    const row = read(values.inventory!, 'inventory/' + id);
    assert.deepEqual(row.errors, []);
    return [id, row.discovery as { web: Inventory; design: Inventory }];
  }),
);
const groups = new Map<string, string[]>();
const records: Record<string, unknown> = {};
for (const [source, s] of Object.entries(evidence.screens)) {
  for (const e of s.actions) {
    if (diagnosis(e) !== 'ambiguous destination') continue;
    const id = e.action.destination;
    const target = catalog.screens[id]!;
    const siblings = screens.filter((other) => other !== id && catalog.screens[other]!.url === target.url);
    const same = siblings.filter((k) => signature(k) === signature(id));
    const headings = (k: string) => JSON.stringify(inventory[k]!.design.headings);
    const controls = (k: string) => JSON.stringify(inventory[k]!.design.controls);
    const clashes = siblings.filter((k) => headings(k) === headings(id) && controls(k) === controls(id));
    const key = e.result?.differences
      ? 'different documents'
      : same.length
        ? 'identical reference'
        : clashes.length
          ? 'shared controls and headings'
          : siblings.some((k) => headings(k) === headings(id))
            ? 'distinct controls'
            : 'distinct headings';
    const row = source + ' · ' + e.action.label + ' → ' + id;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
    records[row] = {
      key,
      source,
      id,
      url: target.url,
      scenario: target.scenario,
      state: target.state,
      same,
      clashes,
      siblings: siblings.length,
      heading: e.result?.web.heading,
      expected: inventory[id]!.design.headings,
    };
  }
}
writeFileSync(join(values.inventory, 'addresses.json'), JSON.stringify(records, null, 2));
for (const [key, rows] of groups) {
  console.log(key, rows.length);
  const histogram = new Map<string, number>();
  for (const row of rows) {
    const id = row.split(' → ').at(-1)!;
    histogram.set(id, (histogram.get(id) ?? 0) + 1);
  }
  for (const [id, total] of [...histogram].sort((a, b) => b[1] - a[1]).slice(0, 6))
    console.log(' ', total, id);
}
