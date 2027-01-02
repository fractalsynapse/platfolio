import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { regression, type readiness } from './readiness.ts';

type Outcomes = ReturnType<typeof readiness>['screens'];
type Evidence = {
  screens: Outcomes;
  accessibility: Record<string, string[]>;
  responsive: Record<string, string[]>;
  states: Record<string, string[]>;
};
export function changes(before: Record<string, unknown>, after: Record<string, unknown>) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => !isDeepStrictEqual(before[key], after[key]),
  );
}
function outcomes(screens: Outcomes) {
  const entries = Object.entries(screens).flatMap(([id, screen]) =>
    screen.actions.map((edge, i) => {
      const { web, design, differences } = edge.result ?? {};
      return [id + '/' + i, { action: edge.action, web, design, differences, errors: edge.errors }];
    }),
  );
  return Object.fromEntries(entries);
}

// An independent run can expose instability but cannot turn a failed observation
// green. Only compare identical inputs. A different build uses normal regression
// and historical verdict comparison instead.
export function stability(output: string, priorReport: string) {
  const prior = dirname(priorReport);
  const read = (dir: string, file: string) => JSON.parse(readFileSync(join(dir, file + '.json'), 'utf8'));
  if (!existsSync(join(prior, 'readiness.json')) || !existsSync(join(prior, 'run.json'))) return;
  const current = read(output, 'run'),
    previous = read(prior, 'run');
  if (current.signature !== previous.signature || current.journeys !== previous.journeys) return;
  const first: Evidence = read(prior, 'readiness'),
    second: Evidence = read(output, 'readiness');
  const diff = {
    matrix: regression(read(prior, 'candidate'), read(output, 'candidate')),
    actions: changes(outcomes(first.screens), outcomes(second.screens)),
    accessibility: changes(first.accessibility, second.accessibility),
    responsive: changes(first.responsive, second.responsive),
    states: changes(first.states, second.states),
    visualVerdicts: changes(
      Object.fromEntries(
        read(prior, 'report').screens.map((s: { id: string; assessment: unknown }) => [s.id, s.assessment]),
      ),
      Object.fromEntries(
        read(output, 'report').screens.map((s: { id: string; assessment: unknown }) => [s.id, s.assessment]),
      ),
    ),
  };
  const counts = Object.fromEntries(
    Object.entries(diff).map(([key, value]) => [key, Object.keys(value).length]),
  );
  console.log('Independent measurements · changed observations', counts);
  writeFileSync(join(output, 'stability.json'), JSON.stringify({ counts, diff }, null, 2) + '\n');
  return Object.values(counts).every((n) => n === 0);
}
