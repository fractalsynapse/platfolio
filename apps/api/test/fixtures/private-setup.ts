import assert from 'node:assert/strict';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmod, copyFile, mkdtemp, open, readFile, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer, request as requestHttp, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parse } from 'yaml';
import { createIdentityFixture, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { marketplaceEnrollmentPath, sharedServiceDiscoveryPath } from '@platfolio/workspaces/marketplace-enrollment';
import { identityMail, privateSetupMailKey } from '../../../control-plane/src/identity-mail.ts';
import { customerOpenBao } from '../../../../scripts/customer-openbao.ts';
import { openBaoConfig, openBaoData, openBaoImage } from '../../../../scripts/customer-installation-topology.ts';
import { productGateway } from '../../src/product.ts';
import { fixtureMarketplaceOci } from './oci-marketplace.ts';
import { seedMarketplaceLaunch } from './marketplace-launch.ts';
import { serviceRequestBrowserPeer } from './service-request-browser-peer.ts';
import { starterRepositoryFixture } from './starter-repository.ts';
import { verifyRetainedDockerPull } from './retained-docker-pull.ts';
import { interruptedRegistryProxy } from './interrupted-registry.ts';
import { seedHandoverOperators } from './handover-operators.ts';
import { browserBuildReport } from './build-report-browser.ts';
import { initializeRecoveryStore, prepareRecoveryInventory, rehearseSpokeRecovery } from './spoke-recovery-rehearsal.ts';
import { seedFederationHub } from './hub-federation-realm.ts';
import { prepareFederationTls } from './hub-federation-tls.ts';
import { loopbackPorts } from './loopback-ports.ts';
import { sharedIdentityRealm } from './shared-identity-realm.ts';

const cwd = fileURLToPath(new URL('../../../../', import.meta.url));
const directory = await mkdtemp(join(tmpdir(), 'platfolio-private-setup-'));
const project = 'platfolio-private-setup-' + randomBytes(4).toString('hex');
const wholeSpoke = process.argv.includes('--whole-spoke');
const rehearseRemoval = process.argv.includes('--app-removal');
const sharedIdentityOnly = process.argv.includes('--shared-identity');
const hubFederationOnly = process.argv.includes('--hub-federation');
const includeHubFederation = process.argv.includes('--with-hub-federation');
assert.ok([wholeSpoke, rehearseRemoval, sharedIdentityOnly, hubFederationOnly, includeHubFederation].filter(Boolean).length <= 1,
  'Choose one rehearsal mode');
const allowed = /^(PATH|HOME|XDG_\w+|DOCKER_\w+|TERM|LANG|LC_\w+|CI|PLAYWRIGHT_BROWSERS_PATH)$/;
const clean = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => allowed.test(name))), TMPDIR: directory };
const ci = process.env.GITHUB_ACTIONS === 'true';
const execute = promisify(execFile);
const interruption = new AbortController();
const interrupt = () => interruption.abort();
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
const run = (file: string, args: string[], signal?: AbortSignal, fixtureEnv?: NodeJS.ProcessEnv) => execute(file, args, {
  env: { ...clean, ...fixtureEnv }, cwd, timeout: 240_000, maxBuffer: 2_000_000, ...(signal ? { signal } : {}),
});
const config = join(directory, 'compose.json');
const compose = (...args: string[]) => run('docker', ['compose', '--env-file', '/dev/null', '-p', project, '-f', config, ...args],
  args[0] === 'down' ? undefined : interruption.signal);
const processes: ChildProcess[] = [];
const randomSecret = () => randomBytes(32).toString('hex');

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
    return child;
  } finally { await log.close(); }
}

async function stopRuntime(runtime: ChildProcess[]) {
  await Promise.all(runtime.splice(0).map((child) => new Promise<void>((done, reject) => {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) { done(); return; }
    const timer = setTimeout(() => reject(new Error('A local writer did not stop for recovery')), 20_000);
    child.once('exit', () => { clearTimeout(timer); done(); });
    try { process.kill(-child.pid, 'SIGTERM'); }
    catch (error) { clearTimeout(timer); reject(error); }
  })));
}

