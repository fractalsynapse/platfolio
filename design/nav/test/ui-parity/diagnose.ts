// Group missing bindings by task, including the controls offered by both
// browsers. Diagnostic only. No discovery observation can pass an action.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { catalog } from '../../../viewer/catalog/index.ts';
import type { Inventory } from './inventory.ts';
import { accepted, diagnosis, type readiness } from './readiness.ts';

const { values } = parseArgs({
  options: {
    inventory: { type: 'string' },
    actions: { type: 'string' },
    label: { type: 'string' },
    kind: { type: 'string' },
    screen: { type: 'string' },
    partial: { type: 'boolean' },
    reason: { type: 'string' },
  },
});
if (!values.inventory) throw Error('Supply --inventory <paired inventory>');
const groups = new Map<string, unknown[]>();
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
type Edge = ReturnType<typeof readiness>['screens'][string]['actions'][number];
for (const [id, s] of Object.entries(catalog.screens)) {
  if (values.screen && id !== values.screen) continue;
  const row = read(join(values.inventory, 'inventory', id + '.json'));
  const { web, design }: { web: Inventory; design: Inventory } = row.discovery;
  const path = values.actions && join(values.actions, 'actions', id + '.json');
  if (path && !existsSync(path) && values.partial) continue;
  const actions: Edge[] = path ? read(path) : s.actions!.map((action) => ({ action, errors: [] }));
  for (const edge of actions) {
    const { action: a } = edge;
    if (path ? accepted(edge) : a.control) continue;
    if (values.reason && diagnosis(edge) !== values.reason) continue;
    if ((values.label && values.label !== a.label) || (values.kind && values.kind !== a.kind)) continue;
    const target = catalog.screens[a.destination]!;
    const shared = web.controls.filter((c) =>
      design.controls.some((d) => d.name === c.name && d.role === c.role && d.region === c.region),
    );
    const controls = shared
      .filter(
        (c) =>
          (c.region !== 'footer' && c.region !== 'header') ||
          c.targets.includes(a.destination) ||
          c.name === a.label,
      )
      .map((c) =>
        [
          c.menu,
          c.role,
          c.name,
          c.name === a.label ? c.targets.join(',') : '',
          c.disabled ? 'disabled' : '',
          c.targets.includes(a.destination) ? 'target' : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
    const label =
      a.kind +
      ' ' +
      a.label +
      ' · ' +
      (path ? diagnosis(edge) : 'unbound') +
      (edge.result?.web.heading ? ' · ' + edge.result.web.heading : '');
    const items = groups.get(label) ?? [];
    items.push({
      id,
      scenario: s.scenario,
      from: s.url,
      to: target.url,
      target: target.scenario,
      controls,
      errors: edge.errors,
      result: edge.result,
    });
    groups.set(label, items);
  }
}
const rows = [...groups].sort((a, b) => b[1].length - a[1].length);
writeFileSync(
  join(values.actions ?? values.inventory, 'groups.json'),
  JSON.stringify(Object.fromEntries(rows), null, 2),
);
for (const [name, items] of rows.slice(0, 30))
  console.log(
    name,
    items.length,
    values.reason === 'browser or fixture failure'
      ? JSON.stringify(items[0]).slice(0, 320)
      : JSON.stringify(items[0]).slice(0, 1500),
  );
