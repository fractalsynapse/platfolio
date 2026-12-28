import { pageRevisions } from './revisions.ts';
import { parse } from 'yaml';
import { formContext, initialIdentity } from '../../../fixtures/scenarios/identity.ts';
import { comparePages } from '../../pages.mjs';
import { entries, sessionScreen } from './probes.ts';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { catalog, order, readDesign } from '../../../viewer/catalog/index.ts';
import {
  alternatePage,
  applicationHost,
  identityTarget,
  routePattern,
  specificity,
} from '../../../viewer/catalog/targets.ts';
import { adapters } from '../../routes.mjs';
import { analyze, artwork, digest, nav, shared, web, type Issue, type Source, type Part } from './source.ts';

const review = 'design/nav/src/review/';
const shells = new Set(['reference.astro', 'viewer.astro']);
const handoffs = new Set([
  'payments/[id].astro',
  'provider.astro',
  'support-authorization.astro',
  'identity/provider.astro',
  'feedback-result.astro',
]);
export const roots = [
  'apps/web/src',
  'apps/web/public',
  'design/nav/src',
  'design/nav/public',
  'design/fixtures/runtime',
  shared,
  ...readdirSync('integrations').map((name) => 'integrations/' + name + '/web'),
];
function files(dir: string) {
  return existsSync(dir)
    ? readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .map((p) => join(dir, p))
        .sort()
    : [];
}
function collect(file: string, sources: Map<string, Source>) {
  const found = new Set<string>();
  function visit(path: string) {
    if (found.has(path)) return;
    found.add(path);
    for (const target of sources.get(path)?.imports ?? []) visit(target);
  }
  visit(file);
  const list = [...found].sort();
  const unique = (items: string[]) => [...new Set(items)].sort();
  return {
    files: list.filter((p) => sources.has(p) || artwork.test(p)),
    regions: unique(list.flatMap((p) => sources.get(p)?.regions ?? [])),
    slots: unique(list.flatMap((p) => sources.get(p)?.slots ?? [])),
    components: unique(list.flatMap((p) => sources.get(p)?.components ?? [])),
  };
}

const key = (p: Part) => [p.depth, p.name, p.attrs].join(' ').trim();
export function compareHandlers(webPath: string, designPath: string, a: Source, b: Source) {
  const issues: Issue[] = [];
  const add = (rule: string, line: number, detail: string, webLine: number) =>
    issues.push({
      rule,
      line,
      file: designPath,
      peer: { file: webPath, line: webLine },
      detail,
      severity: 'error',
    });
  const pass = b.parts.length === 1 && b.parts[0]?.name === webPath;
  if (!pass) {
    // Align sequences by longest common subsequence so one wrapper cannot cause a
    // cascade of false substitutions. Retain both locations even for removals.
    const x = a.parts,
      y = b.parts;
    const scores = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--)
        scores[i]![j] =
          key(x[i]!) === key(y[j]!)
            ? 1 + scores[i + 1]![j + 1]!
            : Math.max(scores[i + 1]![j]!, scores[i]![j + 1]!);
    for (let i = 0, j = 0; i < x.length || j < y.length;) {
      const from = x[i],
        to = y[j];
      if (from && to && key(from) === key(to)) {
        i++;
        j++;
        continue;
      }
      const removed = !to || (!!from && scores[i + 1]![j]! >= scores[i]![j + 1]!);
      const part = removed ? from! : to!;
      const rule =
        part.name === 'condition'
          ? 'condition'
          : part.name === 'copy'
            ? 'copy'
            : /\bslot[ =]|data-region=/.test(key(part))
              ? 'slot'
              : part.name.includes('/')
                ? 'component'
                : 'structure';
      add(
        'handler.' + rule,
        to?.line ?? y.at(-1)?.line ?? 1,
        (removed ? 'Only web · ' : 'Only design · ') + webPath + ' · ' + key(part),
        from?.line ?? x.at(-1)?.line ?? 1,
      );
      if (removed) i++;
      else j++;
    }
  }
  return { issues, mode: pass ? 'delegates' : issues.length ? 'diverges' : 'equivalent' };
}

export function fingerprint(issues: Issue[]) {
  const seen = new Map<string, number>();
  return issues.map((issue) => {
    const hash = digest(JSON.stringify([issue.file, issue.rule, issue.detail])).slice(0, 20);
    const n = (seen.get(hash) ?? 0) + 1;
    seen.set(hash, n);
    return { ...issue, id: hash + '-' + n };
  });
}

