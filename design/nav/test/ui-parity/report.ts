import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
export function report(
  output: string,
  a: Audit,
  results: Result[],
  debt: ReturnType<typeof compareBaseline>,
  revision: string,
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
    return {
      ...s,
      status: row?.status ?? 'static',
      errors: row?.errors ?? [],
      notes: row?.notes ?? [],
      variants,
      fields,
      example,
      statuses: row?.statuses,
      control: row?.control,
      replay: row?.replay,
      parity: row ? parity(row) : 'static',
      changed: changedVariants.length,
    };
  });
  const total = screens.filter((s) => !s.probe);
  const variants = total.flatMap((s) => s.variants);
  const controls = total.flatMap((s) => s.control?.results ?? []);
  const entries = variants.filter((v) => v.state === 'entry');
  const summary = {
    revision,
    workflows: Object.keys(a.workflows).length,
    pages: a.pages,
    peers: a.tree.pairs.length,
    endpoints: a.tree.pairs.filter((row) => row.web.endsWith('.ts')).length,
    treeErrors: a.tree.issues.length,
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
    replayComparisons: total.reduce((n, s) => n + (s.replay?.results.length ?? 0), 0),
    comparisons: entries.length,
    controlComparisons: controls.length,
    interactions: variants.length - entries.length,
    matrix: counts(entries.map((v) => v.width + ' ' + v.theme + (changed(v) ? ' different' : ' equal'))),
    changedScreens: total.filter((s) => s.changed).length,
    changedVariants: entries.filter(changed).length,
    fields: counts(total.flatMap((s) => s.fields)),
    changedPixels: entries.filter((v) => v.changed).length,
  };
  const report = { ...a, screens, summary, debt };
  const save = (name: string, text: string) => writeFileSync(join(output, name), text);
  const data = JSON.stringify(report);
  save('report.json', data);
  save(
    'page-revisions.csv',
    csv([
      [
        'Relative page path',
        'Web ' + a.revisions.head,
        'Design ' + a.revisions.head,
        'Web ' + a.revisions.against + ' ' + a.revisions.reference,
        'Local pair',
        'Path result',
      ],
      ...a.revisions.rows.map((row) => [
        row.path,
        row.web ?? '',
        row.design ?? '',
        row.reference ?? '',
        row.working ? 'yes' : 'no',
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
        'State parity',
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
        [...s.variants, ...(s.control?.results ?? []), ...(s.replay?.results ?? [])].map((v) => [
          s.id,
          v.label.startsWith(s.id + '-state-')
            ? 'replay ' + v.state
            : v.label.startsWith(s.id + '-control-')
              ? 'control ' + v.state
              : v.state,
          v.width,
          v.theme,
          v.changed,
          JSON.stringify(v.counts),
          v.examples.length ? 'details/' + v.label + '.json' : '',
          ...['web', 'design', 'diff'].map((name) =>
            v.changed ? 'images/' + v.label + '-' + name + '.png' : '',
          ),
        ]),
      ),
    ]),
  );
  const list = (rows: Record<string, number>) =>
    Object.entries(rows)
      .map(([k, v]) => '| ' + k + ' | ' + v + ' |')
      .join('\n');
  save(
    'summary.md',
    [
      '# UI parity review',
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
        summary.treeErrors +
        ' differences. See [all file pairs](page-files.csv).',
      '',
      'Astro sources must match after resolving relative import paths. Endpoint checks compare exported HTTP methods. The design server simulates service behavior.',
      '',
      '## State parity',
      '',
      '| Evidence | Screens |',
      '|---|---:|',
      list(summary.parity),
      '',
      'Direct matches compare ordinary entry. Controls replay browser inputs in the normal web build. Inputs use the same web pages with simulated server data or display capture in an isolated build. Failed includes missing evidence. The ' +
        summary.replayComparisons +
        ' additional comparisons preserve the initialized design state. Matching a proposed view cannot establish production availability.',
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
      '| Workflow | Screens | State matches | Entry differences | Failed |',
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
                rows.filter((s) => s.parity === 'failed').length +
                ' |',
            ]
          : [];
      }),
      '',
      'Workflow memberships may overlap. Difference counts can include routing and unverified rows.',
      '',
    ].join('\n'),
  );
  return summary;
}
