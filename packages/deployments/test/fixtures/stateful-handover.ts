import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { renderProdOverlay, SHARED_IDENTITY_RELEASE } from '@platfolio/manifest';
import type { AppDraft } from '../../../contracts/src/app-draft.ts';
import type { AppCheckpointJob } from '../../../contracts/src/app-checkpoint-journal.ts';
import { artifactImages } from '../../../../apps/control-plane/src/marketplace-artifacts.ts';
import { copyImage, verifyCustomerCopy } from '../../../../scripts/customer-marketplace-retention.ts';
import { appHandoverFiles, handoverSource } from '../../src/handover-package.ts';
import { prepareHandoverIdentity, verifyHandoverIdentity, waitForHandoverIdentity } from './handover-identity.ts';

// The approved recovery-probe source and original schema from Starter Web PR #5.
const sourceCommit = 'd627037c2c09cfa3893c5a2bfd632a80678bfb66';
const execute = promisify(execFile);
const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const dockerEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('COMPOSE_')));
const docker = async (...args: string[]) => (await execute('docker', args, { env: dockerEnv, maxBuffer: 2 ** 21 })).stdout.trim();
const interruption = new AbortController();
const interrupt = () => interruption.abort(new Error('Handover rehearsal interrupted.'));
function runDocker(...args: string[]) {
  // Let an in-progress Docker request settle so its resources can be removed by name.
  interruption.signal.throwIfAborted();
  return docker(...args);
}
const start = ['up', '-d', '--wait', '--wait-timeout', '60', '--no-build'];
type Compose = (...command: string[]) => Promise<string>;
type Probe = { schema: string; recordDigest: string };
type Identity = Awaited<ReturnType<typeof prepareHandoverIdentity>>['source'];

async function fixtureProject(directory: string, project: string, identity: Identity) {
  const password = randomBytes(18).toString('hex');
  const overlay = join(directory, 'compose.rehearsal.json');
  await writeFile(overlay, JSON.stringify({
    services: {
      web: {
        network_mode: 'host',
        environment: { ...identity.environment, HOST: '127.0.0.1', PORT: String(identity.port),
          DATABASE_URL: `postgresql://starter:${password}@127.0.0.1:${identity.databasePort}/starter` },
        healthcheck: { test: ['CMD', 'node', '-e', `fetch('${identity.origin}/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))`],
          interval: '1s', retries: 30 },
      },
      'app-db': {
        image: 'postgres:17.11',
        ports: [{ target: 5432, published: String(identity.databasePort), host_ip: '127.0.0.1' }],
        environment: { POSTGRES_USER: 'starter', POSTGRES_DB: 'starter', POSTGRES_PASSWORD: password },
        volumes: ['app-data:/var/lib/postgresql/data'],
        healthcheck: { test: ['CMD', 'pg_isready', '-h', '127.0.0.1', '-U', 'starter'], interval: '1s', retries: 30 },
      },
    },
    volumes: { 'app-data': {} },
  }), { mode: 0o600 });
  const args = ['compose', '--env-file', '/dev/null', '--project-name', project,
    '-f', join(directory, 'compose.yaml'), '-f', join(directory, 'compose.pinned.yaml'), '-f', overlay];
  const compose: Compose = (...command) => runDocker(...args, ...command);
  return { compose, password, cleanup: () => docker(...args, 'down', '--volumes') };
}

