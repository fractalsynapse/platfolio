import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { parse } from 'yaml';

const [image, identityImage, commit, supportImage] = process.argv.slice(2);
if (!image || !identityImage || !commit || !/^[a-f0-9]{40}$/.test(commit)) {
  throw new Error('Usage: tsx scripts/smoke-spoke-image.ts <api-image> <identity-image> <commit> [support-image]');
}

const project = `platfolio-spoke-image-${randomBytes(6).toString('hex')}`;
const secret = () => randomBytes(32).toString('hex');
const databasePassword = secret();
const owner = randomUUID();
const team = `team-${owner}`;
const workerKey = randomBytes(32).toString('base64url');
const supportKey = randomBytes(32).toString('base64url');
const publisherKey = randomBytes(32).toString('base64url');
const databaseUrl = `postgresql://postgres:${databasePassword}@database:5432/platfolio`;
const site = 'http://127.0.0.1:4321';
const api = 'http://127.0.0.1:8080';
const issuer = 'http://identity:8080/realms/platfolio';
const jwks = `${issuer}/protocol/openid-connect/certs`;
const vaultHost = 'vault.railway.internal';
const vault = `http://${vaultHost}:8200`;
const workerHost = 'worker.railway.internal';
const production = parse(readFileSync(new URL('../compose.yaml', import.meta.url), 'utf8'));
const vaultImage: unknown = production.services.openbao.image;
const workerCommand: unknown = production.services['installation-worker'].command;
assert.equal(typeof workerCommand, 'string');
assert.equal(typeof vaultImage, 'string');

const support = supportImage ? {
  image: supportImage,
  environment: {
    PLATFOLIO_DEPLOY_PROFILE: 'spoke',
    PLATFOLIO_DB_URL: databaseUrl,
    PLATFOLIO_DB_SCHEMA: 'platfolio',
    PLATFOLIO_SUPPORT_PROJECT: JSON.stringify({
      id: 'spoke-smoke', title: 'Spoke smoke', team,
      intakeOrigin: site, hubOrigin: site, hubApiOrigin: api, allowedOrigins: [site],
    }),
    PLATFOLIO_SUPPORT_MODEL_CONTEXT: 'redacted-text',
    PLATFOLIO_SUPPORT_WORKER_KEY: supportKey,
    PLATFOLIO_SUPPORT_PUBLISHER: publisherKey,
    PLATFOLIO_SUPPORT_GITHUB: JSON.stringify({
      appId: 1, installationId: 2, repositoryId: 3, repository: 'platfolio-fixtures/support',
    }),
    PLATFOLIO_SUPPORT_GITHUB_PRIVATE_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
      type: 'pkcs8', format: 'pem',
    }),
  },
} : undefined;

const fixture = JSON.stringify({
  networks: { default: { internal: true } },
  services: {
    database: {
      image: 'postgres:17.11',
      environment: { POSTGRES_DB: 'platfolio', POSTGRES_PASSWORD: databasePassword },
      healthcheck: { test: ['CMD', 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'platfolio'], interval: '1s', timeout: '3s', retries: 30 },
    },
    identity: {
      image: identityImage,
      command: ['start-private', '--http-enabled=true', '--hostname-strict=false'],
      depends_on: { database: { condition: 'service_healthy' } },
      environment: {
        KC_DB: 'postgres', KC_DB_URL_HOST: 'database', KC_DB_URL_DATABASE: 'platfolio', KC_DB_SCHEMA: 'public',
        KC_DB_USERNAME: 'postgres', KC_DB_PASSWORD: databasePassword,
        PLATFOLIO_DEPLOY_PROFILE: 'spoke', PLATFOLIO_SITE_ORIGIN: site,
        PLATFOLIO_INSTALL_OWNER_SUBJECT: owner, PLATFOLIO_INSTALL_OWNER_EMAIL: 'smoke@example.test',
        PLATFOLIO_INSTALL_OWNER_PASSWORD: secret(),
      },
    },
    vault: {
      image: vaultImage,
      command: ['server'],
      networks: { default: { aliases: [vaultHost] } },
      environment: { BAO_LOCAL_CONFIG: JSON.stringify({ disable_mlock: true, api_addr: vault, cluster_addr: `http://${vaultHost}:8201`,
        storage: { raft: { path: '/openbao/file', node_id: 'smoke' } },
        listener: { tcp: { address: '0.0.0.0:8200', tls_disable: true } } }) },
    },
    worker: {
      image,
      user: '0',
      tmpfs: ['/launch-state'],
      command: workerCommand,
      networks: { default: { aliases: [workerHost] } },
      environment: {
        PLATFOLIO_LAUNCH_STATE_DIR: '/launch-state', PLATFOLIO_LAUNCH_TEAM: team, PLATFOLIO_LAUNCH_WORKER_KEY: workerKey,
        PLATFOLIO_OPENBAO_WORKER_SECRET: secret(), PLATFOLIO_OPENBAO_URL: vault,
        PLATFOLIO_RAILWAY_OAUTH_CALLBACK: 'https://smoke-api.example.test/api/v1/railway/callback', RAILWAY_WORKSPACE_ID: 'local-fixture',
      },
    },
    ...(support ? { support } : {}),
    api: {
      image,
      environment: {
        PLATFOLIO_DEPLOY_PROFILE: 'spoke', PLATFOLIO_INSTALLATION_ID: project,
        PLATFOLIO_SITE_ORIGIN: site, PLATFOLIO_ALLOWED_ORIGINS: site, PLATFOLIO_API_ORIGIN: api,
        PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_IDENTITY_JWKS_URI: jwks, PLATFOLIO_IDENTITY_AUDIENCE: 'platfolio-api',
        PLATFOLIO_DB_URL: databaseUrl,
        PLATFOLIO_DB_SCHEMA: 'platfolio', PLATFOLIO_DB_MIGRATE: 'true',
        PLATFOLIO_LAUNCH_WORKER_URL: `http://${workerHost}:8080`, PLATFOLIO_LAUNCH_WORKER_KEY: workerKey,
        PLATFOLIO_LAUNCH_TEAM: team, PLATFOLIO_INSTALL_OWNER_SUBJECT: owner,
      },
    },
  },
});

