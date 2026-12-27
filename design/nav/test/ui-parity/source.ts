import { parse } from '@astrojs/compiler/sync';
import postcss from 'postcss';
import ts from 'typescript';
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

export const web = 'apps/web/src/pages/';
export const nav = 'design/nav/src/pages/';
export const shared = 'packages/ui/src/';
export const artwork = /\.(?:avif|webp|png|jpe?g|gif|svg|ico|woff2?|ttf|otf|mp4|webm)$/i;
export const digest = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
export interface Issue {
  rule: string;
  file: string;
  line: number;
  detail: string;
  peer?: { file: string; line: number };
  severity: 'error' | 'review';
}
export interface Part {
  line: number;
  depth: number;
  name: string;
  attrs: string;
}
export interface Source {
  issues: Issue[];
  parts: Part[];
  imports: string[];
  regions: string[];
  slots: string[];
  components: string[];
}
const compact = (s: string) => s.trim().replace(/\s+/g, ' ');
const tokens = new Set([shared + 'styles/palette.css', shared + 'styles/tokens.css']);
const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

export function resolveImport(file: string, raw: string) {
  const id = raw.split('?')[0]!;
  if (id === '@platfolio/ui/sdk') return shared + 'sdk/client.ts';
  const path = id.startsWith('@platfolio/ui/')
    ? shared + id.slice('@platfolio/ui/'.length)
    : id.startsWith('.')
      ? join(dirname(file), id)
      : id;
  if (path === id && !id.startsWith('.')) return path;
  return (
    [path, ...['.ts', '.tsx', '.js', '.astro', '/index.ts', '/index.tsx'].map((ext) => path + ext)].find(isFile) ??
    normalize(path)
  );
}

