import assert from 'node:assert/strict';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmod, mkdtemp, open, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { identityMail, privateSetupMailKey } from '../../../control-plane/src/identity-mail.ts';
import { customerOpenBao } from '../../../../scripts/customer-openbao.ts';
import { openBaoConfig, openBaoData, openBaoImage } from '../../../../scripts/customer-installation-topology.ts';

const cwd = fileURLToPath(new URL('../../../../', import.meta.url));
const directory = await mkdtemp(join(tmpdir(), 'platfolio-private-setup-'));
const project = 'platfolio-private-setup-' + randomBytes(4).toString('hex');
const allowed = /^(PATH|HOME|XDG_\w+|DOCKER_\w+|TERM|LANG|LC_\w+|CI|PLAYWRIGHT_BROWSERS_PATH)$/;
const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => allowed.test(name)));
const execute = promisify(execFile);
const interruption = new AbortController();
const interrupt = () => interruption.abort();
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
const run = (file: string, args: string[], signal?: AbortSignal) => execute(file, args, {
  env: clean, cwd, timeout: 240_000, maxBuffer: 2_000_000, ...(signal ? { signal } : {}),
});
const config = join(directory, 'compose.json');
const compose = (...args: string[]) => run('docker', ['compose', '--env-file', '/dev/null', '-p', project, '-f', config, ...args],
  args[0] === 'down' ? undefined : interruption.signal);
const processes: ChildProcess[] = [];
const randomSecret = () => randomBytes(32).toString('hex');

async function ports(count: number) {
  const servers = Array.from({ length: count }, () => createServer());
  try {
    await Promise.all(servers.map((server) => new Promise<void>((ready, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', ready);
    })));
    return servers.map((server) => {
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      return address.port;
    });
  } finally {
    await Promise.all(servers.map((server) => new Promise<void>((done) => server.close(() => done()))));
  }
}

