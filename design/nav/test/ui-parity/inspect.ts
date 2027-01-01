import { islandScopes } from './island-scope.ts';
import type { Frame, Page } from '@playwright/test';

let scopeTable: ReturnType<typeof islandScopes> | undefined;

// Capture semantic and visual information separately. Never collect submitted values,
// hidden inputs, script bodies, session keys, generated classes or Astro's serialized props.
export async function inspect(page: Page | Frame, prefix: string) {
  // ThemeControl enables its choices in a React effect, after Astro removes
  // the SSR marker. Wait for every instance, including the closed header menu.
  // A permanently disabled choice must fail even when both apps are stuck.
  await page.locator('details.theme-control button:disabled').first()
    .waitFor({state:'detached',timeout:5000});
  const regions = await page.evaluate(
    async ({ prefix, scopes }) => {
      const normalize = (value: string) =>
        (document.body.classList.contains('platfolio-auth') ? value
          .replace(/(\btab_id=)[\w-]+/g,'$1fixture')
          .replace(/\/resources\/[^/]+\/login\/platfolio\//g,'/identity-assets/') : value)
          .replaceAll(encodeURIComponent(location.origin), '')
          .replaceAll(location.origin, '')
          .replaceAll(prefix || '\u0000', '')
          .replace(/\s+/g, ' ')
          .trim();
      // Compare the shape delivered to hydrated components. Discard payload
      // values and even property names before evidence leaves the browser.
      function shape(input: unknown): string {
        if (input === null) return 'null';
        if (Array.isArray(input)) return '[' + [...new Set(input.map(shape))].sort().join(',') + ']';
        if (typeof input !== 'object') return typeof input;
        return (
          '{' +
          Object.entries(input)
            .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
            .map(([key, value]) => JSON.stringify(key) + ':' + shape(value))
            .join(',') +
          '}'
        );
      }
      const schema = new Map<Element, string>();
      await Promise.all(
        [...document.querySelectorAll('astro-island[props]')].map(async (island) => {
          const props = JSON.parse(island.getAttribute('props')!);
          const keys = Object.keys(props).filter(key => key.startsWith('data-astro-cid-'));
          if (keys.length > 1) throw Error('Ambiguous Astro scope on island');
          for (const key of keys) {
            const stable = scopes[key];
            if (!stable) throw Error('Unregistered Astro island scope ' + key);
            if (stable !== key) {
              props[stable] = props[key];
              delete props[key];
            }
          }
          const bytes = new TextEncoder().encode(shape(props));
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
          schema.set(island, Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join(''));
        }),
      );
      const nodes: Record<
        string,
        { structure: string; text: string; controls: string; style: string; box: string; assets: string }
      > = {};
      const structural = [
        'role',
        'slot',
        'type',
        'name',
        'disabled',
        'readonly',
        'required',
        'open',
        'hidden',
        'tabindex',
        'client',
        'aria-hidden',
        'aria-pressed',
        'aria-expanded',
        'aria-current',
        'aria-selected',
        'aria-disabled',
        'aria-checked',
        'aria-label',
        'placeholder',
        'title',
        'alt',
        'action',
        'method',
        'href',
      ];
      const css = [
        'display',
        'visibility',
        'position',
        'overflow',
        'flex-direction',
        'align-items',
        'justify-content',
        'grid-template-columns',
        'font-family',
        'font-size',
        'font-weight',
        'line-height',
        'letter-spacing',
        'text-align',
        'color',
        'background-color',
        'gap',
        'margin',
        'padding',
        'border',
        'border-radius',
        'box-shadow',
        'opacity',
        'transform',
        'outline',
      ];
      function visit(node: Element, parent: string, level: number) {
        const tag = node.localName;
        if (
          ['script', 'style', 'link', 'meta', 'template', 'noscript'].includes(tag) ||
          node.matches('input[type=hidden]')
        )
          return;
        const region = node.getAttribute('data-region');
        const key = region ? '@' + region : parent + '/' + tag + ':' + level;
        let path = key;
        for (let i = 2; Object.hasOwn(nodes, path); i++) path = key + '#' + i;
        if (
          !node.closest('[data-feedback-dock]:not([hidden])') &&
          region === null &&
          parent === '@dock' &&
          node.matches('nav[aria-label="Dock applications"]') &&
          node.children.length === 2 &&
          node.querySelector('[data-dock-tab="chat"]') &&
          node.querySelector('[data-dock-tab="feedback"]')
        )
          return;
        if (
          node.matches('[data-dock-tab="chat"],[data-dock-app="chat"]') &&
          !node.closest('[data-feedback-dock]:not([hidden])')
        )
          return; // Registered only in the fixture dock.
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        const visible = !!node.getClientRects().length && style.visibility !== 'hidden';
        const attrs = structural
          .filter((k) => node.hasAttribute(k))
          .map((k) => k + '=' + normalize(node.getAttribute(k)!));
        if (schema.has(node)) attrs.push('input-schema=' + schema.get(node));
        if (node instanceof HTMLSelectElement) attrs.push('selected=' + node.selectedIndex);
        if (node instanceof HTMLInputElement && ['radio', 'checkbox'].includes(node.type))
          attrs.push('checked=' + node.checked);
        const text = [...node.childNodes]
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.textContent)
          .join(' ');
        const assets = [
          node instanceof HTMLImageElement ? node.currentSrc : node.getAttribute('src'),
          node.getAttribute('poster'),
          style.backgroundImage,
          node.getAttribute('component-export'),
        ]
          .filter(Boolean)
          .map((s) => normalize(s!).replace(/data:[^\s"]{150,}/g, '[inline asset]'));
        nodes[path] = {
          structure: tag + (region ? ' in ' + parent : '') + (visible ? ' visible' : ' hidden'),
          text: normalize(text),
          controls: attrs.join(' '),
          style: visible ? css.map((k) => style.getPropertyValue(k)).join('|') : '',
          box: visible
            ? [rect.x, rect.y, rect.width, rect.height].map((n) => Math.round(n * 64) / 64).join(',')
            : '',
          assets: assets.join(' '),
        };
        const counts: Record<string, number> = {};
        for (const child of node.children) {
          if (child.matches('input[type=hidden], script, style, link, meta, template, noscript')) continue;
          visit(child, path, (counts[child.localName] = (counts[child.localName] ?? 0) + 1));
        }
      }
      visit(document.body, '', 1);
      return {
        nodes,
        css,
        theme:
          document.documentElement.dataset.theme || getComputedStyle(document.documentElement).colorScheme,
        width: innerWidth,
        title: normalize(document.title),
      };
    },
    { prefix, scopes: await (scopeTable ??= islandScopes()) },
  );
  const aria = (await page.locator('body').ariaSnapshot())
    .replaceAll(page.url().split('/').slice(0, 3).join('/'), '')
    .replaceAll(prefix || '\u0000', '');
  return { ...regions, aria: await page.locator('body.platfolio-auth').count()
    ? aria.replace(/(\btab_id=)[\w-]+/g,'$1fixture') : aria };
}

export interface Difference {
  path: string;
  field: string;
  web: string;
  design: string;
}
type Sample = Awaited<ReturnType<typeof inspect>>;
export function compare(web: Sample, design: Sample) {
  const differences: Difference[] = [];
  function record(path: string, field: string, a: string, b: string) {
    if (a === b) return;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    const clip = (s: string) => s.slice(Math.max(i - 48, 0), i + 120);
    differences.push({ path, field, web: clip(a), design: clip(b) });
  }
  for (const field of ['aria', 'theme', 'width', 'title'] as const)
    record('document', field, String(web[field]), String(design[field]));
  for (const path of new Set([...Object.keys(web.nodes), ...Object.keys(design.nodes)])) {
    const a = web.nodes[path],
      b = design.nodes[path];
    if (!a || !b) {
      record(path, 'structure', a?.structure ?? 'absent', b?.structure ?? 'absent');
      continue;
    }
    for (const field of ['structure', 'controls', 'text', 'assets', 'box'] as const)
      record(path, field, a[field], b[field]);
    if (a.style && b.style && a.style !== b.style) {
      const x = a.style.split('|'),
        y = b.style.split('|');
      web.css.forEach((key, i) => record(path, 'css.' + key, x[i]!, y[i]!));
    }
  }
  return differences;
}
