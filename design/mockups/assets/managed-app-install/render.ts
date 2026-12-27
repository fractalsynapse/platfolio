import { ok } from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { readRecipes, recipeText } from '../mockup-viewer/region-sources.mjs';
import { startReviewServer } from './preview-server.ts';
import { id, platforms, screens as allScreens, workflow } from './states.ts';

const requested = new Set(process.argv.slice(2));
const screens = requested.size ? allScreens.filter(screen => requested.has(screen.id)) : allScreens;
ok(!requested.size || screens.length === requested.size, 'Unknown requested mockup state');

type Box = [number, number, number, number];
type Region = [...Box, string];
type Hotspot = { label: string; target: string; rect: Box; validate?: 'draft' | 'section' };
const variants = ['desktop-light', 'desktop-dark', 'compact-light', 'compact-dark'] as const;
const root = fileURLToPath(new URL('../..', import.meta.url));
const gallery = await readRecipes(root);
const manifestPath = resolve(root, 'regions/states.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const retired = new Set(screens.flatMap(screen => screen.aliases ?? []));
const routes = new Map(screens.map(screen => [screen.id, screen.route]));
for (const state of [...routes.keys(), ...retired]) delete manifest[state];
const assets = new Map<string, Buffer>();
const modified = new Set<string>();
for (const [key, recipe] of gallery) {
  const route = key.slice(key.indexOf('/') + 1);
  for (const state of Object.keys(recipe)) {
    if (retired.has(state) || (routes.has(state) && routes.get(state) !== route)) {
      delete recipe[state];
      modified.add(key);
    }
  }
}
const server = await startReviewServer();
const browser = await chromium.launch().catch(async error => {
  await server.stop();
  throw error;
});

function place(route: string, kind: string, state: string, variant: string, region: Region) {
  const key = kind + '/' + route;
  const recipe = gallery.get(key) ?? {};
  (recipe[state] ??= {})[variant] = [region];
  gallery.set(key, recipe);
  modified.add(key);
}

try {
  for (const variant of variants) {
    const compact = variant.startsWith('compact');
    const width = compact ? 360 : 1440;
    const page = await browser.newPage({ viewport: { width, height: compact ? 850 : 900 }, deviceScaleFactor: 1 });
    await page.addInitScript(theme => { localStorage.setItem('platfolio.theme', theme); }, variant.endsWith('dark') ? 'dark' : 'light');
    const errors: string[] = [];
    page.on('pageerror', error => { errors.push(error.message); });
    for (const screen of screens) {
      const { id: state, route, title, subject } = screen;
      const product = screen.productPage;
      const response = await page.goto(server.path(state), { waitUntil: 'load' });
      ok(response?.ok(), state + ' returned HTTP ' + response?.status() + ' ' + (await page.title()) + '\n' + server.diagnostics());
      await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor();
      await page.locator('img').evaluateAll(async images => {
        for (const image of images) if (image instanceof HTMLImageElement) image.loading = 'eager';
        await Promise.all(images.map(image => image instanceof HTMLImageElement ? image.decode().catch(() => undefined) : undefined));
      });
      await page.evaluate(() => document.fonts.ready.then(() => true));
      if (state === id('catalog')) {
        for (const label of ['Platforms', 'Integrations', 'Installed']) {
          await page.getByRole('navigation', { name: 'Marketplace sections' }).getByRole('link', { name: label, exact: true }).waitFor();
        }
        await page.getByRole('searchbox', { name: 'Search platforms' }).waitFor();
        await page.getByRole('combobox', { name: 'Topic' }).waitFor();
        ok(await page.locator('.catalog-card').count() === 2, 'Expected both published platform fixtures');
        ok(await page.locator('.catalog-cover img').evaluateAll(elements => elements.every(image => image instanceof HTMLImageElement && image.naturalWidth > 0)),
          'The actual CatalogCover artwork did not render.');
      }
      if (screen.configureTab || state === id('review')) {
        const copy = await page.locator('.workspace-page').innerText();
        ok(!/PGHOST|PGPASSWORD|TREESEED_ISSUER|connection inputs|HTTP readiness path/i.test(copy),
          'Release-managed settings leaked into ' + state);
      }
      const snapshot = await page.evaluate(({ compact, product, versions, state }) => {
        const header = document.querySelector('.site-header')?.getBoundingClientRect();
        const footer = document.querySelector('.site-footer')?.getBoundingClientRect();
        if (!header || !footer) throw new Error('Missing production header or footer');
        const w = innerWidth;
        const total = document.documentElement.scrollHeight;
        const headerBottom = Math.round(header.bottom);
        const footerTop = Math.floor(footer.top);
        const boxes: Record<string, number[]> = {
          header: [0, 0, w, headerBottom],
          page: [0, headerBottom, w, footerTop - headerBottom],
          footer: [0, footerTop, w, total - footerTop],
        };
        if (!product) {
          const scope = document.querySelector('.scope-band')?.getBoundingClientRect();
          const work = document.querySelector('.workspace-page')?.getBoundingClientRect();
          if (!scope || !work) throw new Error('Missing workspace layout');
          const scopeBottom = Math.round(scope.bottom);
          const rail = compact ? Math.floor(work.top) : Math.floor(work.left);
          boxes.scope = [0, headerBottom, w, scopeBottom - headerBottom];
          boxes.sidebar = compact ? [0, scopeBottom, w, rail - scopeBottom] : [0, scopeBottom, rail, footerTop - scopeBottom];
          boxes.page = compact ? [0, rail, w, footerTop - rail] : [rail, scopeBottom, w - rail, footerTop - scopeBottom];
        }
        const visit = new Map<Element, string>();
        for (const link of document.querySelectorAll<HTMLAnchorElement>('main a[href*="/mockup-managed-app/"]')) {
          const target = link.pathname.split('/').at(-1);
          if (target && target !== state) visit.set(link,target);
        }
        const resizeButton = state === 'managed-app-resize-service' && document.querySelector('button[value="review-memory"]');
        if (resizeButton) visit.set(resizeButton, 'managed-app-resize-review');
        for (const node of Array.from(document.querySelectorAll('[data-deployment-target]'))) {
          visit.set(node, node.getAttribute('data-deployment-target')!);
        }
        for (const node of Array.from(document.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Deployment configuration"] a:not([aria-current])'))) {
          const target = node.pathname.split('/').at(-1);
          if (target) visit.set(node, target);
        }
        const labels = new Map<Element, string>();
        for (const slug of ['treeseed', 'treedx']) {
          const link = document.querySelector('.catalog-card a[href="/marketplace/' + slug + '"]');
          if (link) visit.set(link, 'managed-app-' + slug + '-listing');
        }
        if (product && versions) {
          const base = '/marketplace/' + product.platform;
          const releases = base + '/releases';
          const latest = releases + '/' + versions.version;
          const earlier = releases + '/' + versions.previous;
          const localTargets = new Map([
            ['/marketplace', 'managed-app-catalog'],
            [base, 'managed-app-' + product.platform + '-listing'],
            [releases, 'managed-app-' + product.platform + '-releases'],
            [latest, 'managed-app-' + product.platform + '-release'],
            [earlier, 'managed-app-' + product.platform + '-previous-release'],
            [latest + '/deploy', product.platform === 'treeseed' ? 'managed-app-install' : 'managed-app-provider-configure'],
          ]);
          for (const link of Array.from(document.querySelectorAll<HTMLAnchorElement>('.public-content a'))) {
            const target = localTargets.get(link.pathname);
            if (!target || state === target) continue;
            visit.set(link, target);
            if (link.matches('.breadcrumbs a')) {
              labels.set(link, link.pathname === releases ? 'Back to releases' :
                link.pathname === '/marketplace' ? 'Marketplace' : 'Back to ' + link.textContent!.trim());
            }
          }
        }
        const integrationLink = document.querySelector('.marketplace-tabs a[href$="view=integrations"]');
        if (integrationLink) visit.set(integrationLink, 'dashboard-teams-workspace-marketplace-integrations-storefront-spoke-2c5b0e5e');
        const installedLink = document.querySelector('.marketplace-tabs a[href$="view=installed"]');
        if (installedLink) visit.set(installedLink, 'dashboard-teams-workspace-marketplace-integrations-storefront-installed-spoke-b9596394');
        const hotspots = Array.from(visit, ([node, target]) => {
          const rect = node.getBoundingClientRect();
          const text = node.cloneNode(true) as Element;
          text.querySelectorAll('[aria-hidden="true"]').forEach(hidden => hidden.remove());
          const x = Math.floor(rect.left);
          const y = Math.floor(rect.top);
          return { label: labels.get(node) ?? node.getAttribute('aria-label') ?? text.textContent!.trim(), target, rect: [x, y, Math.ceil(rect.right) - x, Math.ceil(rect.bottom) - y],
            ...(node.hasAttribute('data-deployment-validate') ? { validate: node.getAttribute('data-deployment-validate') } : {}) };
        });
        const nodes = Array.from(document.querySelectorAll<HTMLElement>(
          '[data-deployment-field], [data-deployment-value]'));
        const items = nodes.map(node => {
          const readback = node.dataset.deploymentValue;
          const style = getComputedStyle(node);
          const rect = node.getBoundingClientRect();
          const x = Math.floor(rect.left);
          const y = Math.floor(rect.top);
          const background = style.backgroundColor !== 'rgba(0, 0, 0, 0)' ? style.backgroundColor
            : getComputedStyle(document.body).backgroundColor;
          const input = node instanceof HTMLInputElement;
          const select = node instanceof HTMLSelectElement;
          const key = readback ?? node.dataset.deploymentField!;
          return {
            readback: Boolean(readback), key, rect: [x, y, Math.ceil(rect.right) - x, Math.ceil(rect.bottom) - y],
            label: node.dataset.deploymentLabel ?? ({ 'app-name': 'App name', environment: 'Deploy to', 'github-repository': 'GitHub repository',
              hosting: 'Hosting connection', identity: 'Identity service', storage: 'TreeDX service',
              administrator: 'First administrator' }[key]),
            style: { backgroundColor: background, color: style.color, fontFamily: style.fontFamily, fontSize: style.fontSize,
              fontWeight: style.fontWeight, lineHeight: style.lineHeight, border: style.border, borderRadius: style.borderRadius,
              padding: style.padding, colorScheme: style.colorScheme, appearance: style.appearance },
            ...(input ? { type: node.type, maxLength: node.maxLength, required: node.required,
              pattern: node.pattern, value: node.value, placeholder: node.placeholder } : {}),
            ...(select ? { required: node.required, value: node.value,
              options: Array.from(node.options, option => ({ value: option.value, label: option.text, disabled: option.disabled })) } : {})
          };
        });
        return { w, total, overflow: document.documentElement.scrollWidth > w, hotspots, items, boxes };
      }, { compact, product, state, versions: product ? platforms[product.platform] : undefined });
      ok(!snapshot.overflow, state + ' overflowed in ' + variant);
      const capture = await page.screenshot({ fullPage: true, animations: 'disabled', scale: 'css' });
      const size = await sharp(capture).metadata();
      ok(size.width === snapshot.w && size.height === snapshot.total, 'Rendered DOM and actual screenshot differ for ' + state);
      for (const [kind, rect] of Object.entries(snapshot.boxes)) {
        const [x, y, w, h] = rect as Box;
        const bytes = await sharp(capture).extract({ left: x, top: y, width: w, height: h }).webp({ lossless: true }).toBuffer();
        const asset = kind === 'page' ? `regions/page/${route}/${state}/${variant}.webp`
          : `regions/${kind}/all/managed-app-rendered/${variant}-${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.webp`;
        assets.set(asset, bytes);
        place(route, kind, state, variant, [x, y, w, h, asset]);
      }
      const record = manifest[state] ??= { route, title: subject + ' · ' + (screen.label ?? title),
        status: 'Draft', variants, workflows: [workflow], actions: {}, ...(screen.aliases ? { aliases: screen.aliases } : {}) };
      record.actions[variant] = snapshot.hotspots as Hotspot[];
      if (snapshot.items.length > 0) {
        ok(snapshot.items.every(item => item.label), 'Every editable field needs an accessible label: ' + state);
        (record.editors ??= {})[variant] = { draft: state.startsWith(id('provider-')) ? 'treedx-deployment'
          : state.startsWith(id('starter-')) ? 'starter-deployment' : 'treeseed-deployment',
          fields: snapshot.items.filter(item => !item.readback), values: snapshot.items.filter(item => item.readback) };
      }
    }
    ok(errors.length === 0, errors.join('\n'));
    await page.close();
    console.log(variant + ': rendered ' + screens.length + ' states through the Platfolio Astro layouts.');
  }
} finally {
  await Promise.all([browser.close(), server.stop()]);
}

for (const [asset, bytes] of assets) {
  const file = resolve(root, asset);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, bytes);
}
for (const key of modified) {
  const path = resolve(root, 'regions', key, 'reviewed.js');
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, recipeText(key, gallery.get(key)));
}
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

for (const kind of requested.size ? [] : ['header', 'scope', 'sidebar', 'footer']) {
  const directory = `regions/${kind}/all/managed-app-rendered/`;
  for (const file of await readdir(resolve(root, directory))) {
    if (!assets.has(directory + file) && /^[a-z-]+-[a-f0-9]{16}\.webp$/.test(file)) {
      await rm(resolve(root, directory, file));
    }
  }
}
for (const part of ['apps', 'connection', 'marketplace']) {
  const directory = resolve(root, 'regions/sidebar/all/managed-app-' + part);
  for (const file of await readdir(directory).catch(() => [])) {
    if (/^(?:compact|desktop)-(?:light|dark)\.webp$/.test(file)) await rm(resolve(directory, file));
  }
}

for (const screen of screens.filter(screen => screen.productPage && ['overview', 'release'].includes(screen.productPage.page))) {
  await rm(resolve(root, 'regions/page/team-marketplace', screen.id), { recursive: true, force: true });
}

for (const state of retired) {
  await rm(resolve(root, 'regions/page/app-new', state), { recursive: true, force: true });
}