async function probe(origin: string, method: 'GET' | 'POST'): Promise<Probe> {
  const response = await fetch(`${origin}/api/recovery-probe`, { method, signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200, 'Starter Web could not read its recovery record.');
  const evidence = await response.json() as Probe;
  assert.equal(evidence.schema, 'starter-web-1');
  assert.match(evidence.recordDigest, /^[a-f0-9]{64}$/);
  return evidence;
}

async function writeHandover(source: string, destination: string, tag: string, digest: string, data: Probe,
  backupId: string, capturedAt: string, credentials: { identityNames: string[]; privateValues: string[] }) {
  const text = await readFile(join(source, 'compose.yaml'), 'utf8');
  const composeDigest = 'sha256:' + sha256(text);
  const id = randomUUID();
  const app: AppDraft = {
    id, operationId: id, teamId: 'fixture-team', authorId: 'fixture-owner', slug: 'starter-web',
    displayName: 'Starter Web', kind: 'hosted_application', requestDigest: digest, inputDigest: composeDigest,
    createdAt: capturedAt, compose: { filename: 'compose.yaml', text, digest: composeDigest },
  };
  const pin = { kind: 'source' as const, digest, composeDigest, sourceCommit, images: [{ service: 'web', digest }] };
  const expiresAt = new Date(Date.parse(capturedAt) + 86_400_000).toISOString();
  const checkpoint: AppCheckpointJob = {
    teamId: app.teamId, appId: id, environment: 'staging', id: randomUUID(), actorId: app.authorId,
    requestKey: 'handover-rehearsal', requestDigest: sha256(id), deploymentId: id, scopes: ['app-db'],
    createdAt: capturedAt, updatedAt: capturedAt, nextCheckAt: capturedAt, expiresAt, state: 'succeeded', revision: 1,
    result: { projectId: 'handover-source', environmentId: 'source-staging', data, volumes: [{
      scope: 'app-db', serviceId: 'source-database', volumeId: 'source-app-data', volumeInstanceId: 'source-placement',
      mountPath: '/var/lib/postgresql/data', backup: { id: backupId, createdAt: capturedAt, expiresAt },
    }] },
  };
  const bundle = appHandoverFiles({
    app, pin, source: handoverSource(app, pin), projectId: 'handover-source', destination: 'local-compose-handover',
    now: Date.now(), checkpoint, domains: [], recipe: {
      name: 'staging', databases: [{ name: 'app-db', kind: 'postgres' }], buckets: [], domains: [], services: [{
        name: 'web', image: tag, digest, port: 8080, healthPath: '/healthz', replicas: 1, limits: { cpu: 1, memoryMB: 512 },
        env: [], secrets: credentials.identityNames.map((name) => ({ name, source: 'customer-held' })),
        references: [{ variable: 'DATABASE_URL', database: 'app-db' }],
      }],
    },
  });
  const { files } = bundle;
  assert.equal(files['compose.yaml'], text);
  const expectedInputs = ['DATABASE_URL', ...credentials.identityNames].sort().map((name) => `${name}=\n`).join('');
  assert.equal(files['.env.example'], expectedInputs);
  const backup = JSON.parse(files['backup.json']);
  assert.deepEqual(backup.data, data);
  assert.equal(backup.cutoff, capturedAt);
  assert.deepEqual(backup.backups.map((item: { backupId: string }) => item.backupId), [backupId]);
  assert.equal(JSON.parse(files['hosting.json']).destination, 'local-compose-handover');
  for (const [name, bytes] of Object.entries(files)) {
    assert.ok(credentials.privateValues.every((value) => !bytes.includes(value)), 'Keep identity and database credentials outside the handover');
    await writeFile(join(destination, name), bytes, { flag: 'wx', mode: 0o600 });
  }
}

async function rehearse(repository: string) {
  const endpoint = dockerEnv.DOCKER_HOST || await docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}');
  assert.match(endpoint, /^unix:\/\//, 'Use a local Docker socket for the handover rehearsal.');
  const root = await mkdtemp(join(tmpdir(), 'platfolio-stateful-handover-'));
  const source = join(root, 'source');
  const destination = join(root, 'destination');
  const prefix = 'platfolio-handover-' + randomBytes(5).toString('hex');
  const sourceRegistry = prefix + '-source-registry';
  const destinationRegistry = prefix + '-destination-registry';
  const identityName = prefix + '-identity';
  const realms = join(root, 'realms');
  const transfer = '/tmp/handover.dump';
  const cleanup: (() => Promise<unknown>)[] = [];
  console.log('Running local handover rehearsal ' + prefix);
  try {
    await Promise.all([mkdir(source), mkdir(destination)]);
    await execute('git', ['-C', repository, 'archive', '--output', join(root, 'starter.tar'), sourceCommit]);
    await execute('tar', ['-xf', join(root, 'starter.tar'), '-C', source]);
    const identity = await prepareHandoverIdentity(realms);
    await runDocker('run', '-d', '--name', identityName, '-p', `127.0.0.1:${identity.identityPort}:8080`,
      '-v', `${realms}:/opt/keycloak/data/import:ro`, SHARED_IDENTITY_RELEASE.image,
      'start-dev', '--import-realm', `--hostname=${identity.keycloak}`);
    cleanup.push(() => docker('rm', '-f', '-v', identityName));
    async function registry(name: string) {
      await runDocker('run', '-d', '--name', name, '-p', '127.0.0.1::5000', 'registry:3');
      cleanup.push(() => docker('rm', '-f', '-v', name));
      const host = await runDocker('port', name, '5000/tcp');
      return { host, origin: 'http://' + host };
    }
    const sourceRegistryAddress = await registry(sourceRegistry);
    const destinationRegistryAddress = await registry(destinationRegistry);
    const tag = sourceRegistryAddress.host + '/starter-web/web:handover';
    const destinationTag = destinationRegistryAddress.host + '/starter-web/web:handover';
    await runDocker('build', '--build-arg', 'RECOVERY_SCHEMA=1', '--tag', tag, source);
    cleanup.push(() => docker('image', 'rm', tag));
    await runDocker('push', tag);
    const digest = (await runDocker('image', 'inspect', tag, '--format', '{{index .RepoDigests 0}}')).split('@')[1]!;
    assert.match(digest, /^sha256:[a-f0-9]{64}$/);
    const [published] = artifactImages(sourceRegistryAddress, 'starter-web', [tag + '@' + digest]);
    const [retained] = artifactImages(destinationRegistryAddress, 'starter-web', [destinationTag + '@' + digest]);
    assert.ok(published && retained);
    await copyImage(sourceRegistryAddress, destinationRegistryAddress, published, retained);
    await verifyCustomerCopy(destinationRegistryAddress, retained);
    const text = await readFile(join(source, 'compose.yaml'), 'utf8');
    await writeFile(join(source, 'compose.pinned.yaml'), renderProdOverlay(text, {
      web: { image: tag.slice(0, -':handover'.length), tag: 'handover', digest },
    }));
    await waitForHandoverIdentity([identity.source, identity.destination], interruption.signal);
    const origin = await fixtureProject(source, prefix + '-source', identity.source);
    cleanup.push(origin.cleanup);
    await origin.compose(...start, 'app-db');
    await origin.compose(...start, 'web');
    const sourceWeb = await origin.compose('ps', '-q', 'web');
    const sourceStarted = await runDocker('inspect', sourceWeb, '--format', '{{.State.StartedAt}}');
    const saved = await probe(identity.source.origin, 'POST');
    const capturedAt = new Date().toISOString();
    await origin.compose('exec', '-T', 'app-db', 'pg_dump', '-U', 'starter', '-Fc', '-f', transfer, 'starter');
    const sourceDatabase = await origin.compose('ps', '-q', 'app-db');
    const dump = join(root, 'handover.dump');
    await runDocker('cp', sourceDatabase + ':' + transfer, dump);
    const backupId = 'sha256:' + sha256(await readFile(dump));
    const target = await fixtureProject(destination, prefix + '-destination', identity.destination);
    await writeHandover(source, destination, destinationTag, digest, saved, backupId, capturedAt, {
      identityNames: Object.keys(identity.source.environment),
      privateValues: [origin.password, target.password, identity.source.user.password, identity.destination.user.password,
        identity.source.environment.OIDC_CLIENT_SECRET, identity.destination.environment.OIDC_CLIENT_SECRET],
    });
    cleanup.push(target.cleanup);
    const expectedImage = destinationTag + '@' + digest;
    assert.ok((await target.compose('config', '--images')).split('\n').includes(expectedImage));
    await target.compose(...start, 'app-db');
    const targetDatabase = await target.compose('ps', '-q', 'app-db');
    assert.notEqual(targetDatabase, sourceDatabase);
    assert.equal(await target.compose('exec', '-T', 'app-db', 'psql', '-U', 'starter', '-At', '-c',
      "SELECT to_regclass('starter_web_recovery_probe') IS NULL"), 't');
    assert.equal('sha256:' + sha256(await readFile(dump)), backupId);
    await runDocker('cp', dump, targetDatabase + ':' + transfer);
    await target.compose('exec', '-T', 'app-db', 'pg_restore', '-U', 'starter', '--no-owner', '--no-privileges', '--exit-on-error', '-d', 'starter', transfer);
    await runDocker('stop', sourceRegistry);
    await target.compose('pull', 'web');
    await target.compose(...start, 'web');
    assert.equal(await runDocker('inspect', await target.compose('ps', '-q', 'web'), '--format', '{{.Config.Image}}'), expectedImage);
    assert.deepEqual(await probe(identity.destination.origin, 'GET'), saved);
    assert.deepEqual(await probe(identity.source.origin, 'GET'), saved);
    console.log('The destination cold-pulled the same OCI digest from its own registry with the source registry stopped.');
    console.log('Starter Web restored the same saved record in a fresh Compose project and the original app still serves it.');
    interruption.signal.throwIfAborted();
    await verifyHandoverIdentity(identity.source, identity.destination);
    assert.equal(await origin.compose('ps', '-q', 'web'), sourceWeb);
    assert.equal(await runDocker('inspect', sourceWeb, '--format', '{{.State.StartedAt}}'), sourceStarted);
    console.log('Source and restored Starter Web signed in with separate Keycloak clients and isolated sessions.');
  } finally {
    let failedCleanup = false;
    for (const clean of cleanup.reverse()) {
      try { await clean(); } catch { failedCleanup = true; }
    }
    if (failedCleanup) throw new Error('Check cleanup for local rehearsal resources named ' + prefix + ' using ' + root);
    await rm(root, { recursive: true, force: true });
  }
}

const repository = process.argv[2];
if (!repository) throw new Error('Pass the path to a local Starter Web checkout.');
process.on('SIGINT', interrupt);
process.on('SIGTERM', interrupt);
try { await rehearse(repository); }
finally {
  process.off('SIGINT', interrupt);
  process.off('SIGTERM', interrupt);
}