export function audit(against?: string) {
  const issues: Issue[] = [];
  const add = (rule: string, file: string, detail: string, review = false) =>
    issues.push({ file, detail, rule, line: 1, severity: review ? 'review' : 'error' });
  const sources = new Map<string, Source>();
  const assets: Record<string, string> = {};
  const copies = new Map<string, string>();
  const physical = roots.flatMap(files);
  const pairs = new Map<
    string,
    {
      web: string;
      design: string;
      mode: string;
      from: ReturnType<typeof collect>;
      to: ReturnType<typeof collect>;
      screens: string[];
    }
  >();
  const inventory = physical.filter((f) => f.startsWith(web) && f.endsWith('.astro'));
  for (const file of physical) {
    const asset = artwork.test(file);
    if (!asset && !/\.(?:astro|css|tsx?|m?js)$/.test(file)) continue;
    if (file.startsWith(review) && shells.has(file.slice(review.length))) continue;
    const bytes = readFileSync(file);
    if (asset || /\.(?:astro|tsx|css)$/.test(file)) {
      const hash = digest(bytes);
      const copy = copies.get(hash);
      if (copy && !(file.startsWith(nav) && file.endsWith('.astro') && copy === web + file.slice(nav.length)))
        add(asset ? 'asset.duplicate' : 'ui.duplicate', file, copy);
      copies.set(hash, file);
      if (asset) {
        assets[file] = hash;
        if (!file.startsWith(shared + 'assets/'))
          add('asset.location', file, 'Move product artwork to packages/ui/src/assets');
        continue;
      }
    }
    const info = analyze(file, bytes.toString());
    sources.set(file, info);
    issues.push(...info.issues);
  }
  function pair(file: string, other: string) {
    const name = file + '|' + other;
    const existing = pairs.get(name);
    if (existing) return existing;
    const a = sources.get(file),
      b = sources.get(other);
    let mode = file === other ? 'shared' : !file ? 'prototype' : 'missing';
    if (file && (!a || !b)) add('route.missing', a ? other : file, 'No matching adapter for ' + file);
    if (a && b && a !== b) {
      const comparison = compareHandlers(file, other, a, b);
      mode = comparison.mode;
      issues.push(...comparison.issues);
    }
    const from = collect(file, sources),
      to = collect(other, sources);
    if (a && b)
      for (const field of ['regions', 'slots', 'components'] as const) {
        for (const part of from[field])
          if (!to[field].includes(part)) add('graph.' + field, other, 'Only web · ' + file + ' · ' + part);
        for (const part of to[field])
          if (!from[field].includes(part))
            add('graph.' + field, other, 'Only design · ' + file + ' · ' + part);
      }
    const result = { web: file, design: other, from, to, mode, screens: [] as string[] };
    pairs.set(name, result);
    return result;
  }
  const tree = comparePages();
  const revisions = pageRevisions(tree.pairs, against);
  // Report pending paths while editing. A requested branch comparison is
  // strict even when local, uncommitted files have repaired the checkout.
  if (against)
    for (const row of revisions.differences)
      tree.issues.push({
        file: nav + row.path,
        rule: 'tree.revision',
        detail: row.problems.join(' · ') + ' · ' + web + row.path,
      });
  for (const issue of tree.issues) add(issue.rule, issue.file, issue.detail);
  const identityViews = parse(readDesign('sitemap.yaml')).identityProvider.views;
  const theme = 'apps/identity/themes/platfolio/login/';
  function challenge(id: string, address: string, view: string) {
    const url = new URL(address, 'http://localhost');
    const step = formContext(
      url.pathname as keyof typeof initialIdentity,
      url.searchParams.get('step') ?? '',
    );
    const template = identityViews[view]?.template;
    // The verify-email template is inherited from the pinned Keycloak parent.
    const file = theme + (template === 'login-verify-email.ftl' ? 'theme.properties' : template);
    const offline = 'design/fixtures/identity/' + step + '.html';
    if (!template || !existsSync(file)) add('issuer.template', file, 'Missing Keycloak template for ' + id);
    if (!existsSync(offline)) add('issuer.fixture', offline, 'Missing offline rendering of ' + template);
    const key = file + '|' + offline;
    if (!pairs.has(key)) {
      const from = collect('', sources),
        to = collect('', sources);
      from.files = [
        ...new Set([
          file,
          theme + 'theme.properties',
          ...files(theme + 'messages'),
          ...files(theme + 'resources'),
          ...['brand', 'palette'].map((name) => shared + 'styles/' + name + '.css'),
        ]),
      ].sort();
      to.files = [offline, 'design/nav/src/server/identity.ts', 'design/fixtures/scenarios/identity.ts'];
      pairs.set(key, { web: file, design: offline, from, to, mode: 'keycloak', screens: [] });
    }
    return pairs.get(key)!;
  }
  const mapped = new Set(Object.values(catalog.pages).flatMap((page) => page.views ?? []));
  const routes = ['index', ...adapters].sort(specificity).map((page) => {
    const file = web + page + '.astro';
    const local = nav + page + '.astro';
    const matching = pair(file, local);
    return { pattern: routePattern(page), file, matching };
  });
  for (const file of inventory) {
    if (!mapped.has(file.slice(web.length)))
      add('route.not-indexed', file, 'Missing design/index.yaml page view');
    if (!routes.some((r) => r.file === file))
      add('route.not-mounted', file, 'Missing design/nav/routes.mjs adapter');
  }
  for (const view of mapped)
    if (!sources.has(web + view)) add('route.stale', web + view, 'Index references missing view');
  const screens = Object.entries(entries).map(([id, s]) => {
    const parent = sessionScreen(id);
    const workflows = order.filter((key) => catalog.workflows[key]!.screens.includes(parent));
    const meta = catalog.pages[s.page];
    const url = s.url ?? '';
    const identity = !!meta?.identity || identityTarget(s);
    const alternate = parent === id && s.scenario && url && !identity ? alternatePage(s) : undefined;
    const host = alternate && applicationHost(s);
    const route = routes.find((r) => r.pattern.test(host ? (s.gateway ?? '') : url.split('?')[0]!));
    if (host) {
      // Audit both graphs. The app host is an independent local document, never
      // the design handler for the signed-in environment or domain page.
      const file = review + host + '.astro';
      if (!sources.has(file)) add('route.missing', file, 'Missing application host for ' + id);
      const document = pair('', file);
      document.mode = 'external';
      document.screens.push(id);
    }
    const target = identity ? challenge(id, url, meta?.identity ?? s.page) : route?.matching;
    if (!target && !identity) add('screen.unmatched', 'design/index.yaml', id + ' · ' + url);
    if (!workflows.length) add('screen.workflow', 'design/index.yaml', id);
    if (!s.scenario || !s.url) add('screen.fixture', 'design/index.yaml', id);
    target?.screens.push(id);
    const anchor = catalog.workflows[workflows[0] ?? '']?.anchor;
    return {
      id,
      probe: parent !== id,
      title: s.title,
      page: s.page,
      layout: meta?.layout,
      scenario: s.scenario,
      url,
      workflows,
      proposed: !!s.proposed || s.state === 'proposed',
      owner: identity ? 'keycloak' : 'web',
      ...(host && { gateway: s.gateway, host: review + host + '.astro' }),
      hash: 'reviewed-workflow/' + anchor + '/' + parent,
      web: target?.web ?? '',
      design: target?.design ?? '',
    };
  });
  for (const { file } of routes)
    if (!screens.some((s) => !s.probe && s.web === file))
      add('route.no-entry', file, 'No direct screen URL in catalog', true);
  // A missing marker can be an intentional exception, e.g. setup without a rail.
  // Record it independently of parity so an omission common to both builds is visible.
  const reviewed = new Set<string>();
  const workspaceIds = new Set(screens.filter((s) => s.layout === 'workspace').map((s) => s.id));
  for (const p of pairs.values())
    if (p.screens.some((id) => workspaceIds.has(id))) {
      for (const [file, graph] of [
        [p.web, p.from],
        [p.design, p.to],
      ] as const)
        if (file && !reviewed.has(file)) {
          reviewed.add(file);
          const missing = ['header', 'scope', 'sidebar', 'context', 'content', 'footer', 'dock'].filter(
            (key) => !graph.regions.includes(key),
          );
          if (missing.length)
            add('region.workspace', file, 'No reachable markers for ' + missing.join(', '), true);
        }
    }
  const auxiliary: string[] = [];
  for (const file of sources.keys())
    if (
      file.startsWith(review) &&
      file.endsWith('.astro') &&
      ![...pairs.values()].some((p) => p.design === file)
    ) {
      if (!handoffs.has(file.slice(review.length)))
        add('route.design-only', file, 'No paired production route or scenario');
      auxiliary.push(file);
    }
  const workflows = Object.fromEntries(order.map((key) => [key, catalog.workflows[key]!.title]));
  const findings = fingerprint(issues).sort(
    (a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule),
  );
  return {
    workflows,
    tree,
    revisions,
    screens,
    findings,
    pairs: [...pairs.values()],
    assets,
    auxiliary,
    files: sources.size,
    pages: inventory.length,
  };
}
export type Audit = ReturnType<typeof audit>;
