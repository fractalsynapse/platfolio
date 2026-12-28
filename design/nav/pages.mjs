// The filesystem is authoritative. A fallback route, symlink, or shared view
// cannot stand in for a missing file, even when it renders the expected markup.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, lstatSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { adapters } from './routes.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const web = 'apps/web/src/pages/';
const nav = 'design/nav/src/pages/';
function inventory(dir) {
  return new Map(
    readdirSync(dir, { recursive: true, withFileTypes: true }).map((entry) => [
      relative(dir, resolve(entry.parentPath, entry.name)),
      entry.isFile() ? 'file' : entry.isDirectory() ? 'directory' : 'unsupported',
    ]),
  );
}
function adapter(base, file) {
  const origin = resolve(base, web, file);
  const peer = resolve(base, nav, file);
  return readFileSync(origin, 'utf8').replace(
    /((?:from\s*|import\s*\(?\s*)['"])(\.{1,2}\/[^'"]+)/g,
    (_, prefix, id) => prefix + relative(dirname(peer), resolve(dirname(origin), id)),
  );
}
function methods(file) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  const names = [];
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (!statement.isTypeOnly && statement.exportClause && ts.isNamedExports(statement.exportClause))
        for (const item of statement.exportClause.elements) if (!item.isTypeOnly) names.push(item.name.text);
    } else if (statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      if (ts.isFunctionDeclaration(statement) && statement.body) names.push(statement.name?.text);
      if (ts.isVariableStatement(statement))
        for (const declaration of statement.declarationList.declarations)
          if (declaration.initializer) names.push(declaration.name.text);
    }
  }
  return names
    .filter((name) => /^(GET|POST|PATCH|DELETE|PUT|OPTIONS|HEAD|ALL)$/.test(name))
    .sort()
    .join(', ');
}
export function comparePages(base = root) {
  const files = inventory(resolve(base, web));
  const peers = inventory(resolve(base, nav));
  const pairs = [];
  const issues = [];
  for (const file of [...new Set([...files.keys(), ...peers.keys()])].sort()) {
    const kind = files.get(file);
    const peer = peers.get(file);
    const issue = (rule, detail) => issues.push({ file: nav + file, rule: 'tree.' + rule, detail });
    if (!kind) issue('extra', 'No product path at ' + web + file);
    else if (!peer) issue('missing', 'Missing peer of ' + web + file);
    else if (kind !== peer || kind === 'unsupported')
      issue('type', 'Expected regular files and directories at ' + web + file + ' and ' + nav + file);
    else if (kind === 'file') {
      const astro = file.endsWith('.astro');
      const left = resolve(base, web, file);
      const right = resolve(base, nav, file);
      let comparison = 'Astro handler';
      if (astro) {
        if (readFileSync(right, 'utf8') !== adapter(base, file))
          issue(
            'handler',
            'Page diverged from ' + web + file + '. Review changes before running pnpm run design:sync.',
          );
      } else if (file.endsWith('.ts')) {
        const expected = methods(left);
        const actual = methods(right);
        comparison = 'Endpoint ' + expected;
        if (!expected || expected !== actual)
          issue('method', web + file + ' exports ' + expected + ' vs ' + (actual || 'no HTTP methods'));
      } else {
        comparison = 'File contents';
        if (!readFileSync(left).equals(readFileSync(right)))
          issue('contents', 'File diverged from ' + web + file);
      }
      pairs.push({ web: web + file, design: nav + file, comparison });
    }
  }
  return { pairs, issues };
}
export function pageDifferences(base = root) {
  return comparePages(base).issues;
}
if (import.meta.main) {
  // Only explicitly reviewed routes. Never copy authentication or machine endpoints.
  if (pageDifferences().some((issue) => issue.rule === 'tree.type'))
    throw Error('Resolve page type differences before syncing.');
  for (const page of ['index', ...adapters]) {
    const file = page + '.astro';
    const peer = resolve(root, nav, file);
    mkdirSync(dirname(peer), { recursive: true });
    if (lstatSync(peer, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error('Refusing to write ' + peer);
    const source = adapter(root, file);
    if (!lstatSync(peer, { throwIfNoEntry: false }) || readFileSync(peer, 'utf8') !== source)
      writeFileSync(peer, source);
  }
}
