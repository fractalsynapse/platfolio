import { existsSync, readFileSync, readdirSync } from 'node:fs';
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
  errors: string[];
  notes: string[];
  results: Variant[];
  statuses?: number[];
}

export function missingMatrix(row: Result) {
  if (
    row.status === 'external' ||
    (row.status === 'proposed' &&
      !row.results.length &&
      row.notes.some((n) => n.includes('no matching production URL')))
  )
    return [];
  const actual = new Set(row.results.filter((v) => v.state === 'entry').map((v) => v.width + '-' + v.theme));
  return [1440, 768, 360]
    .flatMap((w) => ['light', 'dark'].map((t) => w + '-' + t))
    .filter((value) => !actual.has(value));
}

export function evidence(root: string, id: string, control = false): Result {
  const file = join(root, control ? 'controls' : 'screens', id + '.json');
  if (!existsSync(file))
    return { id, status: 'missing', errors: ['No comparison result'], notes: [], results: [] };
  const row: Result = JSON.parse(readFileSync(file, 'utf8'));
  if (row.id !== id) throw Error('Wrong screen record ' + file);
  const gaps = missingMatrix(row);
  if (gaps.length) row.errors.push('Missing comparisons · ' + gaps.join(', '));
  for (const v of row.results) {
    if (!/^[a-z0-9-]+$/.test(v.label)) throw Error('Invalid comparison label');
    const files = Object.keys(v.counts).length ? ['details/' + v.label + '.json'] : [];
    if (v.changed)
      for (const suffix of ['design', 'web', 'diff']) files.push('images/' + v.label + '-' + suffix + '.png');
    for (const asset of files) if (!existsSync(join(root, asset))) row.errors.push('Missing evidence · ' + asset);
  }
  if (row.errors.length) row.status = 'unverified';
  if (!control && row.status === 'different') {
    const test = evidence(root, id, true);
    row.control = test;
    if (test.status === 'match') {
      row.status = 'initializer';
      row.notes.push(
        'Match without the preview initializer. Inspect the original differences before accepting this fixture state.',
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
    'design/fixtures',
    'design/nav/src',
    'design/viewer',
    'integrations',
  ];
  const files = [
    'pnpm-lock.yaml',
    'design/nav/test/server.ts',
    ...['host', 'browser', 'handoffs', 'probes', 'inspect'].map((name) => 'design/nav/test/ui-parity/' + name + '.ts'),
    'design/nav/routes.mjs',
    'design/nav/astro.config.mjs',
    'apps/web/astro.config.mjs',
    'apps/web/docs.mjs',
    ...['index', 'openapi', 'sitemap', 'mcp'].map((s) => 'design/' + s + '.yaml'),
  ];
  for (const dir of dirs) {
    for (const name of readdirSync(dir, { encoding: 'utf8', recursive: true })) {
      if (dir === 'integrations' && !name.includes('/web/')) continue;
      if (/\.(?:[cm]?[jt]sx?|astro|mdx?|json|css|html|svg|png|ico|webp|ftl|woff2?)$/.test(name))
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
    /^(?:design\/(?:[\w-]+\.yaml|fixtures\/|viewer\/|nav\/(?:routes|astro|test\/ui-parity|src\/(?:server|middleware)))|apps\/web\/(?:astro|src\/(?:server|middleware))|pnpm-lock)/.test(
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
  if (!component && (!changed || all))
    for (const s of a.screens) if (s.external && matches.has(s.id)) ids.add(s.id);
  if (explicit && !ids.size && !files.size) throw Error('No matching workflow, page, component or screen');
  return { ids, files, filtered: explicit || !!changed, all };
}