const composeArgs = ['compose', '--env-file', '/dev/null', '-p', project, '-f', '-'];
function compose(...args: string[]) {
  return execFileSync('docker', [...composeArgs, ...args], { encoding: 'utf8', input: fixture }).trim();
}

async function waitFor(service: string, url: string) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const { status } = spawnSync('docker', [...composeArgs, 'exec', '-T', service, 'node', '-e',
      'fetch(process.argv[1], { signal: AbortSignal.timeout(2000) }).then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))', url],
    { input: fixture, stdio: ['pipe', 'ignore', 'ignore'], timeout: 5000 });
    if (status === 0) return;
    await delay(1000);
  }
  throw new Error(`${service} did not become ready at ${url}`);
}

function checkWorkerPermissions() {
  const probes = [
    { service: 'worker', path: '/launch', body: { action: 'report', body: {} }, key: workerKey, status: 200 },
    { service: 'worker', path: '/launch', body: { action: 'report', body: {} }, key: supportKey, status: 404 },
    { service: 'worker', path: '/configuration', key: workerKey, status: 404 },
    { service: 'support', path: '/configuration', key: supportKey, status: 200 },
    { service: 'support', path: '/configuration', key: workerKey, status: 401 },
    { service: 'support', path: '/configuration', key: publisherKey, status: 401 },
    { service: 'support', path: '/launch', body: {}, key: supportKey, status: 404 },
  ];
  // Send short-lived fixture credentials over stdin so they never appear in the command or in failure diagnostics.
  const apiContainer = compose('ps', '-q', 'api');
  const result = spawnSync('docker', ['exec', '-i', apiContainer, 'node', '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { readFileSync } from 'node:fs';
    for (const { service, path, body, key, status } of JSON.parse(readFileSync(0, 'utf8'))) {
      const response = await fetch('http://' + service + ':8080' + path, {
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(response.status, status, service + path);
      await response.arrayBuffer();
    }
  `], { input: JSON.stringify(probes), encoding: 'utf8', timeout: 30_000 });
  assert.equal(result.status, 0, result.stderr || 'Worker credential probes did not finish');
  console.log('Packaged workers accept only their own credentials and expose separate command surfaces.');
}

try {
  compose('up', '-d', 'database', 'identity', 'vault', 'worker');
  await Promise.all([waitFor('worker', jwks), waitFor('worker', `${api}/readyz`)]);
  compose('up', '-d', 'api');
  await waitFor('api', `${api}/readyz`);
  console.log(compose('exec', '-T', 'api', 'node', 'apps/api/test/fixtures/spoke-image-probes.ts', commit));
  assert.equal(compose('exec', '-T', 'database', 'psql', '-U', 'postgres', '-d', 'platfolio', '-Atc',
    "SELECT to_regclass('platfolio.worker_processing_reports')"), 'platfolio.worker_processing_reports');
  console.log('Packaged API created the worker processing table on fresh PostgreSQL.');
  if (support) {
    compose('up', '-d', 'support');
    await waitFor('api', 'http://support:8080/healthz');
    checkWorkerPermissions();
    for (const service of ['support', 'worker']) {
      const status = compose('exec', '-T', service, 'cat', '/proc/1/status');
      assert.match(status, /^Uid:\s+[1-9]\d*\s+[1-9]\d*/m, service + ' must run unprivileged');
    }
    compose('stop', '-t', '10', 'support', 'worker');
    for (const service of ['support', 'worker']) {
      const container = compose('ps', '-aq', service);
      const exitCode = execFileSync('docker', ['inspect', '--format', '{{.State.ExitCode}}', container], { encoding: 'utf8' }).trim();
      assert.equal(exitCode, '0', service + ' shut down through the worker lifecycle');
    }
    console.log('Both packaged workers ran unprivileged and stopped cleanly on SIGTERM.');
  }
} catch (error) {
  console.error(compose('ps', '-a'));
  console.error(compose('logs', '--no-color', '--tail', '20'));
  throw error;
} finally {
  compose('down', '--volumes', '--remove-orphans');
}
