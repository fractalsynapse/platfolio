// Suggest only links independently exposed by both browsers. Never replace
// an action, change its destination, or infer that a submission is a link.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import assert from 'node:assert/strict';
import { catalog } from '../../../viewer/catalog/index.ts';
import type { Inventory } from './inventory.ts';
import { reachable } from './readiness.ts';
import { inputs } from './evidence.ts';

const { values } = parseArgs({
  options: {
    inventory: { type: 'string', default: 'test-results/ui-repair' },
    write: { type: 'boolean' },
    workflow: { type: 'string' },
  },
});
const root = values.inventory;
const read = (f: string) => JSON.parse(readFileSync(join(root, f + '.json'), 'utf8'));
const manifest = read('selection');
assert.equal(manifest.kind, 'inventory');
assert.equal(manifest.signature, inputs(), 'Obtain current inventory before editing the index');
assert.deepEqual(manifest.ids, Object.keys(catalog.screens));
type Link = { name: string; destination: string };
const shared = new Map<string, Link[]>();
const report: Record<string, string[]> = {};
const log = (kind: string, id: string) => {
  (report[kind] ??= []).push(id);
};
const screens = structuredClone(catalog.screens);
const selected = values.workflow ? catalog.workflows[values.workflow]?.screens : Object.keys(screens);
assert.ok(selected?.length);
for (const id of Object.keys(screens)) {
  const { discovery, errors }: { discovery?: { web: Inventory; design: Inventory }; errors: string[] } = read(
    'inventory/' + id,
  );
  if (!discovery || errors.length) {
    log('unavailable', id);
    continue;
  }
  const { web, design } = discovery;
  const links: Link[] = [];
  for (const c of web.controls) {
    if (c.role !== 'link' || c.disabled || !c.targets.length) continue;
    if (
      ![web, design].every((side) => {
        const matches = side.controls.filter((x) => x.role === 'link' && x.name === c.name);
        return (
          matches.length === 1 &&
          !matches[0]!.disabled &&
          JSON.stringify(matches[0]!.targets) === JSON.stringify(c.targets)
        );
      })
    )
      continue;
    for (const destination of c.targets) if (id !== destination) links.push({ name: c.name, destination });
  }
  shared.set(id, links);
  if (!selected.includes(id)) continue;
  for (const a of screens[id]!.actions!) {
    const tag = id + ' · ' + a.label + ' → ' + a.destination;
    if (a.kind === 'submit' || a.control) continue;
    const direct = links.filter((link) => link.destination === a.destination);
    if (direct.some((l) => l.name === a.label)) {
      log('named link', tag);
      continue;
    }
    if (direct.length === 1 && ![web, design].some((side) => side.controls.some((c) => c.name === a.label))) {
      a.control = { role: 'link', name: direct[0]!.name };
      log('explicit accessible name', tag + ' · ' + a.control.name);
    } else log('needs authoring', tag);
  }
}
// Extend each workflow's graph with the smallest set of additional
// navigations needed to reach previously disconnected members. Shared routes
// require separate state evidence and are never assigned by URL alone.
const unique = new Set(
  Object.values(screens)
    .map((s) => s.url)
    .filter((url) => Object.values(screens).filter((s) => s.url === url).length === 1),
);
for (const [wid, w] of Object.entries(catalog.workflows)) {
  if (values.workflow && values.workflow !== wid) continue;
  const members = new Set(w.screens);
  const next = (id: string) => screens[id]!.actions!.map((a) => a.destination);
  const seen = new Set([w.entry]);
  for (const id of seen) {
    for (const target of next(id)) if (members.has(target)) seen.add(target);
    for (const link of shared.get(id) ?? []) {
      if (
        !members.has(link.destination) ||
        seen.has(link.destination) ||
        !unique.has(screens[link.destination]!.url)
      )
        continue;
      const actions = screens[id]!.actions!;
      if (actions.some((a) => a.label === link.name)) continue;
      actions.push({
        label: link.name,
        kind: 'open',
        destination: link.destination,
        control: { role: 'link', name: link.name },
      });
      seen.add(link.destination);
      log('new workflow link', wid + ' · ' + id + ' · ' + link.name + ' → ' + link.destination);
    }
  }
  for (const key of reachable(w.entry, w.screens, next)) log('disconnected', wid + ' · ' + key);
}
const source = readFileSync('design/index.yaml', 'utf8');
let id = '',
  i = 0;
const output = source.replace(/^  ([a-z0-9-]+):$|^        kind: (open|submit|recovery)$/gm, (line, key) => {
  if (key) {
    id = key;
    i = 0;
    return line;
  }
  const original = catalog.screens[id]!.actions!;
  const actions = screens[id]!.actions!;
  const control = actions[i]!.control;
  let text = line;
  if (!original[i]!.control && control) text += '\n        control: ' + JSON.stringify(control);
  if (++i === original.length)
    for (const a of actions.slice(i))
      text +=
        '\n      - label: ' +
        JSON.stringify(a.label) +
        '\n        destination: ' +
        a.destination +
        '\n        kind: open\n        control: ' +
        JSON.stringify(a.control);
  return text;
});
assert.deepEqual(parse(output), { ...catalog, screens });
writeFileSync(join(root, 'plan.json'), JSON.stringify(report, null, 2));
for (const [key, rows] of Object.entries(report)) console.log(key, rows.length, rows.slice(0, 2));
if (values.write) writeFileSync('design/index.yaml', output);
