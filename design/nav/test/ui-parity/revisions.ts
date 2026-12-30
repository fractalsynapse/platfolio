import { execFileSync } from 'node:child_process';
import { nav, web } from './source.ts';

// Use Git objects, never a second checkout or a fallback route. A checkout can
// have a perfectly matched tree even though a missing file will not ship.
type Entries = Map<string, string>;
function git(...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}
function commit(ref: string) {
  return git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim();
}
function inventory(sha: string, root: string) {
  const paths: Entries = new Map();
  for (const row of git('ls-tree', '-r', '-z', '--full-tree', sha, '--', root).split('\0')) {
    if (!row) continue;
    const path = row.slice(row.indexOf('\t') + 1);
    if (!path.startsWith(root)) throw Error('Unexpected page tree path ' + path);
    paths.set(path.slice(root.length), row.split(' ')[0]!);
  }
  return paths;
}

export function comparePaths(
  product: Entries,
  design: Entries,
  reference: Entries,
  working: Set<string>,
  changed: Set<string> = new Set(),
) {
  const paths = [...new Set([...product.keys(), ...design.keys(), ...reference.keys(), ...working])].sort();
  return paths.map((path) => {
    const webMode = product.get(path),
      designMode = design.get(path),
      refMode = reference.get(path);
    const problems: string[] = [];
    if (!webMode) problems.push('Missing from committed web pages');
    if (!designMode) problems.push('Missing from committed design pages');
    if (!refMode) problems.push('Absent from reference web pages');
    if (!working.has(path)) problems.push('No local file pair');
    const pending = [web + path, nav + path].filter((file) => changed.has(file));
    for (const file of pending) problems.push('Uncommitted handler ' + file);
    if ([webMode, designMode, refMode].some((mode) => mode && !/^100(644|755)$/.test(mode)))
      problems.push('Expected a regular file');
    if (webMode && designMode && refMode && (webMode !== designMode || webMode !== refMode))
      problems.push('File modes differ');
    return {
      path,
      web: webMode,
      design: designMode,
      reference: refMode,
      working: working.has(path),
      pending,
      inventoryMismatch: problems.length > pending.length,
      problems,
    };
  });
}

export function revisionCounts(rows: ReturnType<typeof comparePaths>) {
  return {
    inventoryMismatches: rows.filter((row) => row.inventoryMismatch).length,
    uncommittedPaths: rows.filter((row) => row.pending.length).length,
    uncommittedFiles: rows.reduce((total, row) => total + row.pending.length, 0),
  };
}

export function pageRevisions(pairs: { web: string }[], against?: string) {
  const head = commit('HEAD');
  const branch = git('branch', '--show-current').trim() || 'detached HEAD';
  const product = inventory(head, web);
  const design = inventory(head, nav);
  const reference = against ? commit(against) : head;
  const expected = against ? inventory(reference, web) : product;
  if (!expected.size) throw Error('No web page tree at ' + (against ?? 'HEAD'));
  const changed = new Set(
    [
      git('diff', '--name-only', '-z', head, '--', web, nav),
      git('ls-files', '--others', '--exclude-standard', '-z', '--', web, nav),
    ].flatMap((paths) => paths.split('\0').filter(Boolean)),
  );
  const rows = comparePaths(
    product,
    design,
    expected,
    new Set(pairs.map((pair) => pair.web.slice(web.length))),
    changed,
  );
  const differences = rows.filter((row) => row.problems.length);
  const counts = revisionCounts(rows);
  const label =
    branch +
    '@' +
    head.slice(0, 9) +
    ' · ' +
    product.size +
    ' web · ' +
    design.size +
    ' design · ' +
    (against ?? 'HEAD') +
    '@' +
    reference.slice(0, 9) +
    ' · ' +
    expected.size +
    ' reference web files · ' +
    counts.inventoryMismatches +
    ' path or mode discrepancies · ' +
    counts.uncommittedPaths +
    ' paths with uncommitted edits (' +
    counts.uncommittedFiles +
    ' files) · ' +
    (against ? 'strict revision gate' : 'local check, revision findings advisory');
  return {
    head,
    branch,
    against: against ?? 'HEAD',
    reference,
    label,
    rows,
    differences,
    counts,
    strict: !!against,
  };
}