async function waitFor(origin: string, path: string) {
  for (let attempt = 0; attempt < 160; attempt += 1) {
    try {
      if ((await fetch(origin + path, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {}
    await delay(500, undefined, { signal: interruption.signal });
  }
  throw new Error('The isolated fixture did not become ready at ' + origin + path);
}

async function start(name: string, args: string[], env: NodeJS.ProcessEnv) {
  const log = await open(join(directory, name + '.log'), 'w', 0o600);
  try {
    const child = spawn('pnpm', args, { cwd, detached: true, env, stdio: ['ignore', log.fd, log.fd] });
    processes.push(child);
    await new Promise<void>((done, reject) => { child.once('spawn', done); child.once('error', reject); });
  } finally { await log.close(); }
}

let hasConfig = false;
let failed = false;
try {
  const [dbPort, identityPort, mailPort, vaultPort, workerPort, apiPort, sitePort] = await ports(7) as [number, number, number, number, number, number, number];
  const origin = (port: number) => 'http://127.0.0.1:' + port;
  const publish = (host: number, internal: number) => ['127.0.0.1:' + host + ':' + internal];
  const owner = randomUUID();
  const setupKey = randomSecret();
  const dbPassword = randomSecret();
  const ownerAddress = 'owner@fixture.test';
  const ownerPassword = 'fixture-temporary-owner-password-0123456789';
  const cert = join(directory, 'smtp-cert.pem');
  const key = join(directory, 'smtp-key.pem');
  await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=mailpit',
    '-addext', 'subjectAltName=DNS:mailpit', '-keyout', key, '-out', cert]);
  // Mailpit runs unprivileged. These files stay in the fixture's private temporary directory.
  await chmod(key, 0o644);
  await writeFile(config, JSON.stringify({ services: {
    main: { image: 'postgres:17.11', ports: publish(dbPort, 5432), environment: {
      POSTGRES_PASSWORD: dbPassword, POSTGRES_DB: 'platfolio',
    }, healthcheck: { test: ['CMD', 'pg_isready', '-U', 'postgres', '-d', 'platfolio'], interval: '1s', timeout: '2s', retries: 30 } },
    identity: { build: { context: cwd, dockerfile: 'apps/identity/Dockerfile' }, ports: publish(identityPort, 8080),
      command: ['start-private', '--http-enabled=true', '--db=dev-file', '--hostname=' + origin(identityPort)],
      environment: { PLATFOLIO_INSTALLATION_ROLE: 'private', PLATFOLIO_INSTALL_OWNER_SUBJECT: owner,
        PLATFOLIO_INSTALL_OWNER_EMAIL: ownerAddress, PLATFOLIO_INSTALL_OWNER_PASSWORD: ownerPassword,
        PLATFOLIO_PRIVATE_SETUP_KEY: setupKey, PLATFOLIO_SITE_ORIGIN: origin(sitePort), KC_TRUSTSTORE_PATHS: '/smtp-cert.pem' },
      volumes: [cert + ':/smtp-cert.pem:ro'] },
    mailpit: { image: 'axllent/mailpit:v1.24.0', ports: publish(mailPort, 8025),
      environment: { MP_SMTP_TLS_CERT: '/smtp-cert.pem', MP_SMTP_TLS_KEY: '/smtp-key.pem', MP_SMTP_REQUIRE_STARTTLS: 'true',
        MP_SMTP_AUTH: 'fixture-mail:fixture-relay-password' },
      volumes: [cert + ':/smtp-cert.pem:ro', key + ':/smtp-key.pem:ro'] },
    openbao: { image: openBaoImage, ports: publish(vaultPort, 8200), command: ['server'],
      environment: { BAO_LOCAL_CONFIG: openBaoConfig('openbao', 'local-spoke', 'static'), PLATFOLIO_OPENBAO_SEAL_KEY: randomSecret() },
      volumes: ['vault:' + openBaoData] },
  }, volumes: { vault: {} } }), { mode: 0o600 });
  hasConfig = true;
  await compose('config', '--quiet');
  await compose('up', '--build', '--wait');
  const issuer = origin(identityPort) + '/realms/platfolio';
  await Promise.all([waitFor(origin(identityPort), '/realms/platfolio'), waitFor(origin(vaultPort), '/v1/sys/init')]);
  const workerSecret = randomSecret();
  const stateDirectory = join(directory, 'worker');
  const env = { ...clean, HOST: '127.0.0.1', PLATFOLIO_INSTALLATION_ROLE: 'private', PLATFOLIO_INSTALLATION_ID: project,
    PLATFOLIO_DB_URL: 'postgresql://postgres:' + dbPassword + '@127.0.0.1:' + dbPort + '/platfolio', PLATFOLIO_DB_MIGRATE: 'true',
    PLATFOLIO_PRIVATE_SETUP_KEY: setupKey, PLATFOLIO_INSTALL_OWNER_SUBJECT: owner,
    PLATFOLIO_SITE_ORIGIN: origin(sitePort), PLATFOLIO_ALLOWED_ORIGINS: origin(sitePort),
    PLATFOLIO_API_ORIGIN: origin(apiPort), PLATFOLIO_URL: origin(apiPort), PLATFOLIO_IDENTITY_ISSUER: issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: 'platfolio-api', PLATFOLIO_IDENTITY_JWKS_URI: issuer + '/protocol/openid-connect/certs',
    PLATFOLIO_WEB_SESSION_KEY: randomSecret(), PLATFOLIO_WEB_CACHE_DIR: join(directory, 'cache'),
    PLATFOLIO_LAUNCH_WORKER_KEY: randomSecret(), PLATFOLIO_LAUNCH_WORKER_URL: origin(workerPort),
    PLATFOLIO_LAUNCH_TEAM: 'team-' + owner, PLATFOLIO_LAUNCH_STATE_DIR: stateDirectory,
    PLATFOLIO_OPENBAO_URL: origin(vaultPort), PLATFOLIO_OPENBAO_WORKER_SECRET: workerSecret,
    PLATFOLIO_RAILWAY_OAUTH_CALLBACK: origin(apiPort) + '/api/v1/railway/callback',
    PLATFOLIO_RAILWAY_OAUTH_CLIENT: 'local-fixture', RAILWAY_WORKSPACE_ID: 'local-fixture' };
  await start('worker', ['exec', 'tsx', 'scripts/customer-installation-worker.ts'], { ...env, PORT: String(workerPort) });
  await start('api', ['exec', 'tsx', 'apps/api/src/index.ts'], { ...env, PORT: String(apiPort) });
  await start('web', ['--filter', '@platfolio/web', 'exec', 'astro', 'dev', '--host', '127.0.0.1', '--port', String(sitePort)], env);
  await Promise.all([waitFor(origin(apiPort), '/readyz'), waitFor(origin(sitePort), '/status')]);
  const browser = spawn('pnpm', ['exec', 'playwright', 'test', '--config', 'apps/web/test/playwright.config.ts',
    'private-setup.spec.ts', '--project', 'wide-light', '--output', join(directory, 'browser')], { cwd, stdio: 'inherit', detached: true,
    env: { ...clean, PLAYWRIGHT_PRIVATE_SETUP_FIXTURE: '1', PLAYWRIGHT_BASE_URL: origin(sitePort),
      PLAYWRIGHT_IDENTITY_ORIGIN: origin(identityPort), PLAYWRIGHT_MAILPIT_ORIGIN: origin(mailPort) } });
  processes.push(browser);
  const result = await new Promise<number | null>((done, reject) => {
    browser.once('exit', done);
    browser.once('error', reject);
    interruption.signal.addEventListener('abort', () => reject(new Error('The local rehearsal was interrupted')), { once: true });
  });
  assert.equal(result, 0, 'The private owner browser rehearsal failed');

  const mail = identityMail(issuer, privateSetupMailKey(setupKey), fetch);
  const subject = 'Platfolio app notification relay proof';
  assert.equal((await mail.transport.send({ to: [ownerAddress], subject, text: 'A local notification after setup.' })).accepted, true);
  const query = new URLSearchParams({ query: 'to:' + ownerAddress });
  const inbox = await (await fetch(origin(mailPort) + '/api/v1/search?' + query)).json() as { messages: { Subject: string }[] };
  assert.ok(inbox.messages.some((message) => message.Subject === subject), 'The saved relay must deliver an app notification');
  console.log('The notification transport delivered through the SMTP relay saved in setup.');

  const bao = customerOpenBao(origin(vaultPort), workerSecret, stateDirectory);
  const marker = { marker: 'saved-before-restart' };
  assert.equal(await bao.status(), 'ready');
  await bao.identity.write('inputs', 'restart-fixture', 'production', marker, 0);
  await compose('restart', 'openbao');
  await waitFor(origin(vaultPort), '/v1/sys/health');
  assert.equal(await bao.autoUnseal(), 'configured');
  assert.deepEqual(await bao.identity.read('inputs', 'restart-fixture', 'production'), { version: 1, grant: marker });
  assert.deepEqual(await (await fetch(origin(workerPort) + '/readyz')).json(), { status: 'ready' });
  console.log('OpenBao auto-unsealed after restart. The spoke worker read the original secret without a hub.');
} catch (error) {
  failed = true;
  console.error(error instanceof Error ? error.message : 'The local rehearsal failed');
} finally {
  for (const child of processes) {
    if (child.exitCode !== null || !child.pid) continue;
    try { process.kill(-child.pid, 'SIGTERM'); } catch {}
  }
  if (hasConfig) {
    try { await compose('down', '--volumes', '--rmi', 'local'); }
    catch { failed = true; console.error('Could not remove the local Compose project ' + project); }
  }
  console.log('Local rehearsal evidence in ' + directory);
  process.off('SIGINT', interrupt);
  process.off('SIGTERM', interrupt);
  process.exitCode = failed ? 1 : 0;
}
