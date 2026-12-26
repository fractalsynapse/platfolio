import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { id, platforms, team, teamSlug, type Platform } from './states.ts';

const repository = fileURLToPath(new URL('../../../../..', import.meta.url));
const web = resolve(repository, 'apps/web');
const sessionKey = '1'.repeat(43);
const issuer = 'https://identity.fixture.test/realms/platfolio';
const publisher = { displayName: 'Fractal Synapse', handle: 'fractalsynapse', public: true };

function platformResponse(path: string) {
  const match = /^\/api\/v2\/platforms\/(treeseed|treedx)(?:\/(releases)(?:\/(.*))?)?$/.exec(path);
  if (!match) return undefined;
  const [, key, releases, exact] = match;
  const platform = platforms[key as Platform];
  const releaseId = key + '-review-release';
  const listing = { id: key, slug: key, title: platform.title, kind: platform.kind,
    summary: platform.summary, publisher, latestReleaseId: releaseId, status: 'published' };
  const release = { id: releaseId, listingId: key, version: platform.version, kind: platform.kind,
    pin: { kind: 'release', digest: 'sha256:' + 'a'.repeat(64), recipeDigest: 'sha256:' + 'b'.repeat(64), releaseId },
    publishedAt: '2026-12-25T15:00:00Z', status: 'published' };
  return !releases ? listing : exact ? release : { items: [release] };
}

async function listen(server: ReturnType<typeof createServer>) {
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', done);
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return address.port;
}

function replaceOnce(source: string, before: string, after: string) {
  assert.equal(source.split(before).length, 2, 'The product component changed around ' + before);
  return source.replace(before, after);
}

function appAccessPreview(source: string) {
  source = replaceOnce(source, '<button class="button primary" type="submit">Send invitation',
    '<button class="button primary" type="submit" data-mockup-target="managed-app-invited">Send invitation');
  source = replaceOnce(source, '<a href={address}>Cancel</a>',
    '<a href={address} data-mockup-target="managed-app-access">Cancel</a>');
  source = replaceOnce(source, '<StatusChip tone={grant.status === \'active\' ? \'success\' : \'neutral\'}>{state[grant.status]}</StatusChip>',
    `<StatusChip tone={grant.status === 'active' ? 'success' : 'neutral'}>{state[grant.status]}</StatusChip>
          {grant.address === 'jordan@example.test' && <a class="button secondary compact"
            href="/dashboard/mockup-managed-app/managed-app-reset-review" data-mockup-target="managed-app-reset-review">Send reset link</a>}`);
  return replaceOnce(source, '{(grant.status === \'active\' || grant.status === \'pending\') && <form method="post" action={address}>',
    `{grant.address === 'alex@example.test' && <form method="post" action={address}>`)
    .replace('name="intent" value="revoke">Review removal', 'name="intent" value="revoke" data-mockup-target="managed-app-remove-review">Review removal');
}