export function analyze(file: string, source: string): Source {
  const result: Source = { issues: [], parts: [], imports: [], regions: [], slots: [], components: [] };
  const names = new Map<string, string>();
  const ui = file.startsWith(shared);
  const page = file.startsWith('design/nav/src/review/') || file.startsWith(nav) || file.startsWith(web);
  const add = (rule: string, line: number, detail: string, review = false) =>
    result.issues.push({
      rule,
      line,
      file,
      detail: compact(detail),
      severity: review ? 'review' : 'error',
    });
  function dependency(raw: string, line: number) {
    const target = resolveImport(file, raw);
    if (!result.imports.includes(target)) result.imports.push(target);
    if (
      !file.startsWith('design/') &&
      !/^design\/(?:openapi|sitemap|mcp)\.yaml$/.test(target) &&
      /^(design\/|@platfolio\/design\b)/.test(target)
    )
      add('boundary.design', line, raw);
    if (ui && /^(apps\/web\/|@platfolio\/web\b)/.test(target)) add('boundary.gateway', line, raw);
    if (target.endsWith('.css') && ui && target.startsWith('apps/')) add('css.origin', line, raw);
    if (artwork.test(target)) {
      if (!target.startsWith(shared + 'assets/')) add('asset.origin', line, raw);
      else if (!isFile(target)) add('asset.missing', line, target);
    } else if (
      (raw.startsWith('.') || raw.startsWith('@platfolio/ui/')) &&
      !isFile(target) &&
      !target.endsWith('.d.ts')
    )
      add('import.unresolved', line, raw);
    return target;
  }
  function asset(value: string, line: number) {
    if (value.startsWith('data:')) return add('asset.embedded', line, value.slice(0, 70), ui);
    if (artwork.test(value.split(/[?#]/)[0]!) || /^(?:https?:)?\/\//.test(value)) dependency(value, line);
  }
  function styles(text: string, line: number) {
    if (!ui) add('css.local', line, 'Stylesheet outside packages/ui · ' + digest(text).slice(0, 12));
    try {
      const sheet = postcss.parse(text, { from: file });
      sheet.walkAtRules((rule) => {
        const at = line + (rule.source?.start?.line ?? 1) - 1;
        if (rule.name === 'import') dependency(rule.params.replace(/^["']|["']$/g, ''), at);
        if (['media', 'container'].includes(rule.name) && /\d(?:px|em|rem)\b/.test(rule.params))
          add('css.breakpoint', at, '@' + rule.name + ' ' + rule.params, true);
      });
      sheet.walkDecls((decl) => {
        const at = line + (decl.source?.start?.line ?? 1) - 1;
        const text =
          (decl.parent?.type === 'rule' ? decl.parent.selector + ' · ' : '') + decl.prop + ': ' + decl.value;
        const value = decl.value.replace(/url\(\s*["']?([^"')]+)["']?\s*\)/gi, (_, url: string) => {
          asset(url, at);
          return '';
        });
        if (tokens.has(file)) return;
        if (
          /#[a-f\d]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|hwb|lab|lch|color)\(|\b(?:black|white|red|blue|green)\b/i.test(
            value,
          )
        )
          add('css.color', at, text);
        if (decl.important) add('css.important', at, text, true);
        if (
          /^(?:padding|gap|margin|column-gap|row-gap|inset|border-radius|font-size|line-height|letter-spacing)(?:-|$)/.test(
            decl.prop,
          ) &&
          /(?:[1-9]\d*|\d*\.\d+)(?:px|r?em)\b/.test(value)
        )
          add('css.dimension', at, text, true);
        if (decl.prop === 'font-family' && !value.includes('var(')) add('css.font', at, text, true);
      });
    } catch (e) {
      add('syntax.css', line, String(e).split('\n')[0]!);
    }
  }
  function script(text: string, line: number) {
    const ast = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const at = (n: ts.Node) => line + ast.getLineAndCharacterOfPosition(n.getStart()).line;
    function visit(n: ts.Node) {
      if (
        (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) &&
        n.moduleSpecifier &&
        ts.isStringLiteral(n.moduleSpecifier)
      ) {
        const target = dependency(n.moduleSpecifier.text, at(n));
        if (ts.isImportDeclaration(n)) {
          const clause = n.importClause;
          if (clause?.name) names.set(clause.name.text, target);
          const named = clause?.namedBindings;
          if (named && ts.isNamedImports(named))
            for (const spec of named.elements)
              names.set(spec.name.text, target + '#' + (spec.propertyName ?? spec.name).text);
          if (named && ts.isNamespaceImport(named)) names.set(named.name.text, target);
        }
      }
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const mod = n.arguments[0];
        if (mod && ts.isStringLiteral(mod)) dependency(mod.text, at(n));
        else add('import.dynamic', at(n), n.getText(), true);
      }
      if (
        ts.isNewExpression(n) &&
        n.expression.getText() === 'URL' &&
        n.arguments?.[0] &&
        ts.isStringLiteral(n.arguments[0])
      )
        asset(n.arguments[0].text, at(n));
      if (ts.isJsxAttribute(n)) {
        const key = n.name.getText();
        if (key === 'style') add('css.inline', at(n), n.getText(), ui);
        if (n.initializer && ts.isStringLiteral(n.initializer) && ['src', 'poster'].includes(key))
          asset(n.initializer.text, at(n));
      }
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        const name = n.left.getText();
        if (/\.style(?:\.|\[|$)/.test(name)) add('css.script', at(n), n.getText(), true);
        if (!ui && /\.(?:innerHTML|outerHTML|textContent|className)$/.test(name))
          add('ui.script', at(n), n.getText(), true);
        if (file.startsWith('design/') && /\.(?:open|value|checked|readOnly|selected|files)$/.test(name))
          add('ui.initializer', at(n), name, true);
      }
      if (
        ts.isCallExpression(n) &&
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.name.text === 'setProperty' &&
        n.expression.expression.getText().endsWith('.style')
      )
        add('css.script', at(n), n.getText(), true);
      ts.forEachChild(n, visit);
    }
    visit(ast);
  }
  if (!ui && !page && /\.(astro|tsx)$/.test(file))
    add('ui.local-component', 1, 'Presentation module outside packages/ui');
  if (file.endsWith('.css')) styles(source, 1);
  else if (!file.endsWith('.astro')) script(source, 1);
  else {
    const parsed = parse(source, {});
    for (const d of parsed.diagnostics) if (d.severity === 1) add('syntax.astro', d.location?.line ?? 1, d.text);
    type Node = (typeof parsed.ast.children)[number];
    function visit(node: Node, depth: number, expression = false) {
      const line = node.position?.start.line ?? 1;
      const part = (name: string, attrs = '') => result.parts.push({ name, depth, line, attrs });
      if (node.type === 'frontmatter') return script(node.value, line);
      if (node.type === 'text') {
        const text = compact(node.value);
        if (!text) return;
        if (expression) {
          if (/&&|\?|:|\.map\(|=>|\|\|/.test(text)) part('condition', text);
          else part('parameter');
        } else {
          part('copy', text);
          if (page) add('ui.page-copy', line, text);
        }
        return;
      }
      if (!('children' in node)) return;
      if ('name' in node) {
        const raw = node.name;
        if (['style', 'script'].includes(raw)) {
          const child = node.children[0];
          if (child?.type === 'text')
            (raw === 'style' ? styles : script)(child.value, child.position?.start.line ?? line);
          if (raw === 'style') return;
          if (page) add('ui.page-script', line, 'Review client behavior in page adapter', true);
        }
        const name = names.get(raw) ?? raw;
        if (node.type === 'component') result.components.push(name);
        if (page && node.type === 'element' && raw !== 'slot') add('ui.page-markup', line, '<' + raw + '>');
        const attrs = node.attributes
          .map((attr) => {
            const at = attr.position?.start.line ?? line;
            const { name: key, value } = attr;
            if (key === 'data-region') result.regions.push(value);
            if (key === 'slot' || (raw === 'slot' && key === 'name')) result.slots.push(value);
            if (key === 'style') add('css.inline', at, raw + ' ' + value, ui);
            if (
              ['src', 'poster', 'href'].includes(key) &&
              attr.kind === 'quoted' &&
              (key !== 'href' || artwork.test(value))
            )
              asset(value, at);
            if (attr.kind === 'spread') return '...';
            if (
              /^(?:slot|class|class:list|data-region|client:.*|is:.*|role|name|type|set:.*)$/.test(key) ||
              (attr.kind === 'quoted' && node.type === 'element' && key !== 'href')
            )
              return key + '=' + compact(value);
            return key;
          })
          .sort();
        part(name, attrs.join(' '));
      }
      if (!('name' in node && node.name === 'script'))
        for (const child of node.children) visit(child, depth + 1, node.type === 'expression');
    }
    for (const node of parsed.ast.children) visit(node, 0);
  }
  return result;
}
