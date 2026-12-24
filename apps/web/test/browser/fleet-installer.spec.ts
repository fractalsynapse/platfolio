import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import type { Authorization, WebSessionCommand } from '@platfolio/web-session/protocol';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test('current fleet downloads reuse sign-in and grant replacement resumes exactly once', async ({ page, context }) => {
  test.setTimeout(70_000);
  const cwd = fileURLToPath(new URL('../../../../', import.meta.url));
  const cache = await mkdtemp(join(tmpdir(), 'platfolio-fleet-installer-browser-'));
  let issuer: string;
  const session = '1'.repeat(43);
  const team = { id: 'fleet-fixture', slug: 'fleet-fixture', displayName: 'Fleet fixture', role: 'owner',
    profile: { displayName: 'Fleet fixture', handle: 'fleet-fixture', public: false } };
  const consumer = { installationRole: 'spoke', installationId: 'rehearsal-spoke', teamId: 'rehearsal-team' };
  const fleetOffer = { action: 'offer_delegation', expectedRevision: 5, consumer };
  const fleetPath = '/api/v2/extensions/server/teams/' + team.id + '/fleet';
  const offerPlan = { id: 'fleet-offer-plan', digest: 'sha256:' + 'a'.repeat(64), scope: { teamId: team.id },
    blockers: [], changes: ['Offer scoped access to this fleet.'],
    integrationContribution: { detailsDigest: 'sha256:' + 'b'.repeat(64) } };
  const fleetPlans: unknown[] = [];
  const installerPath = '/api/v2/extensions/server/teams/' + team.id + '/fleet/installer';
  const downloadId = '8b8e870f-2df1-4893-8383-11869df65dff';
  const operations: unknown[] = [];
  const replacements: { key: string | undefined; fresh: boolean }[] = [];
  const handoffs = new Map<string, Authorization>();
  const handles = new Map([[session, 'older-session']]);
  const freshHandle = '2'.repeat(43);
  let challenge = '';

  let workspaceDnsReady: boolean | undefined;
  let generation = 2;
  let tlsRevision = 8;
  let certificateSlot = 'server-cert';
  const tlsWrites: { key: string | undefined; body: unknown }[] = [];
  const expiresAt = '2099-01-07T00:00:00Z';
  const installer = () => '#!/bin/sh\n# Fixture enrollment generation ' + generation + '\n';
  const bodyOf = async (req: import('node:http').IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString();
  };

  async function handleRequest(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    const reply = (value: unknown, code = 200) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
    if (pathname === '/internal/web-session') {
      const command = JSON.parse(await bodyOf(req)) as WebSessionCommand;
      switch (command.action) {
        case 'active': {
          const access = handles.get(command.handle);
          return reply(access ? { access } : null);
        }
        case 'begin':
          handoffs.set(command.state + ':' + command.browser, command.handoff);
          return reply(null);
        case 'take': {
          const id = command.state + ':' + command.browser;
          const handoff = handoffs.get(id);
          handoffs.delete(id);
          return reply(handoff ?? null);
        }
        case 'create':
          handles.set(freshHandle, command.credentials.access);
          return reply(freshHandle);
        case 'revoke':
          handles.delete(command.handle);
          return reply(true);
        default: return reply(null);
      }
    }
    if (pathname.endsWith('/openid-connect/auth')) return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      .end('<h1>Confirm fixture sign-in</h1>');
    if (pathname.endsWith('/openid-connect/token')) {
      const form = new URLSearchParams(await bodyOf(req));
      if (createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== challenge) {
        return reply({ error: 'invalid_grant' }, 400);
      }
      return reply({ access_token: form.get('code') === 'different-owner' ? 'other-owner' : 'fresh-session',
        refresh_token: 'test-refresh', token_type: 'Bearer', expires_in: 300 });
    }
    if (pathname === '/api/v2/account/session') return reply({ issuer, installationId: 'installer-fixture',
      subjectId: req.headers.authorization === 'Bearer other-owner' ? 'different-owner' : 'owner' });
    if (pathname === '/api/v2/account/profile') return reply({ displayName: 'Fleet owner', handle: 'owner', public: false });
    if (pathname === '/api/v2/teams') return reply({ items: [team] });
    if (pathname === '/api/v2/team-addresses/' + team.slug || pathname === '/api/v2/teams/' + team.id) return reply(team);
    if (pathname === fleetPath + '/plans' && req.method === 'POST') {
      const intent = JSON.parse(await bodyOf(req));
      fleetPlans.push(intent);
      return intent.consumer.installationId === consumer.installationId
        ? reply(offerPlan, 201) : reply({ detail: 'Connect the recipient installation to this team’s Marketplace first.' }, 422);
    }
    if (pathname === fleetPath + '/plans/' + offerPlan.id) {
      return reply({ intent: fleetOffer, detailsDigest: offerPlan.integrationContribution.detailsDigest, revision: 5, affectedWorkloads: [] });
    }
    if (pathname === '/api/v2/plans/' + offerPlan.id) return reply(offerPlan);
    if (pathname.endsWith('/fleet')) return reply({ mode: 'owner', revision: 5, servers: [], awaitingApproval: [], delegations: [],
      desiredRelease: { integrationReleaseId: 'fixture', version: '0.13.7' }, enrollment: { generation, expiresAt, registrationCount: 0 },
      ...(workspaceDnsReady === undefined ? {} : { workspaceIngress: { revision: 5, workspaceDomain: 'fleet.example.test',
        state: workspaceDnsReady ? 'ready' : 'pending_dns',
        dnsRecord: { name: '*.fleet.example.test', type: 'A', value: '10.0.0.10' } } }) });
    if (pathname === '/api/v2/teams/' + team.id + '/server-runner-tls-policy') {
      const preference = { mode: 'existing_certificate', certificateSlot, keySlot: 'server-key' };
      if (req.method !== 'PUT') return reply({ revision: tlsRevision, defaultPreference: preference, dnsChoices: [] });
      const body = JSON.parse(await bodyOf(req)) as { expectedRevision: number; preference: { certificateSlot: string } };
      tlsWrites.push({ key: req.headers['idempotency-key'] as string | undefined, body });
      if (req.headers.authorization !== 'Bearer fresh-session') return reply({ code: 'verification_required' }, 403);
      if (body.expectedRevision !== tlsRevision) return reply({ code: 'precondition_failed' }, 412);
      certificateSlot = body.preference.certificateSlot;
      tlsRevision += 1;
      return reply({ revision: tlsRevision, defaultPreference: body.preference, dnsChoices: [] });
    }
    if (pathname === installerPath && req.method === 'POST') {
      const body = JSON.parse(await bodyOf(req)) as { action: string; expectedEnrollmentGeneration?: number };
      if (body.action === 'replace_enrollment') {
        const fresh = req.headers.authorization === 'Bearer fresh-session';
        replacements.push({ key: req.headers['idempotency-key'] as string | undefined, fresh });
        if (!fresh) return reply({ code: 'verification_required' }, 403);
        if (body.expectedEnrollmentGeneration !== generation) return reply({ detail: 'Enrollment grant changed.' }, 412);
        generation += 1;
      }
      operations.push(body);
      return reply({ filename: 'platfolio-fleet-' + generation + '.sh', expiresAt,
        download: { href: 'http://127.0.0.1' + installerPath + '/' + downloadId } }, 201);
    }
    if (pathname === installerPath + '/' + downloadId) return res.writeHead(200, { 'Content-Type': 'application/x-sh' }).end(installer());
    return reply({ items: [] });
  }
  const gateway = createServer(handleRequest);

  const webPortProbe = createServer().listen(0, '127.0.0.1');
  await once(webPortProbe, 'listening');
  const webPort = webPortProbe.address();
  await new Promise<void>(resolve => webPortProbe.close(() => resolve()));
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const apiPort = gateway.address();
  if (!webPort || typeof webPort === 'string' || !apiPort || typeof apiPort === 'string') throw new Error('Fleet browser fixture could not listen');
  const origin = 'http://127.0.0.1:' + webPort.port;
  issuer = 'http://127.0.0.1:' + apiPort.port + '/realms/platfolio';
  const web = spawn('pnpm', ['--filter', '@platfolio/web', 'exec', 'astro', 'dev', '--host', '127.0.0.1', '--port', String(webPort.port)], {
    cwd, detached: true, stdio: 'ignore', env: { ...process.env, PLATFOLIO_DEPLOY_PROFILE: 'hub',
      PLATFOLIO_SITE_ORIGIN: origin, PLATFOLIO_INTERNAL_API_ORIGIN: 'http://127.0.0.1:' + apiPort.port,
      PLATFOLIO_WEB_SESSION_KEY: 'c'.repeat(64), PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_WEB_CACHE_DIR: cache,
      PLATFOLIO_INTERNAL_IDENTITY_ORIGIN: 'http://127.0.0.1:' + apiPort.port },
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
    const fleetAccess = page.url();
    const delegation = page.getByRole('form', { name: 'Offer fleet access' });
    await delegation.getByLabel('Spoke installation ID').fill('unlinked-spoke');
    await delegation.getByLabel('Spoke team ID').fill(consumer.teamId);
    await delegation.getByRole('button', { name: 'Review a delegation' }).click();
    await expect(page.getByRole('alert')).toContainText('Connect the recipient installation');
    await expect(delegation.getByLabel('Spoke team ID')).toHaveValue(consumer.teamId);
    await delegation.getByLabel('Spoke installation ID').fill(consumer.installationId);
    await delegation.getByRole('button', { name: 'Review a delegation' }).click();
    await expect(page.getByRole('heading', { name: 'Review Server fleet change' })).toBeVisible();
    await expect(page.getByText(consumer.installationId + ' · ' + consumer.teamId, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve and apply' })).toBeVisible();
    expect(fleetPlans).toEqual([{ ...fleetOffer, consumer: { ...consumer, installationId: 'unlinked-spoke' } }, fleetOffer]);
    await page.goto(fleetAccess);
    await expect(page.getByRole('heading', { name: 'Runner enrollment' })).toBeVisible();
    await page.getByText('Replace enrollment grant', { exact: true }).click();
    await expect(page.getByText('Older copies will stop registering new hosts.', { exact: false })).toBeVisible();
    const accessPage = page.url();
    const signInCallback = async () => {
      await expect(page.getByRole('heading', { name: 'Confirm fixture sign-in' })).toBeVisible();
      const authorize = new URL(page.url());
      expect(authorize.searchParams.get('prompt')).toBe('login');
      challenge = authorize.searchParams.get('code_challenge')!;
      return origin + '/callback?' + new URLSearchParams({ state: authorize.searchParams.get('state')!, iss: issuer });
    };
    const startReplacement = async () => {
      await page.getByRole('button', { name: 'Replace and download' }).click();
      return signInCallback();
    };
    const callback = await startReplacement();
    const outsider = await fetch(callback + '&code=confirmed', { redirect: 'manual' });
    expect(outsider.headers.get('location')).toBe('/sign-in');
    expect(generation).toBe(2);
    const [replacement] = await Promise.all([
      page.waitForEvent('download'),
      page.goto(callback + '&code=confirmed'),
    ]);
    expect(replacement.suggestedFilename()).toBe('platfolio-runner-installer.sh');
    expect(await readFile(await replacement.path(), 'utf8')).toBe(installer());
    expect(generation).toBe(3);
    await expect(page).toHaveURL(accessPage);
    await expect(page.getByText('Your installer download has started.')).toBeVisible();
    expect(replacements).toEqual([{ key: replacements[0]?.key, fresh: false }, { key: replacements[0]?.key, fresh: true }]);
    expect(replacements[0]?.key).toBeTruthy();
    const replay = await context.request.get(callback + '&code=confirmed', { maxRedirects: 0 });
    expect(replay.status()).toBe(303);
    expect(generation).toBe(3);
    expect(operations).toEqual([
      { action: 'enroll', expectedRevision: 5 },
      { action: 'enroll', expectedRevision: 5 },
      { action: 'replace_enrollment', expectedRevision: 5, expectedEnrollmentGeneration: 2 },
    ]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();

    const refreshOlderSession = async () => {
      handles.set(session, 'older-session');
      await context.addCookies([{ name: 'platfolio-session', value: session, domain: '127.0.0.1', path: '/' }]);
      await page.goto(accessPage);
      await page.getByText('Replace enrollment grant', { exact: true }).click();
    };
    await refreshOlderSession();
    const wrongAccount = await startReplacement();
    await page.goto(wrongAccount + '&code=different-owner');
    await expect(page.getByText('Sign in with the account that submitted the runner action.')).toBeVisible();
    expect(generation).toBe(3);

    await refreshOlderSession();
    const cancelled = await startReplacement();
    await page.goto(cancelled + '&error=access_denied');
    await expect(page.getByText('Sign-in was cancelled.', { exact: false })).toBeVisible();
    expect(generation).toBe(3);

    await refreshOlderSession();
    const stale = await startReplacement();
    generation += 1;
    await page.goto(stale + '&code=confirmed');
    await expect(page.getByText('The runner or enrollment grant changed while you signed in.', { exact: false })).toBeVisible();
    expect(generation).toBe(4);
    expect(operations).toHaveLength(3);

    handles.set(session, 'older-session');
    await context.addCookies([{ name: 'platfolio-session', value: session, domain: '127.0.0.1', path: '/' }]);
    const tlsPage = accessPage.replace(/access$/, 'tls-settings');
    await page.goto(tlsPage);
    await page.getByLabel('Existing certificate slot').fill('reviewed-certificate');
    await page.getByRole('button', { name: 'Save default' }).click();
    const tlsCallback = await signInCallback();
    await page.goto(tlsCallback + '&code=confirmed');
    await expect(page).toHaveURL(tlsPage);
    await expect(page.getByLabel('Existing certificate slot')).toHaveValue('reviewed-certificate');
    await expect(page.getByText('Runner action completed.', { exact: true })).toBeVisible();
    expect(tlsRevision).toBe(9);
    expect(tlsWrites).toHaveLength(2);
    expect(tlsWrites[1]).toEqual(tlsWrites[0]);

    workspaceDnsReady = false;
    await page.goto(accessPage);
    await expect(page.getByRole('heading', { name: 'Private ingress' })).toBeVisible();
    await expect(page.getByText('Waiting for private DNS', { exact: true })).toBeVisible();
    await expect(page.getByText('*.fleet.example.test A 10.0.0.10', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy record' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();

    workspaceDnsReady = true;
    await page.getByRole('link', { name: 'Check private ingress' }).click();
    await expect(page.getByText('Private DNS and HTTPS verified.', { exact: true })).toBeVisible();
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
