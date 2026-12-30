import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { parse, stringify } from 'yaml';
import { catalog } from '../catalog/index.ts';
import { contexts, key, affected, activeNote, type Context, type Targets } from '../review.ts';
import { feedback, review, mutation, type Feedback, type Review, type Evidence } from './contracts.ts';

export const root = resolve(existsSync('design/index.yaml') ? '.' : '../..');
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
export function reviewer() {
  if (process.argv.includes('--isolated-review-test')) return 'Fixture reviewer';
  try {
    return git('config', 'user.name');
  } catch {
    return '';
  }
}
export const all = contexts(catalog);
const valid = new Set(all.map(key));
function requireValid(c: Context) {
  if (!valid.has(key(c))) throw Error('Unknown workflow screen ' + key(c));
}
export function current(f: Feedback) {
  const { history, ...identity } = f;
  return { ...identity, ...history.at(-1)! };
}
export function directory(base: string, ...segments: string[]) {
  let path = base;
  for (const segment of segments) {
    path = join(path, segment);
    try {
      if (lstatSync(path).isSymbolicLink()) throw Error('Review symlink prohibited');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
  return path;
}
export class ReviewStore {
  base: string;
  constructor(base = directory(root, 'design', 'reviews')) {
    this.base = base;
  }
  private guard() {
    if (this.base === join(root, 'design', 'reviews')) directory(root, 'design', 'reviews');
    else directory(this.base, '');
  }
  read() {
    this.guard();
    const reviews: Review[] = [],
      items: Feedback[] = [];
    const ids = new Set<string>();
    const digest = createHash('sha256');
    for (const group of ['workflows', 'feedback']) {
      const dir = directory(this.base, group);
      if (!existsSync(dir)) continue;
      for (const flow of readdirSync(dir).sort()) {
        const folder = directory(dir, flow);
        if (!all.some((c) => c.workflow === flow)) throw Error('Unexpected review directory ' + flow);
        for (const file of readdirSync(folder).sort()) {
          if (/^\.tmp-[0-9a-f-]+$/.test(file)) continue;
          const path = directory(folder, file);
          if (!file.endsWith('.yaml') || !lstatSync(path).isFile())
            throw Error('Unexpected review file ' + path);
          const source = readFileSync(path, 'utf8');
          digest.update(JSON.stringify([group, flow, file, source]));
          const value = parse(source, { maxAliasCount: 0 });
          const row = group === 'feedback' ? feedback.parse(value) : review.parse(value);
          requireValid(row);
          for (const [i, event] of row.history.entries()) {
            if (i && event.at <= row.history[i - 1]!.at) throw Error('Out-of-order review history ' + path);
            if (event.status === 'accepted' && event.by === 'agent')
              throw Error('Agent cannot accept ' + path);
          }
          if (flow !== row.workflow || file !== ('id' in row ? row.id : row.screen) + '.yaml')
            throw Error('Review path mismatch ' + path);
          if ('id' in row) {
            const s = catalog.screens[row.screen]!;
            if (ids.has(row.id) || s.page !== row.page || s.scenario !== row.scenario)
              throw Error('Duplicate or outdated feedback ' + path);
            ids.add(row.id);
            if (row.history[0]?.status !== 'open') throw Error('Invalid feedback origin ' + path);
            for (const event of row.history) {
              if (
                !event.affected.includes(key(row)) ||
                event.affected.some((k) => !valid.has(k)) ||
                new Set(event.affected).size !== event.affected.length ||
                (event.scope === 'workflow' && event.affected.length !== 1) ||
                (event.scope === 'screen' &&
                  event.affected.some((k) => !all.some((c) => key(c) === k && c.screen === row.screen)))
              )
                throw Error('Invalid affected inventory ' + path);
              if (['resolved', 'accepted'].includes(event.status) && !event.resolution)
                throw Error('Missing resolution ' + path);
            }
            items.push(row);
          } else {
            for (const event of row.history)
              if ((event.status === 'accepted') !== !!Object.keys(event.coverage).length)
                throw Error('Invalid human acceptance ' + path);
            reviews.push(row);
          }
        }
      }
    }
    return { reviews, items, version: digest.digest('hex') };
  }
  save(
    input: unknown,
    version: string,
    access: { human?: boolean; inventory?: Targets; evidence?: Evidence } = {},
  ) {
    const op = mutation.parse(input);
    this.guard();
    mkdirSync(this.base, { recursive: true });
    const lock = join(this.base, '.writing');
    mkdirSync(lock);
    try {
      const data = this.read();
      if (version !== data.version) throw Error('Stale review. Refresh before saving.');
      // The review server can run under the same controlled clock as the product.
      const at = [...data.items, ...data.reviews].reduce(
        (now, row) => Math.max(now, Date.parse(row.history.at(-1)!.at) + 1),
        Date.now(),
      );
      const stamp = {
        by: access.human ? reviewer() : 'agent',
        revision: git('rev-parse', 'HEAD'),
        at: new Date(at).toISOString(),
      };
      if (!stamp.by) throw Error('Configure git user.name before saving');
      let row: Review | Feedback;
      if (op.op === 'decide') {
        if (!access.human) throw Error('Human review required');
        requireValid(op);
        const previous = data.reviews.find((r) => key(r) === key(op));
        const coverage: Evidence = {};
        if (op.status === 'accepted') {
          if (op.confirmation !== stamp.by || !op.cells.length) throw Error('Confirm acceptance');
          if (
            data.items.map(current).some((f) => activeNote(f) && f.blocking && f.affected.includes(key(op)))
          )
            throw Error('Resolve blocking feedback first');
          for (const cell of op.cells) {
            const evidence = access.evidence?.[cell];
            if (
              !evidence ||
              evidence.signature !== op.signature ||
              evidence.scenario !== catalog.screens[op.screen]!.scenario
            )
              throw Error('Missing current presentation evidence');
            coverage[cell] = evidence;
          }
        }
        row = review.parse({
          contract: 'platfolio.design.review',
          version: 1,
          workflow: op.workflow,
          screen: op.screen,
          history: [
            ...(previous?.history ?? []),
            { ...stamp, status: op.status, inspected: op.inspected, coverage },
          ],
        });
      } else {
        const prior = data.items.find((f) => f.id === op.id);
        if (op.id && !prior) throw Error('Unknown feedback');
        if (op.op === 'save') {
          requireValid(op);
          if (!access.human || (prior && key(prior) !== key(op))) throw Error('Invalid feedback editor');
          const s = catalog.screens[op.screen]!;
          const { scope, target } = op.details;
          if (scope === 'component' || scope === 'region') {
            const tag = scope === 'component' ? target?.component : target?.region;
            if (
              !tag ||
              Object.keys(access.inventory ?? {}).length !== Object.keys(catalog.screens).length ||
              !access.inventory?.[op.screen]?.includes(scope + ':' + tag)
            )
              throw Error('Refresh target inventory before sharing feedback');
          }
          const recipients = affected(catalog, all, op, scope, target, access.inventory ?? {});
          row = feedback.parse({
            contract: 'platfolio.design.feedback',
            version: 1,
            id: prior?.id ?? 'fb-' + randomUUID().replaceAll('-', ''),
            workflow: op.workflow,
            screen: op.screen,
            page: s.page,
            scenario: s.scenario,
            history: [
              ...(prior?.history ?? []),
              { ...op.details, ...stamp, affected: recipients, status: prior ? 'reopened' : 'open' },
            ],
          });
        } else {
          if (!prior) throw Error('Unknown feedback');
          const last = prior.history.at(-1)!;
          if (!access.human && ['accepted', 'withdrawn'].includes(op.status))
            throw Error('Human review required');
          if (op.status === 'accepted' && (last.status !== 'resolved' || op.reason !== stamp.by))
            throw Error('Confirm resolved feedback');
          if (op.status === 'resolved' && !op.resolution) throw Error('Record verification and changes');
          if (op.status === 'needs-decision' && !op.reason) throw Error('Describe the decision');
          if (!activeNote(last) && !['accepted', 'reopened'].includes(op.status))
            throw Error('Reopen feedback first');
          row = feedback.parse({
            ...prior,
            history: [
              ...prior.history,
              {
                ...last,
                ...stamp,
                status: op.status,
                resolution: op.status === 'accepted' ? last.resolution : op.resolution,
                reason: op.reason,
              },
            ],
          });
        }
      }
      const group = 'id' in row ? 'feedback' : 'workflows';
      const folder = directory(this.base, group, row.workflow);
      mkdirSync(folder, { recursive: true });
      const path = directory(folder, ('id' in row ? row.id : row.screen) + '.yaml');
      const temp = join(folder, '.tmp-' + randomUUID());
      try {
        writeFileSync(temp, stringify(row, { aliasDuplicateObjects: false }), { flag: 'wx' });
        renameSync(temp, path);
      } finally {
        rmSync(temp, { force: true });
      }
      return row;
    } finally {
      rmSync(lock, { recursive: true });
    }
  }
}
