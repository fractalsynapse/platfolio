import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, watch, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { audit, roots } from './audit.ts';
import { baseline, compareBaseline, withState, parity, inputs, select, type Result } from './evidence.ts';
import { report } from './report.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    workflow: { type: 'string' },
    page: { type: 'string' },
    screen: { type: 'string' },
    component: { type: 'string' },
    watch: { type: 'boolean' },
    changed: { type: 'boolean' },
    base: { type: 'string' },
    against: { type: 'string' },
    strict: { type: 'boolean' },
    'no-build': { type: 'boolean' },
    'record-baseline': { type: 'boolean' },
    help: { type: 'boolean' },
  },
});
const [mode] = positionals;
const check = mode === 'check';
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const git = (...args: string[]) => run('git', args);
function changed() {
  const base =
    values.base ??
    (spawnSync('git', ['rev-parse', '--verify', 'origin/staging'], { stdio: 'ignore' }).status === 0
      ? 'origin/staging'
      : 'HEAD');
  return [
    ...new Set(
      [
        git('diff', '--name-only', '-z', git('merge-base', base, 'HEAD')),
        git('ls-files', '--others', '--exclude-standard', '-z'),
      ]
        .flatMap((raw) => raw.split('\0'))
        .filter(Boolean),
    ),
  ];
}
function execute(args: string[]) {
  const status = spawnSync('pnpm', args, { stdio: 'inherit' });
  if (status.status !== 0) throw Error('Failed · pnpm ' + args.slice(0, 4).join(' '));
}
function main() {
  if (values.help) {
    console.log(
      'pnpm run ui:check [--watch] [--changed --base ref] [--strict] [--against ref]\npnpm run ui:parity [--no-build]\npnpm run ui:report\nFilters · --workflow ID --screen ID --page ID --component filename',
    );
    return;
  }
  if (positionals.length !== 1 || !['check', 'parity', 'report'].includes(mode!))
    throw Error('Use ui:check, ui:parity or ui:report');
  const { workflow, page, screen, component } = values;
  const filters = {
    ...(workflow && { workflow }),
    ...(page && { page }),
    ...(screen && { screen }),
    ...(component && { component }),
    ...(values.changed && { changed: changed() }),
  };
  const filtered = !!Object.keys(filters).length;
  if (values['record-baseline'] && (!check || filtered || values.watch))
    throw Error('Use an unfiltered one-off ui:check to review the baseline');
  if (values.watch) {
    if (!check) throw Error('Watch mode is available for ui:check');
    let timer: NodeJS.Timeout;
    function refresh() {
      spawnSync(
        process.execPath,
        ['--import', 'tsx', ...process.argv.slice(1).filter((arg) => arg !== '--watch')],
        { stdio: 'inherit' },
      );
    }
    for (const dir of [
      ...roots,
      'design',
      'design/viewer',
      'design/nav',
      'design/fixtures',
      'apps/web',
    ].filter(existsSync))
      watch(dir, { recursive: !['design', 'apps/web', 'design/nav'].includes(dir) }, () => {
        clearTimeout(timer);
        timer = setTimeout(refresh, 200);
      });
    refresh();
    return;
  }
  if (values.against !== undefined && !values.against.trim())
    throw Error('Expected a Git reference with --against');
  const a = audit(values.against);
  console.log(a.revisions.label);
  for (const row of a.revisions.differences) console.log('  ' + row.path + ' · ' + row.problems.join(' · '));
  if (a.tree.issues.length) {
    process.exitCode = 1;
    for (const issue of a.tree.issues.filter((item) => item.rule !== 'tree.revision'))
      console.log(issue.file + ' · ' + issue.rule + ' · ' + issue.detail);
  }
  const scope = select(a, filters);
  if (values['record-baseline'] && a.tree.issues.length)
    throw Error('Page tree differences must be fixed before recording a baseline.');
  const file = 'design/ui-baseline.json';
  if (values['record-baseline']) {
    // Keep the baseline reviewable by grouping signatures under their rule and file.
    const text = JSON.stringify(baseline(a.findings), null, 2).replace(
      /\[\s+("[\da-f-]+"(?:,\s+"[\da-f-]+")*)\s+\]/g,
      (_, s: string) => '[' + s.replace(/,\s+/g, ',') + ']',
    );
    writeFileSync(file, text + '\n');
  }
  const debt = compareBaseline(a.findings, JSON.parse(readFileSync(file, 'utf8')));
  const added = new Set(debt.added);
  const focused = filtered
    ? {
        ...a,
        screens: a.screens.filter((s) => scope.ids.has(s.id)),
        pairs: a.pairs
          .filter((p) => p.screens.some((id) => scope.ids.has(id)))
          .map((p) => ({ ...p, screens: p.screens.filter((id) => scope.ids.has(id)) })),
        findings: a.findings.filter(
          (f) => scope.files.has(f.file) || filters.changed?.includes(f.file) || scope.all || added.has(f.id),
        ),
      }
    : a;
  const output = 'test-results/' + (check ? 'ui-check' : 'ui-parity') + (filtered ? '-focused' : '');
  mkdirSync(output, { recursive: true });
  const results: Result[] = [];
  const revision = git('rev-parse', '--short', 'HEAD') + (git('status', '--short') ? ' + local changes' : '');
  if (!check) {
    const manifest = join(output, 'run.json');
    const ids = focused.screens.map((s) => s.id);
    if (a.tree.issues.length && mode === 'parity') {
      console.log(
        'Resolve the page file differences before running browser comparisons. Previous evidence retained.',
      );
      const failure = output + '-files';
      mkdirSync(failure, { recursive: true });
      report(failure, focused, results, debt, revision);
      console.log('Report · ' + join(failure, 'report.html'));
      return;
    }
    if (!ids.length) {
      console.log('No impacted browser screens.');
      return;
    }
    const signature = inputs();
    if (mode === 'parity') {
      if (!values['no-build']) {
        execute([
          '--filter',
          '@platfolio/web',
          'exec',
          'astro',
          'build',
          '--config',
          '../../design/nav/test/ui-parity/state.config.mjs',
        ]);
        for (const site of ['web', 'design']) execute(['--filter', '@platfolio/' + site, 'run', 'build']);
      }
      for (const dir of ['screens', 'details', 'images', 'controls', 'states'])
        rmSync(join(output, dir), { recursive: true, force: true });
      writeFileSync(manifest, JSON.stringify({ ids, signature }));
      for (const phase of [[], ['--controls'], ['--states']])
        execute([
          'exec',
          'tsx',
          'design/nav/test/ui-parity/browser.ts',
          output,
          ...phase,
          ...(filtered ? ids : []),
        ]);
    }
    const prior = JSON.parse(readFileSync(manifest, 'utf8'));
    if (prior.signature !== inputs() || JSON.stringify(prior.ids) !== JSON.stringify(ids))
      throw Error('Comparison inputs or selection changed. Run ui:parity with this selection.');
    for (const id of ids) results.push(withState(output, id));
  }
  const summary = report(output, focused, results, debt, revision);
  console.log(
    summary.files +
      ' sources · ' +
      summary.pages +
      ' production handlers · ' +
      summary.screens +
      ' selected screens · ' +
      summary.probes +
      ' supplemental routes',
  );
  console.log(
    summary.peers +
      ' page file pairs · ' +
      summary.endpoints +
      ' endpoints · ' +
      summary.treeErrors +
      ' tree differences',
  );
  console.log('Source findings', summary.rules);
  console.log(summary.newErrors + ' new source errors · ' + summary.stale + ' obsolete baseline entries');
  for (const f of focused.findings.filter((f) => added.has(f.id) || values.strict).slice(0, 15))
    console.log(f.file + ':' + f.line + ' ' + f.rule + ' ' + f.detail.slice(0, 115));
  const runtime = results.filter((r) => parity(r) === 'failed');
  if (results.length) {
    console.log('Catalog comparisons', summary.statuses, summary.comparisons + ' matrix entries');
    console.log('Parity with equivalent inputs', summary.parity);
    for (const row of runtime.slice(0, 10))
      console.log(row.status + ' · ' + row.id + ' · ' + (row.errors[0] ?? row.notes[0] ?? 'See comparison'));
  }
  console.log('Report · ' + join(output, 'report.html'));
  if (
    a.tree.issues.length ||
    added.size ||
    debt.stale.length ||
    (values.strict && summary.severity.error) ||
    (!check && runtime.length)
  )
    process.exitCode = 1;
}
main();
