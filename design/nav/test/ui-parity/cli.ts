import { execute, isolatedCapture, supportsIsolation } from './network.ts';
import { stability } from './stability.ts';
import { readiness } from './readiness.ts';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, watch, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { audit, roots } from './audit.ts';
import { baseline, compareBaseline, withState, parity, inputs, select, type Result } from './evidence.ts';
import { entries } from './probes.ts';
import { digest } from './source.ts';
import { report, requireInventory } from './report.ts';
import { verifyArtifacts, verifyDashboard } from './verify-report.ts';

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
    'compare-run': { type: 'string' },
    'isolate-network': { type: 'boolean' },
    recorded: { type: 'boolean' },
    'diagnose-interruption': { type: 'boolean' },
    'no-build': { type: 'boolean' },
    'recheck-journeys': { type: 'boolean' },
    'repeat-entry': { type: 'boolean' },
    'record-baseline': { type: 'boolean' },
    help: { type: 'boolean' },
  },
});
const [command] = positionals;
const mode = command === 'verify' ? (values.recorded ? 'report' : 'parity') : command;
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
async function main() {
  if (values.help) {
    console.log(
      'pnpm run ui:check [--watch] [--changed --base ref] [--strict] [--against ref]\npnpm run ui:parity [--no-build] [--isolate-network] [--recheck-journeys | --repeat-entry]\npnpm run ui:parity --diagnose-interruption (diagnostic only)\npnpm run ui:report [--compare-run path/to/report.json]\npnpm run ui:verify [--recorded | --isolate-network] [--compare-run path/to/report.json]\nFilters · --workflow ID --screen ID --page ID --component filename',
    );
    return;
  }
  if (positionals.length !== 1 || !['check', 'parity', 'report'].includes(mode!))
    throw Error('Use ui:check, ui:parity or ui:report');
  if (values.recorded && command !== 'verify') throw Error('Use --recorded with ui:verify');
  if (values['isolate-network'] && (mode !== 'parity' || process.platform !== 'linux'))
    throw Error('Use --isolate-network with fresh Linux browser comparisons.');
  if (values['compare-run'] !== undefined && (check || !values['compare-run'].trim()))
    throw Error('Use --compare-run with a previous browser report.json');
  if (values['recheck-journeys'] && mode !== 'parity') throw Error('Use --recheck-journeys with ui:parity');
  if (values['repeat-entry'] && (mode !== 'parity' || values['recheck-journeys']))
    throw Error('Use --repeat-entry by itself with ui:parity');
  const { workflow, page, screen, component } = values;
  const filters = {
    ...(workflow && { workflow }),
    ...(page && { page }),
    ...(screen && { screen }),
    ...(component && { component }),
    ...(values.changed && { changed: changed() }),
  };
  const filtered = !!Object.keys(filters).length;
  if (
    command === 'verify' &&
    (filtered || values['no-build'] || values['recheck-journeys'] || values['repeat-entry'])
  )
    throw Error('ui:verify requires the whole catalog. Use ui:parity for focused or partial runs.');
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
  requireInventory(
    'Design catalog and supplemental routes',
    Object.keys(entries),
    a.screens.map((s) => s.id),
  );
  console.log(a.revisions.label);
  for (const row of a.revisions.differences) console.log('  ' + row.path + ' · ' + row.problems.join(' · '));
  if (a.tree.issues.length) {
    process.exitCode = 1;
    for (const issue of a.tree.issues.filter((item) => item.rule !== 'tree.revision'))
      console.log(issue.file + ' · ' + issue.rule + ' · ' + issue.detail);
  }
  const scope = select(a, filters);
  if (values.changed) {
    const affected = a.screens.filter((s) => scope.ids.has(s.id));
    const controls = a.screens.filter((s) => !s.probe && !scope.ids.has(s.id)).slice(0, 2);
    const impact = {
      changed: filters.changed,
      affected: affected.map((s) => s.id),
      controls: controls.map((s) => s.id),
      workflows: [...new Set(affected.flatMap((s) => s.workflows))],
      pages: [...new Set(affected.map((s) => s.page))],
    };
    mkdirSync('test-results/design', { recursive: true });
    writeFileSync('test-results/design/changes.json', JSON.stringify(impact, null, 2));
    console.log(
      'UI impact',
      affected.length,
      'screens',
      impact.workflows.length,
      'workflows · test-results/design/changes.json',
    );
  }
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
  if (
    values['compare-run'] &&
    realpathSync(values['compare-run']) === join(realpathSync(output), 'report.json')
  )
    throw Error(
      'The comparison report would be overwritten. Use a previous report outside the output directory.',
    );
  const interrupted=values['diagnose-interruption'];
  if (interrupted && (command!=='parity' || filtered || Object.keys(values).some(k=>k!=='diagnose-interruption')))
    throw Error('Only ui:parity --diagnose-interruption supports partial entry evidence');
  let fullViewer = command === 'verify' || !!interrupted;
  const results: Result[] = [];
  const revision = git('rev-parse', '--short', 'HEAD') + (git('status', '--short') ? ' + local changes' : '');
  if (!check) {
    const manifest = join(output, 'run.json');
    const ids = focused.screens.map((s) => s.id);
    // Select the transport before capturing. Explicit isolation remains mandatory.
    // Many hosted Linux runners disallow user namespaces.
    const isolate = interrupted || values['isolate-network'] ||
      (command === 'verify' && mode === 'parity' && supportsIsolation());
    const issuer = new Set(focused.screens.filter((s) => s.owner === 'keycloak').map((s) => s.id));
    function capture(dir: string, phase: string[], selection = ids) {
      const args = ['exec', 'tsx', 'design/nav/test/ui-parity/browser.ts', dir, ...phase];
      if (!isolate)
        return execute([...args, ...(filtered || selection !== ids ? selection : [])]);
      isolatedCapture(args,selection,issuer);
    }
    if (!filtered && !ids.length) throw Error('Empty UI parity catalog');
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
    console.log(
      interrupted ? 'Diagnostic continuation only. This cannot certify ui:verify.' :
      mode === 'report'
        ? 'Regrading recorded browser evidence'
        : values['recheck-journeys'] || values['repeat-entry']
          ? 'Reusing previous entries for diagnostic captures'
          : 'Capturing fresh browser evidence',
    );
    const signature = inputs();
    function missingEvidence(directory: string, phase: string[]) {
      const remaining = ids.filter(id => !existsSync(join(output, directory, id + '.json')));
      console.log(directory, 'keeping', ids.length - remaining.length, 'records including all failures.');
      // Never call browser.ts with an empty selection: that means all screens.
      if (remaining.length) capture(output, phase, remaining);
    }
    if (interrupted) {
      const pending = JSON.parse(readFileSync(join(output, 'report.json'), 'utf8'));
      const manifestData = JSON.parse(readFileSync(manifest, 'utf8'));
      if (pending.status !== 'incomplete' || pending.revision !== git('rev-parse', '--short', 'HEAD') ||
          JSON.stringify(pending.ids) !== JSON.stringify(ids) || manifestData.signature !== signature ||
          JSON.stringify(manifestData.ids) !== JSON.stringify(ids) || manifestData.journeys ||
          !ids.some(id => existsSync(join(output, 'screens', id + '.json'))))
        throw Error('Expected an interrupted capture at the same revision, inputs and selection');
      missingEvidence('screens', []);
      missingEvidence('controls', ['--controls']);
      missingEvidence('states', ['--states']);
    } else if (mode === 'parity' && !values['recheck-journeys'] && !values['repeat-entry']) {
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
      // Shared metadata is allowed. The editor, writable routes and review records are design-only.
      const production='apps/web/dist';
      const bundles=readdirSync(production,{recursive:true,encoding:'utf8'}).filter(file=>/\.(?:m?js|html|css)$/.test(file));
      if (!bundles.length) throw Error('Missing production bundles for review isolation');
      for(const file of bundles){
        if(/viewer-reviews|platfolio\.design\.(feedback|review)|design-outline|x-review-token|design-dock/.test(readFileSync(join(production,file),'utf8')))
          throw Error('Review runtime in production bundle '+file);
      }
      console.log('Review isolation · '+bundles.length+' production bundle files checked');
      if (command === 'verify') execute(['exec', 'tsx', 'design/nav/test/ui-parity/action-session.ts']);
      // The previous report links into the directories being replaced. Never
      // present a stale pass or dangling evidence links during an interrupted run.
      const pending =
        'No current verdict. The browser run for ' +
        ids.length +
        ' screens and probes has started but has not completed. Review the command output for failures.';
      writeFileSync(join(output, 'summary.md'), '# UI parity review\n\n' + pending + '\n');
      writeFileSync(
        join(output, 'report.html'),
        '<!doctype html><title>UI parity review</title><p>' + pending + '</p>',
      );
      writeFileSync(join(output, 'report.json'), JSON.stringify({ revision, status: 'incomplete', ids }));
      for (const dir of [
        'screens',
        'layers',
        'actions',
        'candidate.json',
        'actions.csv',
        'readiness.md',
        'readiness.json',
        'stability.json',
        'details',
        'images',
        'controls',
        'states',
        'journeys',
        'repeat-1',
        'repeat-2',
      ])
        rmSync(join(output, dir), { recursive: true, force: true });
      writeFileSync(manifest, JSON.stringify({ ids, signature }));
      for (const phase of [[], ['--controls'], ['--states']]) capture(output, phase);
    }
    const prior = JSON.parse(readFileSync(manifest, 'utf8'));
    requireInventory('Recorded browser selection', ids, prior.ids);
    if (prior.signature !== inputs() || JSON.stringify(prior.ids) !== JSON.stringify(ids))
      throw Error('Comparison inputs or selection changed. Run ui:parity with this selection.');
    if (prior.interrupted) throw Error('Diagnostic evidence cannot be reused. Run fresh comparisons.');
    if (mode === 'report' && prior.viewer && !filtered) fullViewer = true;
    // Refresh independent journeys without repeating identical entry captures.
    // Never accept saved results after changing the browser actions.
    const journeySource = () =>
      JSON.stringify(
        ['reach.ts', 'reach-feedback.ts'].map((name) => readFileSync(new URL(name, import.meta.url), 'utf8')),
      );
    const journeys = journeySource();
    if (mode === 'parity' && !values['repeat-entry']) {
      if (interrupted) {
        missingEvidence('journeys', ['--journeys']);
        missingEvidence('actions', ['--actions']);
      } else {
        rmSync(join(output, 'journeys'), { recursive: true, force: true });
        capture(output, ['--journeys']);
        if (command === 'verify') capture(output, ['--actions']);
      }
      if (signature !== inputs() || journeys !== journeySource())
        throw Error('Journey inputs changed during comparison');
      writeFileSync(
        manifest,
        JSON.stringify({ ids, signature, journeys: digest(journeys), viewer: fullViewer, interrupted }),
      );
    } else if (prior.journeys !== digest(journeys))
      throw Error('Journey actions changed. Run ui:parity --recheck-journeys.');
    if (values['repeat-entry']) {
      const retry = ids.filter((id) => {
        if (entries[id]?.parity) return false;
        const row = withState(output, id);
        return parity(row) !== 'direct';
      });
      // Independent repeats are diagnostic only. Keep original evidence and
      // do not let a subsequent clean comparison turn a red gate green.
      if (retry.length) {
        for (const name of ['repeat-1', 'repeat-2']) {
          const dir = join(output, name);
          rmSync(dir, { recursive: true, force: true });
          capture(dir, [], retry);
        }
        if (signature !== inputs()) throw Error('Inputs changed during the repeat comparison');
      }
    }
    for (const id of ids) results.push(withState(output, id, entries[id]?.parity?.journey));
  }
  if (interrupted) {
    console.log('Diagnostic evidence only. Run ui:verify for acceptance.');
    process.exitCode=1;
  }
  const viewer = fullViewer ? readiness(output, a) : undefined;
  const review = report(output, focused, results, debt, revision, values['compare-run'], viewer);
  const { summary } = review;
  if (summary.changes) {
    console.log('Previous run comparison', summary.changes);
    console.log('Verdict transitions', summary.transitions);
  }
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
      summary.localTreeErrors +
      ' local file differences · ' +
      summary.revisionErrors +
      ' blocking revision findings',
  );
  console.log('Source findings', summary.rules);
  console.log(summary.newErrors + ' new source errors · ' + summary.stale + ' obsolete baseline entries');
  for (const f of focused.findings.filter(
    (f) => !f.rule.startsWith('tree.') && (added.has(f.id) || (values.strict && f.severity === 'error')),
  ))
    console.log(f.file + ':' + f.line + ' ' + f.rule + ' ' + f.detail);
  const runtime = results.filter((r) => parity(r) === 'failed');
  if (results.length) {
    console.log('Catalog comparisons', summary.statuses, summary.comparisons + ' matrix entries');
    console.log('Rendering with equivalent inputs', summary.parity);
    console.log('Independent fixture review', summary.assessment);
    console.log('Initial differences', summary.differences);
    console.log('Declared differences by entry label', summary.byEntry);
    console.log('Additional cases', summary.additional);
    console.log('Verified exceptions', summary.exceptions);
    for (const row of runtime)
      console.log(row.status + ' · ' + row.id + ' · ' + (row.errors[0] ?? row.notes[0] ?? 'See comparison'));
  }
  if (summary.unresolved) {
    console.log(
      summary.unresolved +
        (summary.unresolved === 1 ? ' case needs resolution. See ' : ' cases need resolution. See ') +
        join(output, 'fixture-review.csv') +
        ' and screens.csv',
    );
    for (const s of review.screens) {
      if (s.assessment.disposition !== 'resolve') continue;
      console.log(s.assessment.verdict + ' · ' + s.id + ' · ' + s.assessment.explanation);
      for (const phase of [s.control, s.replay, s.journey]) {
        if (phase?.errors.length && phase.steps?.length)
          console.log('  Completed actions · ' + phase.steps.join(' → '));
        for (const problem of phase?.errors ?? []) console.log('  ' + problem);
      }
      if (s.remainingFields.length) console.log('  Differences · ' + s.remainingFields.join(', '));
      if (s.remaining)
        console.log(
          '  ' +
            s.remaining.path +
            ' · ' +
            s.remaining.field +
            ' · web ' +
            JSON.stringify(s.remaining.web) +
            ' · design ' +
            JSON.stringify(s.remaining.design),
        );
    }
  }
  console.log('Report · ' + join(output, 'report.html'));
  if (results.length) {
    verifyArtifacts(output, review, results);
    await verifyDashboard(output, review);
    if (!interrupted && !values['recorded'] && !values['repeat-entry'] && !values['no-build'] &&
        !values['recheck-journeys'] && command!=='report') {
      const {recordEvidence}=await import('../../../viewer/server/evidence.ts')
      recordEvidence(output,review.screens.filter(s=>!s.probe && s.assessment.disposition!=='resolve' && !s.errors.length).map(s=>s.id))
    }
    if(viewer && command==='verify' && !interrupted){
      execute(['exec','tsx','design/verification/gate.mjs',values.recorded?'exceptions':'verify']);
    }
    if (viewer && !viewer.ok) process.exitCode = 1;
    if (viewer && values['compare-run'] && stability(output, values['compare-run'])===false) process.exitCode=1;
    console.log('Verified report · JSON, CSV inventories, summary links and offline browser filters');
    console.log(
      summary.screens +
        ' catalog screens · ' +
        summary.probes +
        ' supplemental routes · ' +
        summary.changedScreens +
        ' initial differences · ' +
        summary.unresolved +
        ' unresolved visual comparisons',
    );
    if(viewer) console.log('Viewer readiness ·',viewer.ok?'passed':'failed','·',viewer.summary.unresolved,
      'unconfirmed actions ·',viewer.summary.disconnectedWorkflows,'workflows with index gaps ·',
      viewer.summary.screensWithLayoutOrAccessIssues,'screens with layout or accessibility findings ·',join(output,'readiness.md'));
  }
  if (
    a.tree.issues.length ||
    summary.unresolved ||
    added.size ||
    debt.stale.length ||
    (values.strict && summary.severity.error) ||
    (!check && runtime.length)
  )
    process.exitCode = 1;
}
await main();
