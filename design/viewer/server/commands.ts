import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { catalog } from '../catalog/index.ts';
import { key, activeNote, priorities, cells } from '../review.ts';
import { ReviewStore, all, current } from './store.ts';
import { schemas, context } from './contracts.ts';
import { evidenceState, readCapture, prepare } from './evidence.ts';
import { reviewStatus } from '../status.ts';

export async function runReview(store: ReviewStore, args: string[], output?: (value: unknown) => void) {
  const { positionals, values: v } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      workflow: { type: 'string' },
      screen: { type: 'string' },
      component: { type: 'string' },
      json: { type: 'boolean' },
      next: { type: 'boolean' },
      all: { type: 'boolean' },
      strict: { type: 'boolean' },
      refresh: { type: 'boolean' },
      claim: { type: 'string' },
      resolve: { type: 'string' },
      reopen: { type: 'string' },
      decision: { type: 'string' },
      reason: { type: 'string' },
      summary: { type: 'string' },
      file: { type: 'string', multiple: true },
      verified: { type: 'string', multiple: true },
    },
  });
  assert.equal(positionals.length, 1, 'Expected a single command');
  const [command] = positionals;
  function print(value: unknown) {
    if (output) return output(value);
    if (v.json) console.log(JSON.stringify(value, null, 2));
    else console.dir(value, { depth: null, maxArrayLength: null });
  }

  const data = store.read();
  const notes = data.items.map(current);
  const selection = all.filter(
    (c) => (!v.workflow || v.workflow === c.workflow) && (!v.screen || v.screen === c.screen),
  );
  assert(selection.length, 'No matching catalog contexts');
  const ids = new Set(selection.map(key));
  if (command === 'feedback') {
    const actions = [
      ['in-progress', v.claim],
      ['needs-decision', v.decision],
      ['reopened', v.reopen],
      ['resolved', v.resolve],
    ].filter(([, id]) => id);
    const scoped = notes.filter(
      (f) => f.affected.some((id) => ids.has(id)) && (!v.component || v.component === f.target?.component),
    );
    if (actions.length) {
      assert(!v.next, 'Select an item before making a change');
      assert.equal(actions.length, 1, 'Choose one operation');
      const [status, id] = actions[0]!;
      assert(
        scoped.some((f) => f.id === id),
        'Feedback is outside the selected scope',
      );
      const row = store.save(
        {
          op: 'change',
          id,
          status,
          reason: v.reason,
          ...(v.resolve && { resolution: { summary: v.summary, files: v.file, verification: v.verified } }),
        },
        data.version,
      );
      print(row);
    } else {
      const queue = scoped
        .filter((f) => v.all || activeNote(f))
        .sort(
          (a, b) =>
            priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
            Number(b.blocking) - Number(a.blocking) ||
            a.at.localeCompare(b.at) ||
            a.id.localeCompare(b.id),
        );
      print(v.next ? (queue[0] ?? null) : queue);
    }
  } else if (command === 'check') {
    for (const [name, schema] of Object.entries(schemas))
      assert.deepEqual(
        JSON.parse(readFileSync('design/reviews/schema/' + name + '.schema.json', 'utf8')),
        schema,
      );
    assert.equal(new Set(all.map((c) => c.screen)).size, Object.keys(catalog.screens).length);
    assert.equal(new Set(all.map(key)).size, all.length);
    for (const row of all) context.parse(row);
    print({
      workflows: Object.keys(catalog.workflows).length,
      screens: Object.keys(catalog.screens).length,
      memberships: all.length,
      combinations: cells.length * Object.keys(catalog.screens).length,
      reviews: data.reviews.length,
      feedback: notes.length,
    });
  } else {
    assert(['progress', 'acceptance', 'impact'].includes(command!));
    const accepted = data.reviews.filter(
      (r) => ids.has(key(r)) && r.history.some((h) => h.status === 'accepted'),
    );
    if (v.refresh) for (const id of new Set(accepted.map((r) => r.screen))) await prepare(id);
    const { impact, signature } = evidenceState(data.reviews);
    const stats: Record<string, number> = {};
    const rows = selection.map((c) => {
      const status = reviewStatus(c, data.reviews, notes, impact);
      stats[status] = (stats[status] ?? 0) + 1;
      return { ...c, status, impact: impact[key(c)] ?? [] };
    });
    const screens = new Set(rows.map((r) => r.screen));
    const coverage = { measuredScreens: 0, cells: 0, tagged: 0, duplicates: 0, fallback: 0, ambiguous: 0 };
    const unresolved: Record<string, string[]> = {};
    const repeatedControls: Record<string, Record<string, number[][]>> = {};
    if (signature)
      for (const id of screens) {
        const capture = readCapture(id, signature);
        if (!capture) continue;
        coverage.measuredScreens++;
        for (const [cell, t] of Object.entries(capture.targets)) {
          coverage.cells++;
          for (const k of ['tagged', 'duplicates', 'fallback', 'ambiguous'] as const) coverage[k] += t[k];
          if (t.repeated?.length) (repeatedControls[id] ??= {})[cell] = t.repeated;
          if (t.ambiguous || t.duplicates)
            (unresolved[id] ??= []).push(
              cell + ' · ' + t.duplicates + ' duplicate IDs, ' + t.ambiguous + ' repeated fallbacks',
            );
        }
      }
    const summary = { screens: screens.size, memberships: rows.length, stats, coverage };
    if (command === 'impact')
      print({ ...summary, changed: rows.filter((r) => r.impact.length), unresolved, repeatedControls });
    else print({ ...summary, ...(v.all || v.screen || v.workflow ? { rows } : {}) });
    if (
      v.strict &&
      (stats.accepted !== rows.length || coverage.cells !== screens.size * 6 || coverage.duplicates)
    )
      process.exitCode = 1;
  }
}