export async function startReviewServer() {
  const temp = await mkdtemp(join(tmpdir(), 'platfolio-managed-app-mockup-'));
  const app = resolve(temp, 'apps/web');
  const teamRecord = { id: teamSlug, slug: teamSlug, displayName: team, role: 'owner',
    profile: { displayName: team, handle: teamSlug, public: false } };
  const gateway = createServer((request, response) => {
    if (request.method !== 'GET' && request.url !== '/internal/web-session') {
      response.writeHead(405).end();
      return;
    }
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    const body = path === '/internal/web-session' ? { access: sessionKey }
      : path.endsWith('/account/session') ? { issuer, installationId: 'review-spoke', subjectId: 'owner' }
      : path.endsWith('/account/profile') ? { displayName: 'Workspace owner', handle: 'owner', public: false }
      : path.endsWith('/setup') ? { currentStep: 'ready', required: false, marketplace: 'connected', vault: 'ready' }
      : path.endsWith('/system') ? { capabilities: ['continuous_backups'] }
      : path.includes('/coverage/') ? { state: 'pending' }
      : path.endsWith('/teams') ? { items: [teamRecord] }
      : path.endsWith('/team-addresses/' + teamSlug) ? teamRecord
      : platformResponse(path) ?? { items: [] };
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  let processHandle: ReturnType<typeof spawn> | undefined;
  async function stop() {
    if (processHandle?.pid && processHandle.exitCode === null && processHandle.signalCode === null) {
      const exited = once(processHandle, 'exit');
      process.kill(-processHandle.pid, 'SIGTERM');
      await exited;
    }
    gateway.closeAllConnections();
    await new Promise<void>(done => gateway.close(() => done()));
    await rm(temp, { recursive: true, force: true });
  }

  try {
    const gatewayPort = await listen(gateway);
    const reservation = createServer();
    const port = await listen(reservation);
    await new Promise<void>(done => reservation.close(() => done()));
    const origin = 'http://127.0.0.1:' + port;
    await mkdir(app, { recursive: true });
    await Promise.all([
      ...['node_modules', 'integrations', 'packages', 'docs'].map(name => symlink(resolve(repository, name), resolve(temp, name), 'dir')),
      symlink(resolve(repository, 'apps/identity'), resolve(temp, 'apps/identity'), 'dir'),
      symlink(resolve(web, 'node_modules'), resolve(app, 'node_modules'), 'dir'),
      cp(resolve(repository, 'tsconfig.json'), resolve(temp, 'tsconfig.json')),
      cp(resolve(web, 'src'), resolve(app, 'src'), { recursive: true }),
      cp(resolve(web, 'package.json'), resolve(app, 'package.json')),
      cp(resolve(web, 'tsconfig.json'), resolve(app, 'tsconfig.json')),
    ]);
    const config = await readFile(resolve(web, 'astro.config.mjs'), 'utf8');
    await writeFile(resolve(app, 'astro.config.mjs'), replaceOnce(config, '  vite: {',
      '  vite: {\n    server: { fs: { allow: ' + JSON.stringify([repository, temp]) + ' } },'));
    const features = resolve(app, 'src/features/managed-app-review');
    const pages = resolve(app, 'src/pages/dashboard/mockup-managed-app');
    await Promise.all([mkdir(features, { recursive: true }), mkdir(pages, { recursive: true })]);
    const appAccess = resolve(app, 'src/features/deployment/AppAccessSettings.astro');
    const releaseEntry = resolve(app, 'src/features/public/ReleaseEntry.astro');
    await Promise.all([
      cp(new URL('ConfigurationFixture.astro', import.meta.url), resolve(features, 'ConfigurationFixture.astro')),
      cp(new URL('CatalogFixture.astro', import.meta.url), resolve(features, 'CatalogFixture.astro')),
      cp(new URL('PlatformFixture.astro', import.meta.url), resolve(features, 'PlatformFixture.astro')),
      cp(new URL('platform-data.ts', import.meta.url), resolve(features, 'platform-data.ts')),
      cp(new URL('states.ts', import.meta.url), resolve(features, 'states.ts')),
      cp(new URL('ReviewFixture.astro', import.meta.url), resolve(pages, '[state].astro')),
      readFile(appAccess, 'utf8').then(source => writeFile(appAccess, appAccessPreview(source))),
      // Keep Astro's scoped-style metadata inside the temporary app while using the product Markdown renderer.
      cp(resolve(repository, 'packages/ui/src/components/Markdown.astro'), resolve(features, 'Markdown.astro')),
      writeFile(resolve(features, 'markdown.ts'), "export { renderMarkdown } from '@platfolio/ui/components/markdown.ts';\n"),
      readFile(releaseEntry, 'utf8').then(source => writeFile(releaseEntry, replaceOnce(source,
        "'@platfolio/ui/components/Markdown.astro'", "'../managed-app-review/Markdown.astro'")))
    ]);
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('PLATFOLIO_')));
    processHandle = spawn(resolve(web, 'node_modules/.bin/astro'), ['dev', '--host', '127.0.0.1', '--port', String(port)], {
      cwd: app, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...env, PLATFOLIO_DEPLOY_PROFILE: 'spoke', PLATFOLIO_INTEGRATION_MARKETPLACE: 'on',
        PLATFOLIO_SITE_ORIGIN: origin, PLATFOLIO_INTERNAL_API_ORIGIN: 'http://127.0.0.1:' + gatewayPort,
        PLATFOLIO_WEB_SESSION_KEY: 'c'.repeat(64), PLATFOLIO_IDENTITY_ISSUER: issuer,
        PLATFOLIO_WEB_CACHE_DIR: resolve(temp, 'cache')
      }
    });
    let output = '';
    processHandle.on('error', error => { output += error.message; });
    for (const stream of [processHandle.stdout, processHandle.stderr]) stream?.on('data', chunk => {
      output = (output + String(chunk)).slice(-6000);
    });
    for (let attempt = 0; attempt < 100; attempt++) {
      const result = await fetch(origin + '/status', { signal: AbortSignal.timeout(1500) }).catch(() => null);
      if (result?.ok) return { origin, sessionKey, stop, diagnostics: () => output,
        path: (screen: string) => origin + '/dashboard/mockup-managed-app/' + id(screen.replace(/^managed-app-/, '')) };
      if (processHandle.exitCode !== null) break;
      await wait(250);
    }
    throw new Error('Local Astro review site did not start.\n' + output);
  } catch (error) {
    await stop();
    throw error;
  }
}
