import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import type { Audit } from './audit.ts';
import { digest } from './source.ts';
import type { Difference } from './inspect.ts';

export interface Variant {
  label: string;
  theme: string;
  width: number;
  state: string;
  counts: Record<string, number>;
  changed: number;
  examples: Difference[];
}
export interface Result {
  id: string;
  status: string;
  control?: Result;
  replay?: Result;
  journey?: Result;
  repeats?: Result[];
  steps?: string[];
  mode?: 'entry' | 'controls' | 'inputs' | 'journey';
  errors: string[];
  notes: string[];
  results: Variant[];
  statuses?: number[];
}

export function missingMatrix(row: Result) {
  const actual = new Set(row.results.filter((v) => v.state === 'entry').map((v) => v.width + '-' + v.theme));
  return [1440, 768, 360]
    .flatMap((w) => ['light', 'dark'].map((t) => w + '-' + t))
    .filter((value) => !actual.has(value));
}

export const changed = (v: Variant) => !!v.changed || !!Object.keys(v.counts).length;

function matchesDetails(file: string, v: Variant) {
  const counts: Record<string, number> = {};
  const examples: Difference[] = [];
  try {
    const details: Difference[] = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(details)) return false;
    for (const item of details) {
      if (![item.path, item.field, item.web, item.design].every((s) => typeof s === 'string')) return false;
      if (!counts[item.field] && examples.length < 12) examples.push(item);
      counts[item.field] = (counts[item.field] ?? 0) + 1;
    }
  } catch {
    return false;
  }
  return isDeepStrictEqual(counts, v.counts) && isDeepStrictEqual(examples, v.examples);
}

export function evidence(
  root: string,
  id: string,
  phase: 'screens' | 'controls' | 'states' | 'journeys' = 'screens',
): Result {
  const file = join(root, phase, id + '.json');
  if (!existsSync(file))
    return { id, status: 'missing', errors: ['No comparison result'], notes: [], results: [] };
  const row: Result = JSON.parse(readFileSync(file, 'utf8'));
  if (row.id !== id) throw Error('Wrong screen record ' + file);
  const gaps = missingMatrix(row);
  if (gaps.length) row.errors.push('Missing comparisons · ' + gaps.join(', '));
  const labels = new Set<string>();
  for (const v of row.results) {
    if (!/^[a-z0-9-]+$/.test(v.label)) throw Error('Invalid comparison label');
    if (labels.has(v.label)) row.errors.push('Duplicate comparison · ' + v.label);
    labels.add(v.label);
    if (!Number.isSafeInteger(v.changed) || v.changed < 0 || v.changed > 50_000_000)
      row.errors.push('Invalid changed pixel count · ' + v.label);
    const files: string[] = [];
    if (Object.keys(v.counts).length || v.examples.length) {
      const details = join(root, 'details', v.label + '.json');
      if (!matchesDetails(details, v)) row.errors.push('Missing or inconsistent node evidence · ' + details);
    }
    if (v.changed)
      for (const suffix of ['design', 'web', 'diff']) files.push('images/' + v.label + '-' + suffix + '.png');
    for (const asset of files) {
      const stat = statSync(join(root, asset), { throwIfNoEntry: false });
      if (!stat?.isFile() || !stat.size) row.errors.push('Missing or empty evidence · ' + asset);
    }
  }
  if (row.errors.length) row.status = 'unverified';
  if (phase === 'screens' && row.status === 'different') {
    const test = evidence(root, id, 'controls');
    row.control = test;
    if (test.status === 'match') {
      row.status = 'initializer';
      row.notes.push(
        'Matched without the preview initializer. See the independent verdict for fixture approval.',
      );
    } else if (test.status === 'different') {
      row.notes.push('Differences persist without preview initialization.');
    } else {
      row.status = 'unverified';
      row.errors.push('Preview control · ' + test.status, ...test.errors);
    }
  }
  return row;
}

// Direct observations remain immutable. A successful control run with setup
// removed cannot prove a match for a screen with an open dialog or a draft.
export function withState(root: string, id: string, journey?: string) {
  const entry = evidence(root, id);
  if (entry.results.some(changed)) {
    if (journey && !['route', 'outcome'].includes(journey)) {
      entry.control ??= evidence(root, id, 'controls');
      entry.journey = evidence(root, id, 'journeys');
    }
    const state = evidence(root, id, 'states');
    entry.replay = state;
    const cells = state.results.filter((v) => v.state === 'entry');
    if (
      state.status !== 'match' ||
      !['controls', 'inputs'].includes(state.mode ?? '') ||
      cells.length !== 6 ||
      state.results.some(changed) ||
      missingMatrix(state).length ||
      state.results.some((v) => v.label !== [id, 'state', v.width, v.theme, v.state].join('-')) ||
      state.statuses?.length !== 2 ||
      !state.statuses[0] ||
      state.statuses[0] >= 500 ||
      state.statuses[0] !== state.statuses[1]
    ) {
      entry.errors.push('Matched state · ' + state.status, ...state.errors);
    }
  }
  const repeats = ['repeat-1', 'repeat-2'].map((dir) => join(root, dir));
  if (repeats.some((dir) => existsSync(join(dir, 'screens', id + '.json'))))
    entry.repeats = repeats.map((dir) => evidence(dir, id));
  return entry;
}

export function cleanRepeats(entry: Result) {
  return (
    entry.repeats?.length === 2 &&
    entry.repeats.every(
      (r) =>
        r.id === entry.id &&
        ['match', 'proposed', 'handoff'].includes(r.status) &&
        complete(r) &&
        !r.results.some(changed),
    )
  );
}

