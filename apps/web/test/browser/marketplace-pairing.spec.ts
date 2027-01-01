import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test as baseTest } from '@playwright/test';
import { browserViews } from '../browser-views.ts';

const pairingId = 'p'.repeat(43);
const reviewDigest = 'sha256:' + 'a'.repeat(64);
const sessionKey = '1'.repeat(43);
const cwd = fileURLToPath(new URL('../../../../', import.meta.url));
const team = { id: 'pairing-team', slug: 'fractalsynapse', displayName: 'Fractal Synapse', role: 'owner',
  profile: { displayName: 'Fractal Synapse', handle: 'fractalsynapse', public: false } };
const pairPath = '/dashboard/teams/' + team.slug + '/marketplace-pairings/' + pairingId;
const base = '/api/v2';
const endpoint = '/teams/' + team.id + '/marketplace-pairings';
const ownerSetup = '/dashboard/setup';
const platform = { id: 'platform-fixture', title: 'Fixture platform', summary: 'A platform for checking catalog navigation.',
  kind: 'hosted_application', status: 'published', publisher: { displayName: 'Fixture publisher' } };
const release = { id: 'release-fixture', listingId: platform.id, version: '1.0.0', status: 'published',
  pin: { digest: reviewDigest } };

async function availablePorts() {
  const listeners = [createServer(), createServer()] as const;
  try {
    await Promise.all(listeners.map(listener => {
      listener.listen(0, '127.0.0.1');
      return once(listener, 'listening');
    }));
    const hub = listeners[0].address();
    const spoke = listeners[1].address();
    assertAddress(hub);
    assertAddress(spoke);
    return [hub.port, spoke.port] as const;
  } finally {
    await Promise.all(listeners.map(listener => new Promise<void>(resolve => listener.close(() => resolve()))));
  }
}

type Pairing = { hub: string; spoke: string; reset(): void };

async function pairingFixture(use: (pairing: Pairing) => Promise<void>) {
  const [hubPort, spokePort] = await availablePorts();
  const cache = await mkdtemp(join(tmpdir(), 'platfolio-pairing-browser-'));
  const site = (port: number) => 'http://127.0.0.1:' + port;
  const hub = site(hubPort);
  const spoke = site(spokePort);
  let requested = false;
  let approved = false;
  const issuer = 'https://identity.fixture.test/realms/platfolio';
  const gateway = createServer(async (req, res) => {
    const pathname = new URL(req.url ?? '/', hub).pathname;
    const reply = (value: object, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    if (pathname === '/internal/web-session') return reply({ access: sessionKey });
    const path = pathname.slice(base.length);
    if (path === '/account/session') return reply({ issuer, installationId: 'local-pairing', subjectId: 'owner' });
    if (path === '/account/profile') return reply({ displayName: 'Workspace owner', handle: 'owner', public: false });
    if (path === '/teams') return reply({ items: [team] });
    if (path === '/team-addresses/' + team.slug) return reply(team);
    if (path === '/platforms') return reply({ items: [platform] });
    if (path === '/platforms/' + platform.id) return reply(platform);
    if (path === '/platforms/' + platform.id + '/releases') return reply({ items: [release] });
    if (path === '/platforms/' + platform.id + '/releases/' + release.id) return reply(release);
    if (path === '/setup') return reply({ currentStep: approved ? 'ready' : 'connect_services', required: false,
      marketplace: approved ? 'connected' : requested ? 'connecting' : 'unconnected', mail: 'ready', vault: 'ready', registry: 'ready',
      next: { rel: 'marketplace-connection', href: spoke + base + '/teams/' + team.id + '/marketplace-connection' } });
    if (path.endsWith('/marketplace-connection')) return reply(approved ? { state: 'connected', hubTeamId: team.id,
      evidence: { reference: team.displayName, source: 'worker', freshness: 'current', result: 'verified' } } :
      { state: requested ? 'connecting' : 'unconnected', evidence: { reference: 'marketplace-pairing', source: 'worker', freshness: 'current', result: 'pending' } });
    if (path.endsWith('/registry')) return reply({ mode: 'included', state: 'ready' });
    if (path === endpoint && req.method === 'POST') {
      requested = true;
      return reply({ id: pairingId, href: hub + '/dashboard?marketplacePairing=' + pairingId,
        expiresAt: new Date(Date.now() + 600_000).toISOString() }, 201);
    }
    if (path === endpoint + '/' + pairingId) {
      if (req.method === 'POST') {
        const parts: Buffer[] = [];
        for await (const part of req) parts.push(Buffer.from(part));
        if (JSON.parse(Buffer.concat(parts).toString()).reviewDigest !== reviewDigest) return reply({}, 409);
        approved = true;
      }
      return reply({ id: pairingId, workspaceName: 'Fractal Synapse private', spokeId: 'private-id', hubTeamId: team.id,
        state: approved ? 'approved' : 'pending', keyFingerprint: 'sha256:' + 'b'.repeat(64), reviewDigest,
        expiresAt: new Date(Date.now() + 600_000).toISOString() });
    }
    if (path === '/account/notifications') return reply({ items: [], totalUnread: 0 });
    return reply({ items: [] });
  });
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const address = gateway.address();
  assertAddress(address);
  const processes = (['hub', 'spoke'] as const).map((role, index) => {
    const port = index ? spokePort : hubPort;
    const child = spawn('pnpm', ['--filter', '@platfolio/web', 'exec', 'astro', 'dev', '--host', '127.0.0.1', '--port', String(port)], {
      cwd, detached: true, stdio: 'ignore',
      env: { ...process.env, PLATFOLIO_DEPLOY_PROFILE: role, PLATFOLIO_SITE_ORIGIN: site(port),
        PLATFOLIO_INTEGRATION_MARKETPLACE: 'on',
        PLATFOLIO_INTERNAL_API_ORIGIN: site(address.port), PLATFOLIO_WEB_SESSION_KEY: 'c'.repeat(64),
        PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_WEB_CACHE_DIR: join(cache, role) },
    });
    return { child, origin: site(port), role };
  });
  try {
    for (const { child, origin, role } of processes) {
      await expect.poll(async () => {
        if (child.exitCode !== null || child.signalCode !== null) {
          throw new Error(`The ${role} browser fixture exited before it became ready.`);
        }
        const response = await fetch(origin + '/status', { signal: AbortSignal.timeout(2000) }).catch(() => undefined);
        await response?.body?.cancel();
        return response?.status;
      }, { message: `The ${role} browser fixture should report ready.`, timeout: 35_000 }).toBe(200);
    }
    await use({ hub, spoke, reset() { requested = false; approved = false; } });
  } finally {
    await Promise.all(processes.map(async ({ child }) => {
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, 'exit');
      process.kill(-child.pid, 'SIGTERM');
      await exited;
    }));
    gateway.closeAllConnections();
    gateway.close();
    await rm(cache, { force: true, recursive: true });
  }
}

