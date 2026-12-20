import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test('fleet owners download one stable filename and replace enrollment from Fleet access', async ({ page, context }) => {
  test.setTimeout(70_000);
  const cwd = fileURLToPath(new URL('../../../../', import.meta.url));
  const cache = await mkdtemp(join(tmpdir(), 'platfolio-fleet-installer-browser-'));
  const issuer = 'https://identity.fixture.test/realms/platfolio';
  const session = '1'.repeat(43);
  const team = { id: 'fleet-fixture', slug: 'fleet-fixture', displayName: 'Fleet fixture', role: 'owner',
    profile: { displayName: 'Fleet fixture', handle: 'fleet-fixture', public: false } };
  const installerPath = '/api/v2/extensions/server/teams/' + team.id + '/fleet/installer';
  const downloadId = '8b8e870f-2df1-4893-8383-11869df65dff';
  const operations: unknown[] = [];
  let generation = 2;
  const expiresAt = '2099-01-07T00:00:00Z';
  const installer = () => '#!/bin/sh\n# Fixture enrollment generation ' + generation + '\n';
  const gateway = createServer(async (req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    const reply = (value: object, code = 200) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    if (pathname === '/internal/web-session') return reply({ access: session });
    if (pathname === '/api/v2/account/session') return reply({ issuer, installationId: 'installer-fixture', subjectId: 'owner' });
    if (pathname === '/api/v2/account/profile') return reply({ displayName: 'Fleet owner', handle: 'owner', public: false });
    if (pathname === '/api/v2/teams') return reply({ items: [team] });
    if (pathname === '/api/v2/team-addresses/' + team.slug) return reply(team);
    if (pathname.endsWith('/fleet')) return reply({ mode: 'owner', revision: 5, servers: [], awaitingApproval: [], delegations: [],
      desiredRelease: { integrationReleaseId: 'fixture', version: '0.13.7' }, enrollment: { generation, expiresAt, registrationCount: 0 } });
    if (pathname === installerPath && req.method === 'POST') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(chunks).toString()) as { action: string; expectedEnrollmentGeneration?: number };
      operations.push(body);
      if (body.action === 'replace_enrollment') {
        if (body.expectedEnrollmentGeneration !== generation) return reply({ detail: 'Enrollment grant changed.' }, 412);
        generation += 1;
      }
      return reply({ filename: 'platfolio-fleet-' + generation + '.sh', expiresAt,
        download: { href: 'http://127.0.0.1' + installerPath + '/' + downloadId } }, 201);
    }
    if (pathname === installerPath + '/' + downloadId) return res.writeHead(200, { 'Content-Type': 'application/x-sh' }).end(installer());
    return reply({ items: [] });
  });

  const webPortProbe = createServer().listen(0, '127.0.0.1');
  await once(webPortProbe, 'listening');
  const webPort = webPortProbe.address();
  await new Promise<void>(resolve => webPortProbe.close(() => resolve()));
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const apiPort = gateway.address();
  if (!webPort || typeof webPort === 'string' || !apiPort || typeof apiPort === 'string') throw new Error('Fleet browser fixture could not listen');
  const origin = 'http://127.0.0.1:' + webPort.port;
  const web = spawn('pnpm', ['--filter', '@platfolio/web', 'exec', 'astro', 'dev', '--host', '127.0.0.1', '--port', String(webPort.port)], {
    cwd, detached: true, stdio: 'ignore', env: { ...process.env, PLATFOLIO_DEPLOY_PROFILE: 'hub',
      PLATFOLIO_SITE_ORIGIN: origin, PLATFOLIO_INTERNAL_API_ORIGIN: 'http://127.0.0.1:' + apiPort.port,
      PLATFOLIO_WEB_SESSION_KEY: 'c'.repeat(64), PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_WEB_CACHE_DIR: cache },
  });
  try {
    await expect.poll(async () => (await fetch(origin + '/status').catch(() => undefined))?.status, { timeout: 35_000 }).toBe(200);
    await context.addCookies([{ name: 'platfolio-session', value: session, domain: '127.0.0.1', path: '/' }]);
    await page.goto(origin + '/dashboard/teams/' + team.slug + '/connections/server-runners');
    await expect(page.getByText('sudo sh ./platfolio-runner-installer.sh', { exact: true })).toBeVisible();
    await expect(page.getByText('Replace enrollment grant')).toHaveCount(0);
    const button = page.getByRole('button', { name: 'Download installer', exact: true });
    await expect(button).toHaveCount(1);
    for (let copy = 0; copy < 2; copy++) {
      const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
      expect(download.suggestedFilename()).toBe('platfolio-runner-installer.sh');
      expect(await readFile(await download.path(), 'utf8')).toBe(installer());
    }

    await page.getByRole('link', { name: 'Fleet access' }).click();
    await expect(page.getByRole('heading', { name: 'Runner enrollment' })).toBeVisible();
    await page.getByText('Replace enrollment grant', { exact: true }).click();
    await expect(page.getByText('Older copies will stop registering new hosts.', { exact: false })).toBeVisible();
    const [replacement] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Replace and download' }).click()]);
    expect(replacement.suggestedFilename()).toBe('platfolio-runner-installer.sh');
    expect(await readFile(await replacement.path(), 'utf8')).toBe(installer());
    expect(generation).toBe(3);
    expect(operations).toEqual([
      { action: 'enroll', expectedRevision: 5 },
      { action: 'enroll', expectedRevision: 5 },
      { action: 'replace_enrollment', expectedRevision: 5, expectedEnrollmentGeneration: 2 },
    ]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  } finally {
    if (web.pid && web.exitCode === null && web.signalCode === null) {
      const exited = once(web, 'exit');
      process.kill(-web.pid, 'SIGTERM');
      await exited;
    }
    gateway.closeAllConnections();
    gateway.close();
    await rm(cache, { force: true, recursive: true });
  }
});
