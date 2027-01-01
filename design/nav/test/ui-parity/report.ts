import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { entries as indexed } from './probes.ts';
import { assess, type Assessment } from './isolation.ts';
import type { Audit } from './audit.ts';
import { changed, parity, type Result, type compareBaseline } from './evidence.ts';

function counts(values: string[]) {
  const result: Record<string, number> = {};
  for (const value of values) result[value] = (result[value] ?? 0) + 1;
  return Object.fromEntries(Object.entries(result).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}
function csv(rows: (string | number)[][]) {
  return (
    rows
      .map((row) =>
        row
          .map((v) => {
            const text = String(v);
            return '"' + (/^[=+@-]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n') + '\r\n'
  );
}
type Reviewed = { id: string; probe?: boolean; assessment: Assessment };

export function requireInventory(label: string, expected: string[], observed: string[]) {
  const left = new Set(expected);
  const right = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of observed) {
    if (right.has(id)) duplicates.add(id);
    right.add(id);
  }
  const errors = [
    ...[...left].filter((id) => !right.has(id)).map((id) => 'missing ' + id),
    ...[...right].filter((id) => !left.has(id)).map((id) => 'unexpected ' + id),
    ...[...duplicates].map((id) => 'duplicate ' + id),
  ];
  if (errors.length) throw Error(label + ' · ' + errors.sort().join(' · '));
}

// Historical evidence only describes the change. It cannot contribute a
// single observation, exception or approval to the current run.
export function compareRuns(previous: Reviewed[], current: Reviewed[]) {
  const index = (rows: Reviewed[]) => {
    const byId = new Map<string, Assessment>();
    for (const { id, assessment } of rows) {
      if (
        !id ||
        byId.has(id) ||
        !assessment?.verdict ||
        !['resolve', 'fixture', 'entry'].includes(assessment.disposition)
      )
        throw Error('Missing or duplicate screen, or incomplete browser verdict: ' + id);
      byId.set(id, assessment);
    }
    return byId;
  };
  const before = index(previous);
  const after = index(current);
  requireInventory(
    'Comparison requires the same set of screen and probe IDs',
    [...before.keys()],
    [...after.keys()],
  );
  requireInventory(
    'Supplemental routes changed',
    previous.filter((s) => s.probe).map((s) => s.id),
    current.filter((s) => s.probe).map((s) => s.id),
  );
  const changes = [];
  for (const [id, original] of before) {
    const latest = after.get(id)!;
    const open = original.disposition === 'resolve';
    const failed = latest.disposition === 'resolve';
    if (open || failed)
      changes.push({
        id,
        original,
        latest,
        status: open ? (failed ? 'outstanding' : 'resolved') : 'regression',
      });
  }
  return changes;
}

export function previousRun(path: string, screens: Reviewed[]) {
  const previous = JSON.parse(readFileSync(path, 'utf8'));
  const rows: Reviewed[] = previous.screens;
  if (!Array.isArray(rows) || !previous.summary) throw Error('Incomplete previous browser report · ' + path);
  const changes = compareRuns(rows, screens);
  const unresolved = changes.filter((change) => change.status !== 'regression').length;
  const probes = rows.filter((s) => s.probe).length;
  if (
    previous.summary.unresolved !== unresolved ||
    previous.summary.probes !== probes ||
    previous.summary.screens !== rows.length - probes
  )
    throw Error('Previous report totals disagree with the screen verdicts · ' + path);
  return changes;
}

export function report(
  output: string,
  a: Audit,
  results: Result[],
  debt: ReturnType<typeof compareBaseline>,
  revision: string,
  compareRun?: string,
  viewer?: ReturnType<typeof import('./readiness.ts').readiness>,
) {
  const records = new Map(results.map((r) => [r.id, r]));
  const screens = a.screens.map((s) => {
    const row = records.get(s.id);
    const variants = row?.results ?? [];
    const changedVariants = variants.filter(changed);
    const fields = [
      ...new Set(
        changedVariants.flatMap((v) => [...Object.keys(v.counts), ...(v.changed ? ['pixels'] : [])]),
      ),
    ].sort();
    const example =
      changedVariants
        .flatMap((v) => v.examples)
        .find((d) => ['title', 'text', 'controls'].includes(d.field)) ?? changedVariants[0]?.examples[0];
    const policy = indexed[s.id]!.parity;
    const assessment = assess(indexed[s.id]!, row);
    const resultTeam = indexed[s.id]!.resultActivityTeam;
    const resultProof = policy ? row?.control : row;
    const task = row?.journey?.results ?? [];
    const isolated = task.filter((v) => v.state === 'isolated');
    // A successful journey must not obscure a failed paired rendering.
    const rendering = assessment.verdict === 'rendering-failed' ? row?.replay?.results : undefined;
    const residual = (
      rendering?.some(changed) ? rendering :
      assessment.verdict === 'control-failed'
        ? (row?.control?.results ?? [])
        : isolated.length
          ? isolated
          : row?.journey
            ? task
            : variants
    ).filter(changed);
    const samples = residual.flatMap((v) => v.examples);
    const remaining =
      ['title', 'text', 'controls', 'structure', 'aria']
        .map((field) => samples.find((d) => d.field === field))
        .find(Boolean) ?? samples[0];
    return {
      ...s,
      remaining,
      remainingFields: [
        ...new Set(residual.flatMap((v) => [...Object.keys(v.counts), ...(v.changed ? ['pixels'] : [])])),
      ],
      status: row?.status ?? 'static',
      errors: row?.errors ?? [],
      notes: row?.notes ?? [],
      variants,
      fields,
      example,
      statuses: row?.statuses,
      control: row?.control,
      replay: row?.replay,
      journey: row?.journey,
      repeats: row?.repeats,
      policy,
      resultTeam,
      resultSteps: resultTeam ? resultProof?.steps : undefined,
      assessment,
      parity: row ? parity(row) : 'static',
      changed: changedVariants.length,
    };
  });
  const total = screens.filter((s) => !s.probe);
  const differences = total.filter((s) => s.changed);
  const declared = total.filter((s) => s.policy);
  const additional = total.filter((s) => !s.policy && s.assessment.disposition === 'resolve');
  const outstanding = declared.filter((s) => s.assessment.disposition === 'resolve');
  const drift = outstanding.filter((s) => s.assessment.verdict === 'journey-drift');
  const issues = screens.filter((s) => s.assessment.disposition === 'resolve');
  const journeys = total.flatMap((s) => s.journey?.results ?? []);
  const variants = total.flatMap((s) => s.variants);
  const controls = total.flatMap((s) => s.control?.results ?? []);
  const receipts = [...variants, ...controls].filter((v) => v.state === 'receipt');
  const persisted = total.filter((s) => s.resultTeam);
  const entries = variants.filter((v) => v.state === 'entry');
  const changes = compareRun ? previousRun(compareRun, screens) : undefined;
  const summary = {
    ...(changes && {
      changes: { resolved: 0, outstanding: 0, regression: 0, ...counts(changes.map((c) => c.status)) },
      transitions: counts(changes.map((c) => c.original.verdict + ' → ' + c.latest.verdict)),
    }),
    browser: results.length > 0,
    revision,
    workflows: Object.keys(a.workflows).length,
    pages: a.pages,
    peers: a.tree.pairs.length,
    endpoints: a.tree.pairs.filter((row) => row.web.endsWith('.ts')).length,
    treeErrors: a.tree.issues.length,
    localTreeErrors: a.tree.issues.filter((i) => i.rule !== 'tree.revision').length,
    revisionErrors: a.tree.issues.filter((i) => i.rule === 'tree.revision').length,
    owners: counts(total.map((s) => s.owner)),
    files: a.files,
    screens: total.length,
    probes: screens.length - total.length,
    modes: counts(a.pairs.map((p) => p.mode)),
    rules: counts(a.findings.map((f) => f.rule)),
    severity: counts(a.findings.map((f) => f.severity)),
    newErrors: debt.added.length,
    stale: debt.stale.length,
    statuses: counts(total.map((s) => s.status)),
    parity: counts(total.map((s) => s.parity)),
    assessment: counts(total.map((s) => s.assessment.verdict)),
    disposition: counts(total.map((s) => s.assessment.disposition)),
    differences: counts(differences.map((s) => s.assessment.verdict)),
    additional: counts(additional.map((s) => s.assessment.verdict)),
    declared: counts(declared.map((s) => s.assessment.disposition)),
    byEntry: Object.fromEntries(
      Object.keys(counts(declared.map((s) => s.status))).map((status) => {
        const rows = declared.filter((s) => s.status === status);
        const decisions = counts(rows.map((s) => s.assessment.disposition));
        return [
          status,
          { total: rows.length, fixture: decisions.fixture ?? 0, resolve: decisions.resolve ?? 0 },
        ];
      }),
    ),
    byVerdict: Object.fromEntries(
      Object.keys(counts(outstanding.map((s) => s.assessment.verdict))).map((verdict) => {
        const rows = outstanding.filter((s) => s.assessment.verdict === verdict);
        return [verdict, counts(rows.map((s) => s.policy?.reason ?? 'Undeclared'))];
      }),
    ),
    unresolved: issues.length,
    journeyScreens: total.filter((s) => s.journey).length,
    journeyComparisons: journeys.filter((v) => v.state !== 'isolated').length,
    isolationComparisons: journeys.filter((v) => v.state === 'isolated').length,
    exceptions: counts(
      total.flatMap((s) => (s.assessment.verdict === 'isolated-fixture' ? [s.policy!.exception!] : [])),
    ),
    replayComparisons: total.reduce((n, s) => n + (s.replay?.results.length ?? 0), 0),
    comparisons: entries.length,
    controlComparisons: controls.filter((v) => v.state !== 'receipt').length,
    interactions: variants.filter((v) => v.state === 'theme-menu').length,
    resultScreens: persisted.length,
    resultComparisons: receipts.length,
    matrix: counts(entries.map((v) => v.width + ' ' + v.theme + (changed(v) ? ' different' : ' equal'))),
    changedScreens: total.filter((s) => s.changed).length,
    changedVariants: entries.filter(changed).length,
    fields: counts(total.flatMap((s) => s.fields)),
    changedPixels: entries.filter((v) => v.changed).length,
  };
  const report = { ...a, screens, summary, debt, changes, viewer };
  const save = (name: string, text: string) => writeFileSync(join(output, name), text);
  const data = JSON.stringify(report);
  save('report.json', data);
  if (changes) {
    const byId = new Map(screens.map((s) => [s.id, s]));
    save(
      'resolution.csv',
      csv([
        [
          'Change',
          'Screen',
          'Title',
          'Workflows',
          'URL',
          'Web source',
          'Design source',
          'Previous verdict',
          'Previous finding',
          'Current verdict',
          'Current evidence',
          'Current entry',
          'Equivalent inputs',
          'Journey',
          'Saved result',
          'Proposed',
        ],
        ...changes.map(({ id, status, original, latest }) => {
          const s = byId.get(id)!;
          return [
            status,
            id,
            s.title,
            s.workflows.join(' '),
            s.url ?? '',
            s.web ?? '',
            s.design ?? '',
            original.verdict,
            original.explanation,
            latest.verdict,
            latest.explanation,
            s.status,
            s.parity,
            s.journey?.steps?.join(' → ') ?? '',
            s.resultSteps?.join(' → ') ?? '',
            String(s.proposed),
          ];
        }),
      ]),
    );
  } else rmSync(join(output, 'resolution.csv'), { force: true });
  save(
    'saved-results.csv',
    csv([
      ['Screen', 'URL', 'Activity team', 'Observed steps', 'Return comparisons', 'Verdict', 'Explanation'],
      ...persisted.map((s) => [
        s.id,
        s.url ?? '',
        s.resultTeam!,
        s.resultSteps?.join(' → ') ?? '',
        [...s.variants, ...(s.control?.results ?? [])].filter((v) => v.state === 'receipt').length,
        s.assessment.verdict,
        s.assessment.explanation,
      ]),
    ]),
  );
  save(
    'page-revisions.csv',
    csv([
      [
        'Relative page path',
        'Web ' + a.revisions.head,
        'Design ' + a.revisions.head,
        'Web ' + a.revisions.against + ' ' + a.revisions.reference,
        'Local pair',
        'Inventory mismatch',
        'Uncommitted files',
        'Path result',
      ],
      ...a.revisions.rows.map((row) => [
        row.path,
        row.web ?? '',
        row.design ?? '',
        row.reference ?? '',
        row.working ? 'yes' : 'no',
        row.inventoryMismatch ? 'yes' : 'no',
        row.pending.join(' · '),
        row.problems.join(' · ') || 'match',
      ]),
    ]),
  );
  save(
    'page-files.csv',
    csv([
      ['Web file', 'Design file', 'Comparison', 'Result'],
      ...a.tree.pairs.map((pair) => [
        pair.web,
        pair.design,
        pair.comparison,
        a.tree.issues.find((issue) => issue.file === pair.design)?.rule ?? 'match',
      ]),
      ...a.tree.issues
        .filter((issue) => !a.tree.pairs.some((pair) => pair.design === issue.file))
        .map((issue) => ['', issue.file, issue.detail, issue.rule]),
    ]),
  );
  save(
    'report.html',
    readFileSync(new URL('report.html', import.meta.url), 'utf8').replace('/*DATA*/', () =>
      data.replaceAll('<', '\\u003c'),
    ),
  );
  const added = new Set(debt.added);
  save(
    'source.csv',
    csv([
      ['Issue ID', 'Severity', 'Rule', 'Source', 'Line', 'Paired web line', 'Detail', 'Disposition'],
      ...a.findings.map((f) => [
        f.id,
        f.severity,
        f.rule,
        f.file,
        f.line,
        f.peer ? f.peer.file + ':' + f.peer.line : '',
        f.detail,
        f.severity === 'review' ? 'review' : added.has(f.id) ? 'new' : 'existing',
      ]),
    ]),
  );
  save(
    'screens.csv',
    csv([
      [
        'Screen',
        'Workflow',
        'Page',
        'Scenario',
        'Address',
        'Web',
        'Design',
        'Classification',
        'Proposed',
        'Entry status',
        'Equal-input rendering',
        'Disposition',
        'Verdict',
        'Explanation',
        'Journey',
        'Region',
        'Exception',
        'Intent',
        'Journey actions',
        'Journey errors',
        'Entry repeats',
        'State comparisons',
        'Comparisons',
        'Different',
        'Fields',
        'Notes',
        'Errors',
        'Example path',
        'Web value',
        'Design value',
      ],
      ...screens.map((s) => [
        s.id,
        s.workflows.join(' '),
        s.page,
        s.scenario ?? '',
        s.url,
        s.web,
        s.design,
        s.probe ? 'probe' : 'catalog',
        String(s.proposed),
        s.status,
        s.parity,
        s.assessment.disposition,
        s.assessment.verdict,
        s.assessment.explanation,
        s.policy?.journey ?? '',
        s.policy?.region ?? '',
        s.policy?.exception ?? '',
        s.policy?.reason ?? '',
        s.journey?.steps?.join(' / ') ?? '',
        s.journey?.errors.join(' / ') ?? '',
        s.repeats?.map((r) => r.status).join(' / ') ?? '',
        s.replay?.results.length ?? 0,
        s.variants.length,
        s.changed,
        s.fields.join(' '),
        s.notes.join(' / '),
        s.errors.join(' / '),
        s.example?.path ?? '',
        s.example?.web ?? '',
        s.example?.design ?? '',
      ]),
    ]),
  );
  save(
    'fixture-review.csv',
    csv([
      [
        'Screen',
        'Title',
        'Workflows',
        'Page',
        'Web source',
        'Design source',
        'URL',
        'Scenario',
        'Proposed',
        'Entry label',
        'Entry changes',
        'Rendering',
        'Disposition',
        'Verdict',
        'Reason',
        'Task',
        'Region',
        'Exception',
        'Declared intent',
        'Initializer removed',
        'Journey result',
        'Journey steps',
        'Journey errors',
        'Remaining measured fields',
        'Remaining sample path',
        'Remaining field',
        'Web after task',
        'Design after task',
        'Entry web sample',
        'Entry design sample',
        'Entry evidence',
        'Replay evidence',
        'Journey evidence',
      ],
      ...declared.map((s) => {
        return [
          s.id,
          s.title,
          s.workflows.join(' '),
          s.page,
          s.web,
          s.design,
          s.url,
          s.scenario ?? '',
          String(s.proposed),
          s.status,
          s.changed,
          s.parity,
          s.assessment.disposition,
          s.assessment.verdict,
          s.assessment.explanation,
          s.policy?.journey ?? '',
          s.policy?.region ?? '',
          s.policy?.exception ?? '',
          s.policy?.reason ?? '',
          s.control?.status ?? '',
          s.journey?.status ?? '',
          s.journey?.steps?.join(' / ') ?? '',
          s.journey?.errors.join(' / ') ?? '',
          s.remainingFields.join(' '),
          s.remaining?.path ?? '',
          s.remaining?.field ?? '',
          s.remaining?.web ?? '',
          s.remaining?.design ?? '',
          s.example?.web ?? '',
          s.example?.design ?? '',
          'screens/' + s.id + '.json',
          s.replay ? 'states/' + s.id + '.json' : '',
          s.journey ? 'journeys/' + s.id + '.json' : '',
        ];
      }),
    ]),
  );
  save(
    'comparisons.csv',
    csv([
      [
        'Screen',
        'State',
        'Width',
        'Theme',
        'Changed pixels',
        'Changed properties',
        'All differences',
        'Web image',
        'Design image',
        'Overlay',
      ],
      ...screens.flatMap((s) =>
        [
          { kind: '', dir: '', cells: s.variants },
          { kind: 'control ', dir: '', cells: s.control?.results ?? [] },
          { kind: 'replay ', dir: '', cells: s.replay?.results ?? [] },
          { kind: 'journey ', dir: '', cells: s.journey?.results ?? [] },
          ...(s.repeats ?? []).map((r, i) => ({
            kind: 'repeat ' + (i + 1) + ' ',
            dir: 'repeat-' + (i + 1) + '/',
            cells: r.results,
          })),
        ].flatMap(({ kind, dir, cells }) =>
          cells.map((v) => [
            s.id,
            kind + v.state,
            v.width,
            v.theme,
            v.changed,
            JSON.stringify(v.counts),
            v.examples.length ? dir + 'details/' + v.label + '.json' : '',
            ...['web', 'design', 'diff'].map((name) =>
              v.changed ? dir + 'images/' + v.label + '-' + name + '.png' : '',
            ),
          ]),
        ),
      ),
    ]),
  );
  const list = (rows: Record<string, number>) =>
    Object.entries(rows)
      .map(([k, v]) => '| ' + k + ' | ' + v + ' |')
      .join('\n');
  const sample = (value: string) => value.trim().replaceAll('|', '\\|').replaceAll('<', '&lt;') || '(empty)';
  function pair(difference: (typeof drift)[number]['remaining']) {
    if (!difference) return 'See overlay | See overlay';
    const web = difference.web.split('\n');
    const design = difference.design.split('\n');
    let line = 0;
    while (line < web.length && web[line] === design[line]) line++;
    return sample(web[line] ?? '') + ' | ' + sample(design[line] ?? '');
  }
  save(
    'summary.md',
    [
      '# UI parity review',
      ...(viewer
        ? [
            '',
            '[Viewer readiness](readiness.md) · ' +
              viewer.summary.passed +
              '/' +
              viewer.summary.actions +
              ' transitions confirmed · ' +
              (viewer.ok ? 'passed' : 'unresolved'),
          ]
        : []),
      '',
      revision,
      '',
      'Open the [interactive report](report.html) to inspect each handler, source finding and screen. The [screen inventory](screens.csv), [comparison inventory](comparisons.csv) and [source inventory](source.csv) contain individual observations.',
      '',
      '## Physical page trees',
      '',
      a.revisions.label + ' · [Committed page inventory](page-revisions.csv)',
      '',
      summary.peers +
        ' corresponding files including ' +
        summary.endpoints +
        ' endpoints. ' +
        summary.localTreeErrors +
        ' local file differences and ' +
        summary.revisionErrors +
        ' blocking revision findings. See [all file pairs](page-files.csv).',
      '',
      'Astro sources must match after resolving relative import paths. Endpoint checks compare exported HTTP methods. The design server simulates service behavior.',
      '',
      ...(summary.changes
        ? [
            '## Changes since the previous run',
            '',
            '[Resolution by screen](resolution.csv) includes every previously unresolved case and every new regression. Previous verdicts never count toward the current gate.',
            '',
            '| Change | Screens |',
            '|---|---:|',
            list(summary.changes),
            '',
            '| Previous verdict → Current verdict | Cases |',
            '|---|---:|',
            list(summary.transitions!),
            '',
          ]
        : []),
      '## Independent fixture review',
      '',
      'The [fixture inventory](fixture-review.csv) records each declared task. The [interactive report](report.html#differences) retains all raw comparisons. A matching replay alone never approves a difference.',
      '',
      '| Verdict | Screens |',
      '|---|---:|',
      list(summary.assessment),
      '',
      summary.unresolved +
        ' cases require resolution (including supplemental routes). ' +
        summary.journeyScreens +
        ' indexed tasks have independent journey records with ' +
        summary.journeyComparisons +
        ' comparisons on the ordinary build and ' +
        summary.isolationComparisons +
        ' additional comparisons after isolating a named exception in the preview.',
      '',
      ...(additional.length
        ? [
            '### Additional observations outside the declared tasks',
            '',
            '| Screen | First observation | Repeat 1 | Repeat 2 | Verdict |',
            '|---|---|---|---|---|',
            ...additional.map(
              (s) =>
                '| `' +
                s.id +
                '` | ' +
                (s.errors[0]?.split('\n')[0] ?? s.status) +
                ' | ' +
                (s.repeats?.[0]?.status ?? 'pending') +
                ' | ' +
                (s.repeats?.[1]?.status ?? 'pending') +
                ' | ' +
                s.assessment.verdict +
                ' |',
            ),
            '',
          ]
        : []),
      '### Declared fixture tasks',
      '',
      '| Entry label | Declared cases | Verified fixtures | Resolve |',
      '|---|---:|---:|---:|',
      ...Object.entries(summary.byEntry).map(
        ([label, counts]) =>
          '| ' + label + ' | ' + counts.total + ' | ' + counts.fixture + ' | ' + counts.resolve + ' |',
      ),
      '',
      'A verified fixture reproduced the requested screen via independent controls. Isolated fixtures also required one narrowly declared adjustment on the preview. A route input gap indicates a difference at the indexed URL. An unverified journey or outcome still lacks proof of the intended transition.',
      '',
      ...(Object.keys(summary.exceptions).length
        ? ['| Isolated feature | Exact matches after isolation |', '|---|---:|', list(summary.exceptions), '']
        : []),
      '| Declared intent | Initial differences | Verified fixtures | Resolve |',
      '|---|---:|---:|---:|',
      ...Object.entries(counts(declared.map((s) => s.policy?.reason ?? 'Undeclared'))).map(([reason, n]) => {
        const fixtures = declared.filter(
          (s) => (s.policy?.reason ?? 'Undeclared') === reason && s.assessment.disposition === 'fixture',
        ).length;
        return '| ' + reason + ' | ' + n + ' | ' + fixtures + ' | ' + (n - fixtures) + ' |';
      }),
      '',
      '### Outstanding declared tasks by verdict',
      '',
      ...Object.entries(summary.byVerdict).flatMap(([name, items]) => [
        '| ' + name + ' | Screens |',
        '|---|---:|',
        list(items),
        '',
      ]),
      ...(drift.length
        ? [
            '### Differences after independent actions',
            '',
            'Open the [paired comparisons](report.html#verdict-journey-drift) for all observations. The table shows one sample per screen. Each screen links to the actions and browser measurements.',
            '',
            '| Screen | Fields | Web sample | Design sample |',
            '|---|---|---|---|',
            ...drift.map(
              (s) =>
                '| [' +
                sample(s.title) +
                '](journeys/' +
                s.id +
                '.json) | ' +
                s.remainingFields.join(', ') +
                ' | ' +
                pair(s.remaining) +
                ' |',
            ),
            '',
          ]
        : []),
      '## Rendering with equivalent inputs',
      '',
      '| Evidence | Screens |',
      '|---|---:|',
      list(summary.parity),
      '',
      'Direct matches compare ordinary entry. Controls replay browser inputs in the normal web build. Inputs use the same web pages with simulated server data or display capture in an isolated build. Failed includes missing evidence. The ' +
        summary.replayComparisons +
        ' additional comparisons preserve the initialized design state. Matching a proposed view cannot establish production availability.',
      '',
      '## Saved results',
      '',
      summary.resultScreens +
        ' indexed results and ' +
        summary.resultComparisons +
        ' return comparisons. [Activity evidence](saved-results.csv) covers filtering activity and reopening the authorized result. The underlying transaction is a synthetic record. These checks do not exercise provider transactions.',
      '',
      '## Direct entry',
      '',
      summary.screens +
        ' catalog screens and ' +
        summary.probes +
        ' supplemental routes in this selection. The repository contains ' +
        summary.pages +
        ' web pages. The audit inspected ' +
        summary.files +
        ' source files.',
      '',
      summary.comparisons +
        ' entry comparisons and ' +
        summary.interactions +
        ' additional menu comparisons and ' +
        summary.controlComparisons +
        ' comparisons without the preview initializer. ' +
        summary.changedVariants +
        ' entries had at least one difference. ' +
        summary.changedPixels +
        ' had a pixel difference.',
      '',
      '| Catalog outcome | Screens |',
      '|---|---:|',
      list(summary.statuses),
      '',
      'Direct entries use loopback fixtures in both builds. A difference can reflect a prefilled control, a proposed view, a gateway restriction or a presentation change. Initializer rows matched in a second run without the preview setup script. Different rows still diverged in the second run. Seeded views include decisions and outcomes supplied only in the preview. Routing and unverified rows need investigation before visual approval. Handoff rows verify the anonymous challenge, the destination, the external scenario and a paired signed-in gateway capture. The external page itself has no production pixel comparison. Keycloak comparisons render the pinned theme in a disposable realm against offline examples with the same synthetic challenges. A match covers only sampled states.',
      '',
      '| Viewport and theme | Entries |',
      '|---|---:|',
      list(summary.matrix),
      '',
      '## Source rules',
      '',
      'Counts represent observations. Many nodes can belong to one handler or CSS block. Review items include numeric spacing, breakpoint and script usage that may be intentional. Existing findings stay visible even when the regression gate passes.',
      '',
      '| Rule | Observations |',
      '|---|---:|',
      list(summary.rules),
      '',
      '## Handler pairs with differences',
      '',
      ...a.pairs
        .filter((p) => p.mode === 'diverges')
        .map((p) => '- `' + p.web + '` → `' + p.design + '` (' + p.screens.length + ' entries)'),
      '',
      '## Workflow coverage',
      '',
      '| Workflow | Screens | Rendering matches | Entry differences | Resolve |',
      '|---|---:|---:|---:|---:|',
      ...Object.entries(a.workflows).flatMap(([id, title]) => {
        const rows = total.filter((s) => s.workflows.includes(id));
        return rows.length
          ? [
              '| ' +
                id +
                ' ' +
                title +
                ' | ' +
                rows.length +
                ' | ' +
                rows.filter((s) => ['direct', 'controls', 'inputs'].includes(s.parity)).length +
                ' | ' +
                rows.filter((s) => s.changed).length +
                ' | ' +
                rows.filter((s) => s.assessment.disposition === 'resolve').length +
                ' |',
            ]
          : [];
      }),
      '',
      'Workflow memberships may overlap. Difference counts can include routing and unverified rows.',
      '',
    ].join('\n'),
  );
  return report;
}
