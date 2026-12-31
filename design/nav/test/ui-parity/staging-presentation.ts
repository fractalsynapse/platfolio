import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { inspect } from './inspect.ts';
import { quality } from './quality.ts';

// Supplemental evidence only, after both unmodified screenshots and audits.
// Reconstruct the prior credit terminology, links and receipt copy. Restore
// the fixture before any following viewport or interaction can observe it.
export async function stagingPresentation(
  page: Page,
  prefix: string,
  settle: (p: Page) => Promise<void>,
  contributor: boolean,
) {
  async function display(width: number, theme: 'light' | 'dark') {
    await page.setViewportSize({ width, height: 950 });
    await page.emulateMedia({ colorScheme: theme });
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    await settle(page);
  }
  if (contributor) await display(1440, 'light');
  const marker = await page.evaluateHandle(
    ({ contributor }) => {
      const parents: Element[] = [];
      if (contributor) {
        for (let p = document.querySelector('#contributor')?.parentElement; p; p = p.parentElement)
          parents.push(p);
      }
      const original = parents.map((p) => p.scrollTop);
      const reasons = new Set<string>();
      const undo: Array<() => void> = [];
      function replace(n: Node, value: string) {
        const old = n.nodeValue;
        undo.push(() => {
          n.nodeValue = old;
        });
        n.nodeValue = value;
      }
      function omit(el: Element) {
        const placeholder = document.createComment('prior');
        undo.push(() => placeholder.replaceWith(el));
        el.replaceWith(placeholder);
      }
      for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
        const name = a.textContent?.trim();
        if (name === 'Manage priority credits' && a.pathname.endsWith('/development')) {
          omit(a);
          reasons.add('ballot link');
        } else if (name === 'Invoice history' && a.getAttribute('href') === '?invoice=all') {
          omit(a);
          reasons.add('invoice link');
        }
      }
      const heading = document.querySelector('main h1');
      if (heading?.textContent?.trim() === 'Priority credits') {
        const team = heading.nextElementSibling;
        if (team?.localName === 'p') {
          omit(team);
          reasons.add('team description');
        }
        const title = document.title;
        undo.push(() => {
          document.title = title;
        });
        document.title = title.replace('Priority credits', 'Development subscriptions');
      }
      for (const p of document.querySelectorAll('main p')) {
        const text = p.textContent?.trim() ?? '';
        if (text === 'Acquired releases remain available to run and restore after coverage ends.') {
          omit(p);
          reasons.add('coverage receipt');
        } else if (/^Effective [A-Z][a-z]{2} \d+, \d{4} UTC$/.test(text)) {
          const iso = new Date(text.slice(10)).toISOString().slice(0, 10);
          const child = [...p.childNodes].find((n) => n.nodeValue?.includes(' UTC'));
          if (child) replace(child, 'Effective ' + iso + ' UTC');
          reasons.add('quote date');
        }
      }
      for (const menu of document.querySelectorAll(
        '.section-compact summary[aria-label$=": Priority credits"]',
      )) {
        const label = menu.getAttribute('aria-label')!;
        undo.push(() => menu.setAttribute('aria-label', label));
        menu.setAttribute('aria-label', label.replace(/Priority credits$/, 'Development subscriptions'));
        reasons.add('compact selector');
      }
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const n = walker.currentNode;
        if (
          n.nodeValue?.trim() === 'Priority credits' &&
          n.parentElement?.closest('a[href$="/development"],.section-compact summary,main h1')
        ) {
          reasons.add('credit label');
          replace(n, n.nodeValue.replace('Priority credits', 'Development subscriptions'));
        }
      }
      // Reproduce the original single scroll on the initial desktop document.
      // Subsequent viewport changes start at the preceding historical offset.
      if (contributor) {
        reasons.add('contributor scroll');
        document.querySelector('#contributor')!.scrollIntoView({ behavior: 'instant' });
        undo.unshift(() => parents.forEach((p, i) => (p.scrollTop = original[i]!)));
      }
      return {
        reasons: [...reasons].sort(),
        restore: () => undo.reverse().forEach((f) => f()),
      };
    },
    { contributor },
  );
  async function capture() {
    return {
      reasons: await marker.evaluate((m) => m.reasons),
      semantics: createHash('sha256')
        .update(JSON.stringify(await inspect(page, prefix)))
        .digest('hex'),
      pixels: createHash('sha256')
        .update(
          await page.screenshot({ animations: 'disabled', caret: 'hide', fullPage: true, timeout: 10000 }),
        )
        .digest('hex'),
      design: await quality(page),
    };
  }
  try {
    await settle(page);
    if (!contributor) return [await capture()];
    const series = [];
    for (const theme of ['light', 'dark'] as const)
      for (const width of [1440, 768, 360]) {
        await display(width, theme);
        series.push(await capture());
      }
    return series;
  } finally {
    await marker.evaluate((m) => m.restore());
    await marker.dispose();
    await settle(page);
  }
}