// Identical error documents on both sides are not a successful comparison.
// Only explicitly exercised blockers may return a non-200 status.
const expectedStatus = new Map([
  ['404-0ae11177', 404],
  ['dashboard-invitations-unavailable-9c4bad33', 404],
  ['dashboard-account-password-relay-unavailable-2f75a763', 503],
  ['priority-credits-feedback-pf-1047-credit-review-team-credits-draft-stale-9f3dceeb', 409],
]);
export function complete(row: Result, suffix = '') {
  const expected = expectedStatus.get(row.id) ?? 200;
  return (
    row.statuses?.length === 2 &&
    row.statuses.every((n) => n === expected) &&
    !row.errors.length &&
    !missingMatrix(row).length &&
    row.results.filter((v) => v.state === 'entry').length === 6 &&
    row.results.every((v) => v.label === [row.id + suffix, v.width, v.theme, v.state].join('-'))
  );
}

export function parity(entry: Result): 'direct' | 'controls' | 'inputs' | 'failed' {
  if (!['match', 'initializer', 'seeded', 'proposed', 'handoff'].includes(entry.status) || !complete(entry))
    return 'failed';
  if (!entry.results.some(changed)) return 'direct';
  return entry.replay?.status === 'match' &&
    entry.replay.id === entry.id &&
    complete(entry.replay, '-state') &&
    !entry.replay.results.some(changed) &&
    (entry.replay.mode === 'controls' || entry.replay.mode === 'inputs')
    ? entry.replay.mode
    : 'failed';
}

export type Finding = Audit['findings'][number];
// Repeated nodes are indexed by occurrence. Moving a declaration down a few
// lines is harmless. An extra occurrence must still be visible to the gate.
export function baseline(findings: Finding[]) {
  const ids: Record<string, Record<string, string[]>> = {};
  for (const f of findings) if (f.severity === 'error') ((ids[f.file] ??= {})[f.rule] ??= []).push(f.id);
  return ids;
}
export function compareBaseline(findings: Finding[], accepted: ReturnType<typeof baseline>) {
  const previous = new Set(Object.values(accepted).flatMap((rules) => Object.values(rules).flat()));
  const added: string[] = [];
  for (const f of findings) if (f.severity === 'error' && !previous.delete(f.id)) added.push(f.id);
  return { added, stale: [...previous].sort() };
}
export function inputs() {
  const dirs = [
    'apps/web/src',
    'packages/ui/src',
    'apps/identity/themes',
    'design/nav/test/issuer',
    'design/fixtures',
    'design/nav/src',
    'design/viewer',
    'integrations',
  ];
  const files = [
    'pnpm-lock.yaml',
    'apps/identity/Dockerfile',
    'design/nav/pages.mjs',
    'design/ui-approved.json',
    'design/ui-components.json',
    'design/nav/test/server.ts',
    'design/nav/test/ui-parity/state.config.mjs',
    ...[
      'host',
      'network',
      'ready',
      'inputs',
      'state-middleware',
      'browser',
      'handoffs',
      'probes',
      'inspect',
      'quality',
      'transitions',
      'policy',
      'instant',
      'inventory',
      'queue',
      'ballot',
      'installed',
      'connections',
      'search',
      'issuer-navigation',
    ].map((name) => 'design/nav/test/ui-parity/' + name + '.ts'),
    'design/nav/routes.mjs',
    'design/nav/astro.config.mjs',
    'apps/web/astro.config.mjs',
    'apps/web/docs.mjs',
    ...['index', 'openapi', 'sitemap', 'mcp'].map((s) => 'design/' + s + '.yaml'),
  ];
  for (const dir of dirs) {
    for (const name of readdirSync(dir, { encoding: 'utf8', recursive: true })) {
      if (dir === 'integrations' && !name.includes('/web/')) continue;
      if (
        /\.(?:[cm]?[jt]sx?|astro|mdx?|json|css|html|svg|png|ico|webp|ftl|properties|sh|java|woff2?)$/.test(
          name,
        )
      )
        files.push(join(dir, name));
    }
  }
  return digest(JSON.stringify(files.sort().map((file) => [file, digest(readFileSync(file))])));
}
export interface Filters {
  workflow?: string;
  component?: string;
  page?: string;
  screen?: string;
  changed?: string[];
}
export function select(a: Audit, filters: Filters) {
  const { workflow, component, page, screen, changed } = filters;
  const hit = (file: string) => file.toLowerCase().includes(component?.toLowerCase() ?? '');
  const all = changed?.some((file) =>
    /^(?:design\/(?:[\w-]+\.yaml|fixtures\/|viewer\/|nav\/(?:pages|routes|astro|test\/(?:issuer|ui-parity)|src\/(?:server|middleware)))|apps\/identity\/|apps\/web\/(?:astro|src\/(?:server|middleware))|pnpm-lock)/.test(
      file,
    ),
  );
  const explicit = !!(workflow || page || screen || component);
  const ids = new Set<string>(),
    files = new Set<string>();
  const matches = new Set(
    a.screens
      .filter(
        (s) =>
          (!workflow || s.workflows.includes(workflow)) &&
          (!page || s.page === page || s.web.endsWith('/' + page)) &&
          (!screen || s.id === screen),
      )
      .map((s) => s.id),
  );
  for (const pair of a.pairs) {
    const deps = [...pair.from.files, ...pair.to.files];
    const candidates = pair.screens.filter((id) => matches.has(id));
    if (
      !deps.some(hit) ||
      (!all && changed && !deps.some((p) => changed.includes(p))) ||
      ((workflow || screen || page) && !candidates.length)
    )
      continue;
    candidates.forEach((id) => ids.add(id));
    deps.forEach((f) => files.add(f));
  }
  if (explicit && !ids.size && !files.size) throw Error('No matching workflow, page, component or screen');
  return { ids, files, filtered: explicit || !!changed, all };
}
