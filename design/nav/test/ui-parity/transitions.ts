import type { Page } from '@playwright/test';
import { catalog, type Screen } from '../../../viewer/catalog/index.ts';
import { compare, inspect } from './inspect.ts';

export type Action = NonNullable<Screen['actions']>[number];
export function destination(action: Action, path: string, heading: string, screens = catalog.screens) {
  if (screens[action.destination]?.url !== path) return 'wrong destination';
  if (action.expectedHeading) return heading === action.expectedHeading ? 'reached' : 'wrong heading';
  return Object.values(screens).filter((s) => s.url === path).length === 1
    ? 'reached'
    : 'ambiguous destination';
}

// Use fresh, isolated clients for each edge. Never follow an expected URL on
// behalf of the control or treat a preview reset as a product transition.
async function follow(page: Page, prefix: string, action: Action) {
  const before = new URL(page.url());
  const name = action.control?.name ?? action.label;
  const roles = action.control
    ? [action.control.role]
    : action.kind === 'submit'
      ? (['button'] as const)
      : (['link', 'button', 'tab', 'menuitem'] as const);
  const candidates = roles.map((role) => page.getByRole(role, { name, exact: true }));
  const control = candidates.reduce((a, b) => a.or(b)).filter({ visible: true });
  const count = await control.count();
  if (count !== 1) {
    // Report alternate accessible labels only to help repair the specification.
    // A link to the expected path never counts as an activation.
    const target = catalog.screens[action.destination]!.url!;
    const candidates = await page.locator('a[href]:visible').evaluateAll(
      (links, { prefix, target }) =>
        links.flatMap((link) => {
          const url = new URL((link as HTMLAnchorElement).href);
          if (url.origin !== location.origin || url.pathname + url.search !== prefix + target) return [];
          return [
            (link.getAttribute('aria-label') || link.textContent || '')
              .trim()
              .replace(/\s+/g, ' ')
              .slice(0, 100),
          ];
        }),
      { prefix, target },
    );
    return { status: count ? 'ambiguous control' : 'missing control', count, candidates };
  }
  if (!(await control.isEnabled())) return { status: 'disabled control' };
  const beforeHeading = await page.locator('main h1, #kc-page-title').first().innerText({ timeout: 3000 });
  const requests: number[] = [];
  page.on('response', (r) => {
    const request = r.request();
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) requests.push(r.status());
  });
  await control.click({ timeout: 3000 });
  await page.waitForLoadState('load', { timeout: 5000 });
  await page
    .locator('astro-island[client="load"][ssr]')
    .first()
    .waitFor({ state: 'detached', timeout: 5000 });
  const after = new URL(page.url());
  if (after.origin !== before.origin || !after.pathname.startsWith(prefix + '/'))
    return { status: 'left session' };
  const path = after.pathname.slice(prefix.length) + after.search;
  if (requests.some((n) => n >= 400) || (await page.locator('[data-preview-error]').count()))
    return { status: 'error destination', requests };
  const h = page.locator('main h1, #kc-page-title').first();
  if (!(await h.isVisible())) return { status: 'missing destination heading' };
  const heading = (await h.innerText()).trim();
  if (before.href === after.href && beforeHeading?.trim() === heading) return { status: 'no proven change' };
  return { status: destination(action, path, heading), path: after.pathname.slice(prefix.length), requests };
}

export async function transition(web: Page, nav: Page, prefix: string, action: Action) {
  const [left, right] = await Promise.all([follow(web, '', action), follow(nav, prefix, action)]);
  const reached = left.status === 'reached' && right.status === 'reached';
  if (reached)
    await Promise.all(
      [web, nav].map(async (page) => {
        await page.mouse.move(0, 0);
        await page.evaluate(async () => {
          document.body.getBoundingClientRect();
          await document.fonts.ready;
        });
      }),
    );
  const differences = reached
    ? compare(...(await Promise.all([inspect(web, ''), inspect(nav, prefix)]))).length
    : null;
  return { web: left, design: right, differences, passed: reached && differences === 0 };
}