let hasConfig = false;
let failed = false;
let checkpoint = 'start and seed the Compose services';
let hub: Awaited<ReturnType<typeof boot>> | undefined;
let proxy: Server | undefined;
let marketplaceOci: ReturnType<typeof fixtureMarketplaceOci> | undefined;
let interruptedRegistry: ReturnType<typeof interruptedRegistryProxy> | undefined;
let closeManagedFederation: (() => Promise<void>) | undefined;
async function stopHub() {
  if (proxy) {
    const server = proxy;
    proxy = undefined;
    await new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); });
  }
  await hub?.stop();
  hub = undefined;
  await marketplaceOci?.stop();
  marketplaceOci = undefined;
}
async function rehearse() {
  const [dbPort, identityPort, mailPort, vaultPort, workerPort, apiPort, sitePort, hubPort, registryPort, gatewayPort,
    hubRegistryPort, hubRegistryBackendPort, registryProxyPort, hubIdentityPort, serviceIdentityPort] = await loopbackPorts(15) as
    [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
  const origin = (port: number) => 'http://127.0.0.1:' + port;
  const additionalSite = 'http://localhost:' + sitePort;
  const publish = (host: number, internal: number) => ['127.0.0.1:' + host + ':' + internal];
  const owner = randomUUID();
  const setupKey = randomSecret();
  const dbPassword = randomSecret();
  const identityAdmin = 'fixture-admin';
  const identityPassword = randomSecret();
  const registrationKey = randomBytes(32).toString('base64url');
  const ownerAddress = 'owner@fixture.test';
  const ownerPassword = 'fixture-temporary-owner-password-0123456789';
  const cert = join(directory, 'smtp-cert.pem');
  const key = join(directory, 'smtp-key.pem');
  const federationTls = (hubFederationOnly || includeHubFederation) &&
    await prepareFederationTls(directory, hubIdentityPort, (args) => run('openssl', args));
  if (federationTls) closeManagedFederation = federationTls.close;
  const registry = parse(await readFile(join(cwd, 'compose.yaml'), 'utf8')).services['artifact-backend'];
  const appIdentity = hubFederationOnly ? undefined : sharedIdentityRealm(serviceIdentityPort);
  await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=mailpit',
    '-addext', 'subjectAltName=DNS:mailpit', '-keyout', key, '-out', cert]);
  // Mailpit runs unprivileged. These files stay in the fixture's private temporary directory.
  await chmod(key, 0o644);
  await writeFile(config, JSON.stringify({ services: {
    main: { image: 'postgres:17.11', ports: publish(dbPort, 5432), environment: {
      POSTGRES_PASSWORD: dbPassword, POSTGRES_DB: 'platfolio',
    }, volumes: ['main:/var/lib/postgresql/data'],
    healthcheck: { test: ['CMD', 'pg_isready', '-U', 'postgres', '-d', 'platfolio'], interval: '1s', timeout: '2s', retries: 30 } },
    identity: { build: { context: cwd, dockerfile: 'apps/identity/Dockerfile' }, ports: publish(identityPort, 8080),
      command: ['start-private', '--http-enabled=true', '--db=dev-file', '--hostname=' + origin(identityPort)],
      environment: { PLATFOLIO_INSTALLATION_ROLE: 'private', PLATFOLIO_INSTALL_OWNER_SUBJECT: owner,
        PLATFOLIO_INSTALL_OWNER_EMAIL: ownerAddress, PLATFOLIO_INSTALL_OWNER_PASSWORD: ownerPassword,
        PLATFOLIO_PRIVATE_SETUP_KEY: setupKey, PLATFOLIO_SITE_ORIGIN: origin(sitePort),
        PLATFOLIO_ADDITIONAL_SITE_ORIGIN: additionalSite, KC_BOOTSTRAP_ADMIN_USERNAME: identityAdmin,
        KC_BOOTSTRAP_ADMIN_PASSWORD: identityPassword, KC_TRUSTSTORE_PATHS: '/smtp-cert.pem' },
      volumes: [cert + ':/smtp-cert.pem:ro', 'identity:/opt/keycloak/data'] },
    mailpit: { image: 'axllent/mailpit:v1.24.0', ports: publish(mailPort, 8025),
      environment: { MP_SMTP_TLS_CERT: '/smtp-cert.pem', MP_SMTP_TLS_KEY: '/smtp-key.pem', MP_SMTP_REQUIRE_STARTTLS: 'true',
        MP_SMTP_AUTH: 'fixture-mail:fixture-relay-password' },
      volumes: [cert + ':/smtp-cert.pem:ro', key + ':/smtp-key.pem:ro'] },
    openbao: { image: openBaoImage, ports: publish(vaultPort, 8200), command: ['server'],
      environment: { BAO_LOCAL_CONFIG: openBaoConfig('openbao', 'local-spoke', 'static'), PLATFOLIO_OPENBAO_SEAL_KEY: randomSecret() },
      volumes: ['vault:' + openBaoData] },
    registry: { image: registry.image, environment: { ...registry.environment, REGISTRY_STORAGE_DELETE_ENABLED: 'true' },
      healthcheck: registry.healthcheck,
      ports: publish(registryPort, 5000), volumes: ['registry:/var/lib/registry'] },
    'hub-registry': { image: registry.image, environment: registry.environment,
      healthcheck: registry.healthcheck, ports: publish(hubRegistryBackendPort, 5000),
      volumes: ['hub-registry:/var/lib/registry'] },
    ...(federationTls ? { 'hub-identity': { build: { context: cwd, dockerfile: 'apps/identity/Dockerfile' }, ...federationTls.service,
      environment: { KC_BOOTSTRAP_ADMIN_USERNAME: identityAdmin, KC_BOOTSTRAP_ADMIN_PASSWORD: identityPassword,
        PLATFOLIO_INSTALLATION_ROLE: 'hub', PLATFOLIO_HUB_SIGN_IN_KEY: registrationKey } } } : {}),
    ...(appIdentity ? { 'shared-identity': appIdentity.compose } : {}),
  }, volumes: { main: {}, vault: {}, registry: {}, 'hub-registry': {}, identity: {} } }), { mode: 0o600 });
  hasConfig = true;
  await compose('config', '--quiet');
  await compose('up', '--build', '--wait');
  const issuer = origin(identityPort) + '/realms/platfolio';
  const database = 'postgresql://postgres:' + dbPassword + '@127.0.0.1:' + dbPort + '/platfolio';
  const federationHub = federationTls ? await (async () => {
    await waitFor(federationTls.origin, '/realms/master');
    const { close, ...config } = await seedFederationHub(federationTls.origin, origin(sitePort), identityAdmin, identityPassword, registrationKey, database);
    closeManagedFederation = () => close().finally(federationTls.close);
    return config;
  })() : undefined;
  await Promise.all([waitFor(origin(identityPort), '/realms/platfolio'), waitFor(origin(vaultPort), '/v1/sys/init')]);
  if (appIdentity) {
    await waitFor(appIdentity.origin, '/realms/master');
    await appIdentity.seed();
  }
  const workerSecret = randomSecret();
  const stateDirectory = join(directory, 'worker');
  const hubOrigin = origin(hubPort);
  const hubIdentity = createIdentityFixture();
  const hubSecret = randomBytes(32).toString('base64url');
  marketplaceOci = fixtureMarketplaceOci(origin(hubRegistryPort), origin(hubRegistryBackendPort));
  await marketplaceOci.start();
  const hubEnv = { HOST: '127.0.0.1', PORT: '0', PLATFOLIO_INSTALLATION_ROLE: 'hub',
    PLATFOLIO_INSTALLATION_ID: 'fixture-hub', PLATFOLIO_API_ORIGIN: hubOrigin, PLATFOLIO_SITE_ORIGIN: hubOrigin,
    PLATFOLIO_IDENTITY_ISSUER: hubIdentity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: hubIdentity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: hubIdentity.issuer + '/certs', PLATFOLIO_HUB_BOOTSTRAP_KEY: hubSecret,
    PLATFOLIO_CROSS_SPOKE_SERVICES: 'on',
    PLATFOLIO_ARTIFACT_ORIGIN: marketplaceOci.config.origin, PLATFOLIO_ARTIFACT_BACKEND: marketplaceOci.config.backend,
    PLATFOLIO_ARTIFACT_KEY: marketplaceOci.config.key };
  // Only the private API child uses the disposable PostgreSQL. The bridge has a separate hub store.
  delete process.env.PLATFOLIO_DB_URL;
  delete process.env.PLATFOLIO_DB_SCHEMA;
  delete process.env.PLATFOLIO_DB_MIGRATE;
  const keys: typeof fetch = async () => Response.json({ keys: [hubIdentity.jwk] });
  const hubConfig = configFromEnv(hubEnv);
  hub = await boot(hubConfig, keys, [productGateway(hubConfig, hubEnv, keys)]);
  const { placement, workerConfig } = await seedMarketplaceLaunch(hub.ctx.store, hubIdentity.issuer, hubOrigin, hubSecret);
  const servicePeer = await serviceRequestBrowserPeer(hub.ctx.store, hubIdentity.issuer, hubOrigin, origin(hub.address.port), hubSecret, placement.hubTeamId);
  const published = await marketplaceOci.publish(hub.ctx.store, placement.hubTeamId);
  const buildReport = await browserBuildReport({ ...published, api: origin(apiPort), team: 'team-' + owner,
    source: origin(hubRegistryBackendPort), registry: origin(registryPort) });
  const starter = await starterRepositoryFixture(directory, hub.ctx.store, placement.hubTeamId);
  const hubPortInternal = hub.address.port;
  let interruptEnrollment = true;
  let interruptPublication = true;
  let hubReachable = true;
  const server = createHttpServer((incoming, outgoing) => {
    if (incoming.method === 'POST' && (incoming.url === '/fixture/recovery-offline' || incoming.url === '/fixture/recovery-online')) {
      hubReachable = incoming.url.endsWith('-online');
      incoming.resume();
      void marketplaceOci!.online(hubReachable).then(() => outgoing.writeHead(204).end())
        .catch(() => outgoing.writeHead(503).end());
      return;
    }
    if (!hubReachable) { incoming.resume(); outgoing.writeHead(503).end(); return; }
    if (incoming.method === 'POST' && (incoming.url === '/fixture/service-request/approve' || incoming.url === '/fixture/service-request/send')) {
      incoming.resume();
      const result = incoming.url.endsWith('/approve') ? servicePeer.approve() : servicePeer.request();
      void result.then(() => outgoing.writeHead(204).end()).catch(() => outgoing.writeHead(503).end());
      return;
    }
    if (interruptPublication && incoming.method === 'GET' &&
        incoming.url?.startsWith(sharedServiceDiscoveryPath + '?serviceId=') && !incoming.url.includes(servicePeer.serviceId)) {
      interruptPublication = false;
      incoming.resume();
      outgoing.writeHead(503).end();
      return;
    }
    if (incoming.method === 'POST' && incoming.url === '/fixture/publish-release-notification') {
      incoming.resume();
      void published.publishNotificationRelease().then(({ version }) => outgoing.writeHead(201, { 'content-type': 'application/json' })
        .end(JSON.stringify({ version }))).catch(() => outgoing.writeHead(503).end());
      return;
    }
    const [, buildId, buildRun] = /^\/fixture\/build-report\/([a-f0-9-]{36})\/(production|staging|update)$/.exec(incoming.url ?? '') ?? [];
    if (incoming.method === 'POST' && buildId && (buildRun === 'production' || buildRun === 'staging' || buildRun === 'update')) {
      incoming.resume();
      void buildReport.publish(buildId, buildRun).then(({ status, digest }) => outgoing.writeHead(status, { 'content-type': 'application/json' })
        .end(JSON.stringify({ digest }))).catch(() => outgoing.writeHead(503).end());
      return;
    }
    if (incoming.method === 'POST' && incoming.url === '/fixture/marketplace-reauthorization') {
      incoming.resume();
      const token = signToken(hubIdentity, { subject: 'launch-owner', scope: 'platfolio.user', extra: { azp: 'platfolio-web' } });
      void fetch(origin(hubPortInternal) + '/api/v2/teams/' + placement.hubTeamId + '/connections', {
        method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json',
          'Idempotency-Key': 'fixture-reauthorize-marketplace' },
        body: JSON.stringify({ integrationId: 'marketplace', label: 'Platfolio marketplace', continuation: 'marketplace-setup', resource: placement.intentId }),
      }).then(async (result) => {
        outgoing.writeHead(result.status, { 'content-type': 'application/json' }).end(await result.text());
      }).catch(() => outgoing.writeHead(503).end());
      return;
    }
    if (interruptEnrollment && incoming.url === marketplaceEnrollmentPath) {
      interruptEnrollment = false;
      incoming.resume();
      outgoing.writeHead(503).end();
      return;
    }
    const forward = requestHttp({ hostname: '127.0.0.1', port: hubPortInternal, path: incoming.url ?? '/',
      ...(incoming.method ? { method: incoming.method } : {}), headers: incoming.headers }, (reply) => {
      outgoing.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(outgoing);
    });
    forward.on('error', () => outgoing.writeHead(503).end());
    incoming.pipe(forward);
  });
  proxy = server;
  await new Promise<void>((done, reject) => { server.once('error', reject); server.listen(hubPort, '127.0.0.1', done); });
  const env = { ...clean, HOST: '127.0.0.1', PLATFOLIO_INSTALLATION_ROLE: 'private', PLATFOLIO_INSTALLATION_ID: placement.spokeId,
    ...(federationHub && federationTls ? { PLATFOLIO_HUB_IDENTITY_ISSUER: federationHub.issuer, PLATFOLIO_HUB_IDENTITY_CLIENT: federationHub.clientId, ...federationTls.env } : {}),
    PLATFOLIO_CROSS_SPOKE_SERVICES: 'on',
    PLATFOLIO_DB_URL: database, PLATFOLIO_DB_MIGRATE: 'true',
    PLATFOLIO_PRIVATE_SETUP_KEY: setupKey, PLATFOLIO_INSTALL_OWNER_SUBJECT: owner,
    PLATFOLIO_SITE_ORIGIN: origin(sitePort), PLATFOLIO_ADDITIONAL_SITE_ORIGIN: additionalSite,
    PLATFOLIO_ADDITIONAL_SITE_DOMAIN_ID: 'fixture-workspace-domain', PLATFOLIO_ALLOWED_ORIGINS: origin(sitePort),
    PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN: marketplaceOci.config.origin,
    PLATFOLIO_API_ORIGIN: origin(apiPort), PLATFOLIO_URL: origin(apiPort), PLATFOLIO_IDENTITY_ISSUER: issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: 'platfolio-api', PLATFOLIO_IDENTITY_JWKS_URI: issuer + '/protocol/openid-connect/certs',
    PLATFOLIO_WEB_SESSION_KEY: randomSecret(), PLATFOLIO_WEB_CACHE_DIR: join(directory, 'cache'),
    PLATFOLIO_LAUNCH_WORKER_KEY: randomSecret(), PLATFOLIO_LAUNCH_WORKER_URL: origin(workerPort),
    PLATFOLIO_LAUNCH_TEAM: 'team-' + owner, PLATFOLIO_LAUNCH_STATE_DIR: stateDirectory,
    PLATFOLIO_OPENBAO_URL: origin(vaultPort), PLATFOLIO_OPENBAO_WORKER_SECRET: workerSecret,
    PLATFOLIO_RAILWAY_OAUTH_CALLBACK: origin(apiPort) + '/api/v1/railway/callback',
    PLATFOLIO_RAILWAY_OAUTH_CLIENT: 'local-fixture', RAILWAY_WORKSPACE_ID: 'local-fixture' };
  const githubState = join(directory, 'github-fixture.json');
  const volumesFile = join(directory, 'railway-volumes.json');
  const outageFile = join(directory, 'railway-outage.json');
  const revokedToken = join(directory, 'railway-revoked-token');
  await writeFile(revokedToken, '', { mode: 0o600 });
  const recoveryFile = join(directory, 'railway-recovery.json');
  const successorProof = join(directory, 'successor-proof');
  await writeFile(successorProof, 'pending', { mode: 0o600 });
  const external = process.env.PLAYWRIGHT_REGISTRY_MODE === 'existing';
  if (wholeSpoke && external) throw new Error('Use the included registry for the whole-spoke Compose recovery rehearsal');
  const registryOrigin = (external ? 'https://' : 'http://') + '127.0.0.1:' + registryProxyPort;
  const upstream = external ? { origin: 'https://upstream-registry.example.test', repository: buildReport.registryImage.repo,
    digest: buildReport.registryImage.digest, username: 'fixture-worker', password: randomSecret() } : undefined;
  const registryCert = join(directory, 'registry-cert.pem');
  const registryKey = join(directory, 'registry-key.pem');
  if (external) await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', registryKey, '-out', registryCert]);
  interruptedRegistry = interruptedRegistryProxy(registryProxyPort, registryPort, upstream ? {
    cert: await readFile(registryCert), key: await readFile(registryKey),
    authorization: 'Basic ' + Buffer.from(`${upstream.username}:${upstream.password}`).toString('base64'),
  } : undefined);
  await interruptedRegistry.start();
  if (external) {
    const anonymous = await run('curl', ['--cacert', registryCert, '--silent', '--output', '/dev/null', '--write-out', '%{http_code}', registryOrigin + '/v2/']);
    assert.equal(anonymous.stdout, '401');
  }
  const runtime: ChildProcess[] = [];
  const recoveryInventory = wholeSpoke ? await prepareRecoveryInventory(directory) : undefined;
  if (recoveryInventory) await initializeRecoveryStore(directory, placement.spokeId, recoveryInventory);
  async function startRuntime(launchState: string, suffix = '') {
    const state = { ...env, PLATFOLIO_LAUNCH_STATE_DIR: launchState };
    runtime.push(await start('worker' + suffix, ['exec', 'tsx', '--import', './apps/api/test/fixtures/spoke-railway-provider.ts',
      '--import', './apps/api/test/fixtures/spoke-github-provider.ts',
      ...(upstream ? ['--experimental-test-module-mocks', '--import', './apps/api/test/fixtures/spoke-upstream-registry.ts'] : []),
      'scripts/customer-installation-worker.ts'], { ...state, PORT: String(workerPort),
      PLATFOLIO_REGISTRY_ORIGIN: hubOrigin, PLATFOLIO_MARKETPLACE_ENROLLMENT: workerConfig,
      PLATFOLIO_RETAINED_REGISTRY: registryOrigin, PLATFOLIO_SPOKE_REGISTRY_ORIGIN: origin(gatewayPort),
      ...(upstream ? { NODE_EXTRA_CA_CERTS: registryCert, PLATFOLIO_RETAINED_REGISTRY_USER: upstream.username,
        PLATFOLIO_RETAINED_REGISTRY_PASSWORD: upstream.password, PLATFOLIO_TEST_UPSTREAM_ORIGIN: upstream.origin,
        PLATFOLIO_TEST_UPSTREAM_REPOSITORY: upstream.repository } : {}),
      PLATFOLIO_SPOKE_REGISTRY_PORT: String(gatewayPort), PLATFOLIO_TEST_GITHUB_STATE: githubState, PATH: starter.path,
      PLAYWRIGHT_RAILWAY_VOLUME_FILE: volumesFile, PLAYWRIGHT_RAILWAY_OUTAGE_FILE: outageFile, PLAYWRIGHT_RAILWAY_RECOVERY_FILE: recoveryFile,
      PLAYWRIGHT_RAILWAY_REVOKED_TOKEN: revokedToken,
      ...(rehearseRemoval ? { PLAYWRIGHT_APP_REMOVAL: '1' } : {}) }));
    runtime.push(await start('api' + suffix, ['exec', 'tsx', '--import', './apps/api/test/fixtures/spoke-github-jwks.ts',
      '--import', './apps/api/test/fixtures/spoke-successor-worker.ts', 'apps/api/src/index.ts'],
      { ...state, ...recoveryInventory?.env, ...appIdentity?.apiEnv, PORT: String(apiPort), PLATFOLIO_TEST_BUILD_JWK: JSON.stringify(buildReport.jwk),
        PLATFOLIO_TEST_SUCCESSOR_PROOF: successorProof }));
    const web: NodeJS.ProcessEnv = { ...state };
    delete web.PLATFOLIO_DB_URL;
    delete web.PLATFOLIO_DB_SCHEMA;
    delete web.PLATFOLIO_DB_MIGRATE;
    runtime.push(await start('web' + suffix, ['--filter', '@platfolio/web', 'exec', 'astro', 'dev', '--host', '127.0.0.1', '--port', String(sitePort)], web));
    await Promise.all([waitFor(origin(apiPort), '/readyz'), waitFor(origin(sitePort), '/status')]);
  }
  await startRuntime(stateDirectory);
  const handoverOperators = await seedHandoverOperators(origin(identityPort), identityAdmin, identityPassword);
  const pullKey = join(directory, 'disposable-registry-pull.json');
  const recoveryPin = join(directory, 'recovery-pin.txt');
  checkpoint = 'complete the owner browser journey';
  const browser = spawn('pnpm', ['exec', 'playwright', 'test', '--config', 'apps/web/test/playwright.config.ts',
    'private-setup.spec.ts', '--project', 'wide-light', '--output', join(directory, 'browser'),
    ...(ci ? ['--reporter=./apps/web/test/ci-annotations.ts'] : [])], { cwd, stdio: 'inherit', detached: true,
    env: { ...clean, ...appIdentity?.browserEnv, PLAYWRIGHT_PRIVATE_SETUP_FIXTURE: '1', PLAYWRIGHT_BASE_URL: origin(sitePort),
      PLAYWRIGHT_IDENTITY_ORIGIN: origin(identityPort), PLAYWRIGHT_MAILPIT_ORIGIN: origin(mailPort),
      PLATFOLIO_TEST_GITHUB_STATE: githubState, PLAYWRIGHT_MARKETPLACE_HUB: hubOrigin, PLAYWRIGHT_RETAINED_PULL_KEY: pullKey,
      PLAYWRIGHT_HANDOVER_OPERATORS: JSON.stringify({ issuer, operators: handoverOperators }),
      PLAYWRIGHT_RETAINED_REGISTRY_BACKEND: origin(registryPort),
      PLAYWRIGHT_HUB_REGISTRY_BACKEND: origin(hubRegistryBackendPort),
      PLAYWRIGHT_RETAINED_STATE_DIRECTORY: stateDirectory,
      ...(upstream ? { PLAYWRIGHT_UPSTREAM_REGISTRY: JSON.stringify(upstream) } : {}),
      PLAYWRIGHT_RAILWAY_RECOVERY_FILE: recoveryFile, PLAYWRIGHT_RAILWAY_REVOKED_TOKEN: revokedToken,
      PLAYWRIGHT_SUCCESSOR_PROOF: successorProof,
      ...(sharedIdentityOnly ? { PLAYWRIGHT_SHARED_IDENTITY_ONLY: '1' } : {}),
      ...(hubFederationOnly ? { PLAYWRIGHT_HUB_FEDERATION_ONLY: '1' } : {}),
      ...(federationHub && federationTls ? { PLAYWRIGHT_HUB_FEDERATION: JSON.stringify({ ...federationHub, project, config }),
        ...federationTls.browserEnv } : {}),
      ...(rehearseRemoval ? { PLAYWRIGHT_APP_REMOVAL: '1', PLAYWRIGHT_RAILWAY_VOLUME_FILE: volumesFile } : {}),
      ...(wholeSpoke ? { PLAYWRIGHT_RECOVERY_PIN_FILE: recoveryPin } : {}),
      ...(wholeSpoke ? { PLAYWRIGHT_SCHEDULED_WORKSPACE_BACKUP: '1' } : {}),
      PLAYWRIGHT_REGISTRY_MODE: external ? 'existing' : 'included',
      PLAYWRIGHT_SAVED_DISK_FIXTURE: JSON.stringify({ database, installationId: placement.spokeId, teamId: env.PLATFOLIO_LAUNCH_TEAM, volumesFile, outageFile }) } });
  processes.push(browser);
  const result = await new Promise<number | null>((done, reject) => {
    browser.once('exit', done);
    browser.once('error', reject);
    interruption.signal.addEventListener('abort', () => reject(new Error('The local rehearsal was interrupted')), { once: true });
  });
  assert.equal(result, 0, 'The private owner browser rehearsal failed');
  if (sharedIdentityOnly || hubFederationOnly) return;
  checkpoint = 'verify retained artifacts, mail, and Vault recovery';
  assert.equal(interruptPublication, false, 'The browser must exercise a lost hub read-back after publication');
  interruptedRegistry.verify();
  console.log('The interrupted registry copy reused the committed blob and verified the original digest.');
  await starter.verify();
  console.log('The reviewed starter branch contains the pinned Compose and CI files.');
  assert.deepEqual(await hub.ctx.store.listMarketplaceInstallations(placement.hubTeamId), [
    { installationId: placement.spokeId, state: 'disconnected' },
  ]);
  await stopHub();
  const recoveryPullKey = join(directory, 'recovery-pull-key.json');
  if (wholeSpoke) await copyFile(pullKey, recoveryPullKey);
  await verifyRetainedDockerPull(directory, pullKey, origin(gatewayPort));
  console.log('Docker cold-pulled the receipt digest from the spoke with the hub and hub registry offline.');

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
  const github = await bao.readGithubGrant();
  assert.equal(github.version, 2, 'Registration and disconnection must each update the spoke vault once');
  assert.ok(github.grant && 'disconnectedBy' in github.grant);
  const railway = await bao.readGrant();
  assert.equal(railway.version, 3, 'Connect, disconnect, and reconnect must each write once');
  assert.ok(railway.grant && 'kind' in railway.grant, 'The second workspace token remains in the local Vault');
  const vaultLogin = await fetch(origin(vaultPort) + '/v1/auth/approle/login', { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role_id: 'platfolio-launcher', secret_id: workerSecret }),
  });
  assert.equal(vaultLogin.status, 200);
  const vaultCredential = (await vaultLogin.json() as { auth?: { client_token?: string } }).auth?.client_token;
  assert.ok(vaultCredential);
  for (const name of ['github', 'railway']) {
    const retiredGrant = await fetch(origin(vaultPort) + '/v1/customer-launch/data/' + name + '?version=1', {
      headers: { 'x-vault-token': vaultCredential },
    });
    await retiredGrant.body?.cancel();
    assert.equal(retiredGrant.status, 404, 'The original ' + name + ' secret version cannot be read after disconnection');
  }
  await bao.identity.write('inputs', 'restart-fixture', 'production', marker, 0);
  await compose('restart', 'openbao');
  await waitFor(origin(vaultPort), '/v1/sys/health');
  assert.equal(await bao.autoUnseal(), 'configured');
  assert.deepEqual(await bao.identity.read('inputs', 'restart-fixture', 'production'), { version: 1, grant: marker });
  assert.deepEqual(await (await fetch(origin(workerPort) + '/readyz')).json(), { status: 'ready' });
  const connection = await fetch(origin(workerPort) + '/launch', { method: 'POST',
    headers: { authorization: 'Bearer ' + env.PLATFOLIO_LAUNCH_WORKER_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'marketplace-managed-status' }),
  });
  assert.equal(connection.status, 200);
  assert.equal((await connection.json() as { state?: string }).state, 'revoked');
  assert.equal((await fetch(origin(gatewayPort) + '/v2/')).status, 401, 'The spoke gateway requires a scoped credential');
  await compose('stop', 'registry');
  const registryStatus = await fetch(origin(workerPort) + '/launch', { method: 'POST',
    headers: { authorization: 'Bearer ' + env.PLATFOLIO_LAUNCH_WORKER_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'registry-status' }),
  });
  assert.partialDeepStrictEqual(await registryStatus.json(), { status: 'degraded', mode: external ? 'existing' : 'included',
    ...(upstream ? { upstream: { origin: upstream.origin, repository: upstream.repository, digest: upstream.digest } } : {}) });
  console.log('OpenBao auto-unsealed after restart. The spoke worker read the original secret without a hub.');

  checkpoint = 'verify sign-in after removing the alternate callback';
  const authorizationStatus = async (address: string) => {
    const search = new URLSearchParams({ client_id: 'platfolio-web', response_type: 'code', scope: 'openid',
      redirect_uri: address + '/callback', code_challenge_method: 'S256', code_challenge: randomBytes(32).toString('base64url') });
    const result = await fetch(issuer + '/protocol/openid-connect/auth?' + search, { redirect: 'manual' });
    await result.body?.cancel();
    return result.status;
  };
  assert.equal(await authorizationStatus(additionalSite), 200);
  const revised = JSON.parse(await readFile(config, 'utf8'));
  delete revised.services.identity.environment.PLATFOLIO_ADDITIONAL_SITE_ORIGIN;
  await writeFile(config, JSON.stringify(revised), { mode: 0o600 });
  await compose('up', '--no-deps', '--force-recreate', '--wait', 'identity');
  await waitFor(origin(identityPort), '/realms/platfolio');
  assert.equal(await authorizationStatus(additionalSite), 400, 'The removed hostname must fail against the existing realm');
  assert.equal(await authorizationStatus(origin(sitePort)), 200, 'The original callback remains available');
  console.log('The existing Keycloak realm revoked the alternate callback and kept the original site available.');
  if (recoveryInventory) {
    checkpoint = 'restore the whole spoke';
    await rehearseSpokeRecovery({ directory, config, project, workspace: placement.spokeId, workerState: stateDirectory, additionalSite,
      run: (file, args) => run(file, args, interruption.signal), inventory: recoveryInventory,
      runOfflineBrowser: (browserEnv) => run('pnpm', ['exec', 'playwright', 'test', '--config', 'apps/web/test/playwright.config.ts',
        'offline-spoke-restore.spec.ts', '--project', 'wide-light', '--output', join(directory, 'offline-browser')], interruption.signal, browserEnv),
      stopRuntime: () => stopRuntime(runtime),
      startRecovered: (state) => startRuntime(state, '-recovered'),
      async verifyRecovered(state, handoff) {
        await assert.rejects(fetch(hubOrigin + '/readyz'));
        const recovered = customerOpenBao(origin(vaultPort), workerSecret, state);
        assert.deepEqual(await recovered.identity.read('inputs', 'restart-fixture', 'production'), { version: 1, grant: marker });
        await verifyRetainedDockerPull(directory, recoveryPullKey, origin(gatewayPort));
        const probe = await run('pnpm', ['exec', 'playwright', 'test', '--config', 'apps/web/test/playwright.config.ts',
          'spoke-recovery.spec.ts', '--project', 'wide-light', '--output', join(directory, 'recovered-browser')],
          interruption.signal, { PLAYWRIGHT_SPOKE_RECOVERY_FIXTURE: '1', PLAYWRIGHT_BASE_URL: additionalSite,
            PLAYWRIGHT_RECOVERY_PIN_FILE: recoveryPin, ...handoff });
        assert.ok(probe.stdout.includes('1 passed'));
      },
    });
  }
}
try {
  await rehearse();
} catch (error) {
  failed = true;
  if (ci) console.log('::error title=Private workspace Compose rehearsal::Could not ' + checkpoint + '.');
  else console.error(error instanceof Error ? error.message : 'The local rehearsal failed');
} finally {
  try { await closeManagedFederation?.(); }
  catch { failed = true; console.error('Could not close the local managed federation rehearsal'); }
  await stopHub();
  await interruptedRegistry?.stop();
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
