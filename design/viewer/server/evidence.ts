import {referenceOverlay} from './promotion.ts';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { readFileSync, mkdirSync, existsSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { componentCell } from '../../nav/test/ui-parity/components.ts';
import { cells, key, type Targets } from '../review.ts';
import { catalog } from '../catalog/index.ts';
import { all, root } from './store.ts';
import { inputs, digest } from './signature.ts';
import { fingerprint, type Evidence, type Review } from './contracts.ts';

const cache = join(root, 'test-results/design/reviews');
type Capture = {
  targets: Record<
    string,
    { repeated: number[][]; tagged: number; duplicates: number; fallback: number; ambiguous: number }
  >;
  evidence: Evidence;
  tags: string[];
};
export function recordEvidence(output: string, ids: string[]) {
  const { signature, ids: measured } = JSON.parse(readFileSync(join(output, 'run.json'), 'utf8'));
  if (signature !== inputs(root)) throw Error('Review capture inputs changed');
  const dir = join(cache, signature);
  mkdirSync(dir, { recursive: true });
  const report = JSON.parse(readFileSync(join(output, 'report.json'), 'utf8'));
  // Supersede prior proof for measured failures, keeping unrelated focused captures.
  const passed = new Set(ids);
  for (const id of measured) {
    if (Object.hasOwn(catalog.screens, id) && !passed.has(id))
      rmSync(join(dir, id + '.json'), { force: true });
  }
  if (report.viewer) {
    const progress: Record<string, string> = {};
    const ok = new Set(ids);
    for (const c of all) {
      const screen = report.viewer.screens[c.screen],
        graph = report.viewer.workflows[c.workflow];
      progress[key(c)] = [
        'Visual ' + (ok.has(c.screen) ? 'matched' : 'unresolved'),
        'Actions ' + screen.passed + '/' + screen.actions.length,
        graph
          ? 'Graph ' + (graph.disconnected.length ? graph.disconnected.length + ' gaps' : 'connected')
          : 'Independent',
      ].join(' · ');
    }
    writeFileSync(join(dir, 'progress.json'), JSON.stringify(progress));
  }
  for (const id of ids) {
    const screen = catalog.screens[id];
    if (!screen || !measured.includes(id)) continue;
    const row = JSON.parse(readFileSync(join(output, 'screens', id + '.json'), 'utf8'));
    const file = join(dir, id + '.json');
    if (row.id !== id || row.errors.length) {
      rmSync(file, { force: true });
      continue;
    }
    const evidence: Evidence = {};
    const tags = new Set<string>();
    const targets: Record<string, unknown> = {};
    for (const result of row.results) {
      if (result.state !== 'entry' || !result.audit) continue;
      const { audit } = result;
      if (audit.design.problems.length || audit.web.problems.length) continue;
      const cell = result.width + '/' + result.theme;
      targets[cell] = audit.design.reviewTargets;
      if (evidence[cell]) throw Error('Duplicate review cell ' + cell);
      evidence[cell] = fingerprint.parse({
        pixels: audit.pixels,
        semantics: audit.semantics,
        components: digest(JSON.stringify(componentCell(audit))),
        scenario: screen.scenario,
        signature,
      });
      for (const region of audit.design.regions) tags.add('region:' + region);
      for (const name of audit.design.reviewComponents ?? []) tags.add('component:' + name);
    }
    if (cells.every((c) => evidence[c])) {
      writeFileSync(file + '.' + process.pid, JSON.stringify({ evidence, targets, tags: [...tags] }));
      renameSync(file + '.' + process.pid, file);
    } else rmSync(file, { force: true });
  }
}
export function readCapture(id: string, signature: string): Capture | undefined {
  if (!Object.hasOwn(catalog.screens, id)) throw Error('Unknown catalog screen');
  const file = join(cache, signature, id + '.json');
  if (!existsSync(file)) return;
  const data = JSON.parse(readFileSync(file, 'utf8'));
  for (const cell of cells)
    if (fingerprint.parse(data.evidence[cell]).signature !== signature) throw Error('Invalid provenance');
  return data;
}
let measuring = false;
export async function prepare(id: string) {
  const signature = inputs(root);
  if (readCapture(id, signature)) return signature;
  if (measuring) throw Error('Another presentation is being measured');
  measuring = true;
  try {
    await promisify(execFile)('pnpm', ['run', 'ui:parity', '--screen', id, '--isolate-network'], {
      cwd: root,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (signature !== inputs(root) || !readCapture(id, signature))
      throw Error('No verified evidence. Check the focused report.');
    return signature;
  } finally {
    measuring = false;
  }
}
export function compare(row: Review, current?: Evidence, shared?:ReturnType<typeof referenceOverlay>) {
  const previous: Evidence = {};
  for (const event of row.history) Object.assign(previous, event.coverage);
  return Object.entries(previous).flatMap(([cell, before]) => {
    const after = current?.[cell];
    if (!after) return [cell + ' · unverifiable'];
    const id=row.screen+'/'+cell;
    const next=shared?.cells[id];
    if(shared&&next&&before.scenario===after.scenario){
      const {visual,components}=shared.c;
      const prior=visual.cells[id];
      if(before.pixels===prior.pixels && before.semantics===prior.semantics &&
        before.components===digest(JSON.stringify(components.profiles[components.cells[id]])) &&
        after.pixels===next.pixels && after.semantics===next.semantics &&
        after.components===digest(JSON.stringify(next.components)))return [];
    }
    const changed = (['scenario', 'pixels', 'semantics', 'components'] as const).filter(
      (k) => before[k] !== after[k],
    );
    return changed.length ? [cell + ' · ' + changed.join(', ')] : [];
  });
}
export function evidenceState(reviews: Review[]) {
  const impact: Record<string, string[]> = {};
  const inventory: Targets = {};
  if (!existsSync(cache) && !reviews.length) return { impact, inventory, signature: undefined };
  const signature = inputs(root);
  for (const id of Object.keys(catalog.screens)) {
    const row = readCapture(id, signature);
    if (row) inventory[id] = row.tags;
  }
  const shared=reviews.length&&existsSync(join(root,'design/reviews/changes/decisions.json'))?referenceOverlay(root):undefined;
  for (const row of reviews) impact[key(row)] = compare(row, readCapture(row.screen, signature)?.evidence,shared);
  const technical: Record<string, string> = {};
  const summary = join(cache, signature, 'progress.json');
  if (existsSync(summary)) Object.assign(technical, JSON.parse(readFileSync(summary, 'utf8')));
  return { signature, impact, inventory, technical };
}