// All four views use the same hub and spoke. Each test starts with fresh pairing state and browser storage.
const test = baseTest.extend<object, { pairing: Pairing }>({
  pairing: [async ({}, use) => pairingFixture(use), { scope: 'worker', timeout: 80_000 }],
});

for (const view of browserViews) test.describe(view.name, () => {
  test.use(view.use);
  test('independent marketplace pairing starts from setup and resumes after hub approval', async ({ page, context, pairing }, info) => {
    test.setTimeout(100_000);
    const { hub, spoke } = pairing;
    pairing.reset();
    await context.addCookies([{ name: 'platfolio-session', value: sessionKey, domain: '127.0.0.1', path: '/' }]);
    for (const path of [hub + ownerSetup, spoke + '/marketplace', spoke + pairPath]) {
      expect((await context.request.get(path, { maxRedirects: 0 })).status()).toBe(404);
    }
    await page.goto(spoke + ownerSetup);
    await expect(page.getByRole('heading', { name: 'Connect to the Platfolio marketplace' })).toBeVisible();
    const [hubPage] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: 'Continue to the hub' }).click()]);
    await hubPage.locator('a[href="' + pairPath + '"]').click();
    await expect(hubPage).toHaveURL(hub + pairPath);
    await expect(hubPage.getByText('Marketplace only', { exact: true })).toBeVisible();
    await expect(hubPage.getByText('Repository CI', { exact: true })).toBeVisible();
    await hubPage.screenshot({ path: info.outputPath('marketplace-pairing-review.png'), fullPage: true });
    expect(await hubPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await hubPage.getByRole('button', { name: 'Approve marketplace access' }).click();
    await expect(hubPage.getByRole('status').filter({ hasText: 'Marketplace access approved' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open private workspace' })).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(spoke + ownerSetup);

    const catalog = hub + '/dashboard/teams/' + team.slug + '/marketplace';
    await hubPage.goto(catalog);
    const sections = hubPage.getByRole('navigation', { name: 'Marketplace sections' });
    await expect(sections.getByRole('link', { name: 'Integrations' })).toHaveAttribute('aria-current', 'page');
    await sections.getByRole('link', { name: 'Platforms' }).click();
    await hubPage.getByRole('link', { name: platform.title }).click();
    await expect(hubPage.getByRole('heading', { name: platform.title })).toBeVisible();
    await hubPage.getByRole('link', { name: release.version, exact: true }).click();
    await expect(hubPage.getByRole('region', { name: 'Selected release' })).toBeVisible();
    await hubPage.getByRole('link', { name: 'All releases' }).click();
    await hubPage.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Marketplace' }).click();
    await expect(sections.getByRole('link', { name: 'Platforms' })).toHaveAttribute('aria-current', 'page');
    await hubPage.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(sections.getByRole('link', { name: 'Platforms' })).toHaveAttribute('aria-current', 'page');
    await hubPage.goto(catalog + '?listing=' + platform.id + '&release=' + release.id);
    await expect(hubPage.getByRole('region', { name: 'Selected release' })).toBeVisible();
  });
});

function assertAddress(address: ReturnType<ReturnType<typeof createServer>['address']>): asserts address is { port: number; address: string; family: string } {
  if (!address || typeof address === 'string') throw new Error('Browser gateway could not listen on loopback');
}
