import {referenceOverlay} from '../../../viewer/server/promotion.ts';
// Focused, read-only views of a full capture. Never overwrite the full report.
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { catalog } from '../../../viewer/catalog/index.ts';
import { inputs } from './evidence.ts';
import { accepted, diagnosis, regression, type readiness } from './readiness.ts';
import { requireInventory } from './report.ts';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    workflow: { type: 'string' },
    summary: { type: 'boolean' },
    screen: { type: 'string' },
  },
});
const [kind] = positionals;
const root = 'test-results/ui-parity/';
const read = (name: string) => JSON.parse(readFileSync(root + name + '.json', 'utf8'));
if (read('run').signature !== inputs()) throw Error('Outdated measurements. Run pnpm run ui:verify.');
const data: ReturnType<typeof readiness> | undefined = read('report').viewer;
if (!data || data.summary.missing) throw Error('Missing full viewer evidence. Run pnpm run ui:verify.');
requireInventory('Viewer screens', Object.keys(catalog.screens), Object.keys(data.screens));
const selection = new Set(
  Object.keys(data.screens).filter(
    (id) =>
      (!values.screen || values.screen === id) &&
      (!values.workflow || catalog.workflows[values.workflow]?.screens.includes(id)),
  ),
);
if (!selection.size) throw Error('Unknown or empty selection');
const issues: string[] = [];
if (kind === 'interactions') {
  const reasons: Record<string, number> = {};
  const selected = Array.from(selection, (id) => data.screens[id]!);
  for (const screen of selected)
    for (const e of screen.actions) {
      const reason = diagnosis(e);
      reasons[reason] = (reasons[reason] ?? 0) + 1;
    }
  const workflows = Object.entries(data.workflows).filter(
    ([id]) => !values.workflow || values.workflow === id,
  );
  console.log('Action diagnoses', reasons);
  console.log(
    'Workflows with disconnected index entries',
    workflows.filter(([, w]) => w.disconnected.length).length,
    '· fully connected by confirmed actions',
    workflows.filter(([, w]) => !w.unreachable.length).length,
  );
  for (const id of selection)
    for (const e of data.screens[id]!.actions)
      if (!accepted(e))
        issues.push(
          [
            id,
            e.action.label,
            e.action.destination,
            e.errors[0] ??
              (e.result
                ? e.result.web.status +
                  ' / ' +
                  e.result.design.status +
                  ' · differences ' +
                  e.result.differences
                : 'missing'),
          ].join(' · '),
        );
  for (const [id, w] of Object.entries(data.workflows)) {
    if (values.workflow && values.workflow !== id) continue;
    for (const key of w.unreachable)
      if (selection.has(key)) issues.push(id + ' · unreachable from entry · ' + key);
  }
} else if (kind === 'components') {
  const changes = read('readiness').componentDifferences;
  for (const [key, change] of Object.entries(changes))
    if ((!values.screen && !values.workflow) || selection.has(key.split('/')[0]!))
      issues.push(key + ' · ' + JSON.stringify(change));
} else if (kind === 'regression') {
  if (!existsSync('design/ui-approved.json'))
    throw Error('No approved design reference. See ' + root + 'candidate.json');
  const before = JSON.parse(readFileSync('design/ui-approved.json', 'utf8'));
  for(const [key,{pixels,semantics}] of Object.entries(referenceOverlay('.').cells))before.cells[key]={pixels,semantics};
  for (const [key, fields] of Object.entries(regression(before.cells, read('candidate')))) {
    if ((!values.screen && !values.workflow) || selection.has(key.split('/')[0]!))
      issues.push(key + ' · ' + fields.join(', '));
  }
} else if (kind === 'responsive' || kind === 'accessibility') {
  const observations: Record<string, string[]> = read('readiness')[kind];
  for (const [problem, locations] of Object.entries(observations)) {
    const matches = locations.filter((location) => selection.has(location.split('/')[0]!));
    if (matches.length) issues.push(problem + ' · ' + matches.length + ' observations · ' + matches[0]);
  }
} else throw Error('Expected components, interactions, responsive, accessibility or regression');
if (!values.summary) for (const issue of issues) console.log(issue);
else if (kind === 'interactions')
  for (const id of selection)
    for (const e of data.screens[id]!.actions)
      if (e.errors.length || e.result?.differences)
        console.log(id, e.action.label, e.errors[0] ?? 'Outcome differences ' + e.result?.differences);
console.log(kind, '· recorded evidence ·', selection.size, 'screens ·', issues.length, 'findings');
if (issues.length) process.exitCode = 1;
