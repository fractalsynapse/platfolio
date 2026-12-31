import type { Page } from '@playwright/test';
import { catalog } from '../../../viewer/catalog/index.ts';

const targets = new Map<string, string[]>();
for (const [id, screen] of Object.entries(catalog.screens)) {
  if (!screen.url) continue;
  targets.set(screen.url, [...(targets.get(screen.url) ?? []), id]);
}

// Chromium's computed name includes visually hidden text and aria-labelledby.
// Retain only links to catalog addresses and the names of actual controls.
// This is discovery data. A suggestion must still pass the paired click test.
export async function inventory(page: Page, prefix: string) {
  const session = await page.context().newCDPSession(page);
  try {
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    const { root } = await session.send('DOM.getDocument', { depth: -1 });
    const regions = new Map<number, string>();
    function walk(node: typeof root, region: string) {
      const attrs = node.attributes ?? [];
      for (let i = 0; i < attrs.length; i += 2) if (attrs[i] === 'data-region') region = attrs[i + 1]!;
      regions.set(node.backendNodeId, region);
      for (const child of node.children ?? []) walk(child, region);
    }
    walk(root, '');
    const origin = new URL(page.url()).origin;
    const headings: string[] = [];
    const controls: {
      menu?: string;
      href?: string;
      region: string;
      role: string;
      name: string;
      targets: string[];
      disabled: boolean;
    }[] = [];
    for (const node of nodes) {
      const role = node.role?.value,
        name = node.name?.value;
      if (node.ignored || !name || typeof name !== 'string') continue;
      if (role === 'heading') headings.push(name);
      if (!['link', 'button', 'menuitem', 'tab'].includes(role)) continue;
      let ids: string[] = [];
      let href: string | undefined;
      const url = node.properties?.find((p) => p.name === 'url')?.value.value;
      if (typeof url === 'string') {
        const destination = URL.parse(url);
        if (destination?.origin === origin && !destination.hash) {
          // The viewer adds the session prefix on click. Most anchors
          // therefore have application-relative URLs until activation.
          const path = destination.pathname;
          const raw = path.startsWith(prefix + '/') ? path.slice(prefix.length) : path;
          href = raw + destination.search;
          ids = targets.get(raw + destination.search) ?? [];
        }
      }
      controls.push({
        region: regions.get(node.backendDOMNodeId ?? -1) ?? '',
        role,
        name,
        targets: ids,
        ...(href ? {href} : {}),
        disabled: node.properties?.some((p) => p.name === 'disabled' && p.value.value === true) ?? false,
      });
    }
    // Closed disclosures aren't in the accessibility tree. These labels
    // are proposals only. Replay must open the summary and resolve by role.
    const menus = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLAnchorElement>('details:not([open]) a[href]')).flatMap((a) => {
        const menu = a.closest('details')?.querySelector(':scope > summary')?.getAttribute('aria-label');
        const name = (a.getAttribute('aria-label') || a.textContent || '').trim().replace(/\s+/g, ' ');
        if (!name || !menu || !/^(?:Switch team, current team )?[a-zA-Z0-9 -]+$/.test(menu) || a.origin !== location.origin || a.hash)
          return [];
        return [
          {
            menu,
            name,
            region: a.closest('[data-region]')?.getAttribute('data-region') ?? '',
            path: a.pathname + a.search,
          },
        ];
      }),
    );
    for (const { path, ...control } of menus) {
      const raw = path.startsWith(prefix + '/') ? path.slice(prefix.length) : path;
      const ids = targets.get(raw);
      if (ids) controls.push({ ...control, href:raw, role: 'link', targets: ids, disabled: false });
    }
    return { headings, controls };
  } finally {
    await session.detach();
  }
}
export type Inventory = Awaited<ReturnType<typeof inventory>>;
