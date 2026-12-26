import { createHash, generateKeyPairSync, pbkdf2Sync, randomBytes, randomUUID, verify } from 'node:crypto';
import { chmod, chown, mkdir, readFile, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { validateAgainst, type SpecDocument } from '@platfolio/api-contract';
import { installationOwnerHash } from '../../../../apps/identity/src/installation-owner-policy.ts';
import { ownerSetupTrustSchema, runnerDocumentDigest, runnerPublicKey, serverOwnerFingerprint, workspaceBootstrapMount } from '../fleet/server-runner-wire.ts';
import { atomicFile, jsonFile, password, type ServerConfig } from './config.ts';
import { docker, execute } from './preflight.ts';
import type { Model } from './http.ts';
import { verifyWorkspaceAttestation, type WorkspaceAttestation } from './workspace-provenance.ts';

export const serviceNames = ['api', 'site', 'identity', 'worker'] as const;
export const nonVaultWorkspaceServices = [...serviceNames, 'database', 'registry-storage'] as const;
export const volumeNames = ['database', 'vault', 'registry', 'worker'] as const;
type Job = Model['ServerRunnerJob'];
type Installer = Model['ServerSpokeInstaller'];
export type Bundle = { format: 1; release: string; profileDigest: string; pin: Model['Pin']; marketplaceArtifactOrigin?: string;
  images: Record<'api' | 'site' | 'identity' | 'database' | 'openbao' | 'registry', string> };
type Secrets = { owner: string; database: string; worker: string; vault: string; session: string; setup: string; verifier: string; salt: string; fleetSigningKey: string };

const imagePattern = /^(?:[a-z0-9.-]+(?::[0-9]+)?\/)?[a-z0-9_.\/-]+@sha256:[0-9a-f]{64}$/;
const imageKeys = ['api', 'site', 'identity', 'database', 'openbao', 'registry'] as const;

export function validWorkspaceArtifactOrigin(origin: unknown): boolean {
  if (origin === undefined) return true;
  const url = typeof origin === 'string' ? URL.parse(origin) : null;
  return url?.protocol === 'https:' && url.origin === origin;
}

export async function fetchSpokeBundle(installer: Installer, config: ServerConfig, contract: SpecDocument): Promise<Bundle> {
  const target = new URL(installer.artifact);
  if (target.protocol !== 'https:' || target.username || target.password || target.search || target.hash) throw new Error('Invalid release address');
  const response = await fetch(target, { redirect: 'error', signal: AbortSignal.timeout(30_000) });
  if (!response.ok || !response.body) throw new Error('Installer artifact is unavailable');
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    if ((size += part.value.length) > 256 * 1024) {
      await reader.cancel();
      throw new Error('Installer artifact exceeds its size limit');
    }
    chunks.push(part.value);
  }
  const bytes = Buffer.concat(chunks);
  if ('sha256:' + createHash('sha256').update(bytes).digest('hex') !== installer.installerDigest) throw new Error('Installer digest mismatch');
  const envelope = JSON.parse(bytes.toString('utf8')) as Partial<WorkspaceAttestation> & { signature?: string };
  if (typeof envelope.payload !== 'string') throw new Error('Installer payload is missing');
  const payload = Buffer.from(envelope.payload, 'base64url');
  if (installer.provenance) {
    if (installer.provenance.kind !== 'github_actions_attestation' || !envelope.attestation ||
        envelope.signature || envelope.sourceRef !== installer.provenance.sourceRef || !installer.pin.sourceCommit) {
      throw new Error('Installer attestation does not match the reviewed release');
    }
    await verifyWorkspaceAttestation(payload, envelope.attestation, envelope.sourceRef, installer.pin.sourceCommit,
      config.api, undefined, '/usr/share/platfolio-server-runner/workspace-trusted-root.jsonl');
  } else if (typeof envelope.signature !== 'string' || envelope.attestation ||
      !verify(null, payload, runnerPublicKey(config.releaseKey), Buffer.from(envelope.signature, 'base64url'))) {
    throw new Error('Installer publisher signature mismatch');
  }
  const bundle = JSON.parse(payload.toString('utf8')) as Bundle;
  if (bundle.format !== 1 || bundle.release !== installer.packageReleaseId || bundle.profileDigest !== installer.profileDigest ||
      !validWorkspaceArtifactOrigin(bundle.marketplaceArtifactOrigin) ||
      !validateAgainst(contract, { $ref: '#/components/schemas/Pin' }, bundle.pin).ok || bundle.pin.digest !== installer.pin.digest ||
      bundle.pin.recipeDigest !== installer.pin.recipeDigest || bundle.pin.releaseId !== installer.pin.releaseId ||
      bundle.pin.sourceCommit !== installer.pin.sourceCommit ||
      !imageKeys.every(service => imagePattern.test(bundle.images?.[service])) || Object.keys(bundle.images).length !== imageKeys.length) {
    throw new Error('Installer does not match the reviewed release and locked profile');
  }
  for (const service of ['api', 'site', 'identity'] as const) {
    const expected = installer.pin.images?.find(item => item.service === service || item.service === service + '-staging');
    if (!expected || !bundle.images[service].endsWith('@' + expected.digest) ||
        expected.repository && bundle.images[service].split('@')[0] !== expected.repository) {
      throw new Error('Installer image does not match the reviewed pin');
    }
  }
  return bundle;
}

export async function localSpokeSecrets(directory: string, allowCreate: boolean): Promise<Secrets> {
  const path = join(directory, 'secrets.json');
  const newFleetKey = () => generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url');
  try {
    const saved = JSON.parse(await readFile(path, 'utf8')) as Secrets;
    if (!saved.fleetSigningKey) {
      saved.fleetSigningKey = newFleetKey();
      await jsonFile(path, saved);
    }
    return saved;
  } catch (error) {
    if (!allowCreate || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const ownerPassword = password();
  const salt = randomBytes(installationOwnerHash.saltBytes);
  const record = { owner: randomUUID(), database: password(), worker: password(), vault: password(), session: randomBytes(32).toString('hex'),
    setup: password(), verifier: pbkdf2Sync(ownerPassword, salt, installationOwnerHash.iterations, installationOwnerHash.bits / 8, 'sha256').toString('base64'),
    salt: salt.toString('base64'), fleetSigningKey: newFleetKey() };
  await atomicFile(join(directory, 'first-login'), ownerPassword + '\n');
  await jsonFile(path, record);
  return record;
}

export const workspaceBootstrapDirectory = 'bootstrap-disclosure';
type AdminBootstrap = { verifier: string; salt: string; password?: string };

async function readOptional(file: string) {
  return readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
}

async function apiReadable(file: string) {
  // The workspace API image runs as UID and GID 1000. The host placement directory remains root-only.
  await chown(file, -1, 1000);
  await chmod(file, 0o640);
}

export async function prepareWorkspaceBootstrap(directory: string, secrets: Secrets) {
  const root = join(directory, workspaceBootstrapDirectory);
  await mkdir(root, { recursive: true, mode: 0o750 });
  await chown(root, -1, 1000);
  await chmod(root, 0o750);
  const owner = join(root, 'owner');
  const previous = join(directory, 'first-login');
  const initial = (await readOptional(previous))?.trim();
  if (initial) {
    const value = pbkdf2Sync(initial, Buffer.from(secrets.salt, 'base64'), installationOwnerHash.iterations,
      installationOwnerHash.bits / 8, 'sha256').toString('base64');
    if (value !== secrets.verifier) throw new Error('The workspace bootstrap file does not match its original owner');
    await rename(previous, owner);
  }
  await apiReadable(owner).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  const file = join(root, 'identity_admin');
  const saved = await readOptional(file);
  const admin = saved ? JSON.parse(saved) as AdminBootstrap : await (async () => {
    const initial = password();
    const salt = randomBytes(installationOwnerHash.saltBytes);
    const verifier = pbkdf2Sync(initial, salt, installationOwnerHash.iterations,
      installationOwnerHash.bits / 8, 'sha256').toString('base64');
    const record = { verifier, salt: salt.toString('base64'), password: initial };
    await jsonFile(file, record);
    return record;
  })();
  await apiReadable(file);
  return { verifier: admin.verifier, salt: admin.salt };
}

export async function retireWorkspaceBootstrap(directory: string, state: Model['SpokeBootstrapAccess']) {
  const root = join(directory, workspaceBootstrapDirectory);
  if (state.owner === 'complete') {
    await unlink(join(root, 'owner')).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
  if (state.identity_admin === 'complete' || state.identity_admin === 'unmanaged') {
    const file = join(root, 'identity_admin');
    const saved = await readOptional(file);
    if (!saved) return;
    const { password, verifier, salt } = JSON.parse(saved) as AdminBootstrap;
    if (password) {
      await jsonFile(file, { verifier, salt });
      await apiReadable(file);
    }
  }
}

export function serverCompose(bundle: Bundle, job: Job, settings: ServerConfig, secrets: Secrets,
    admin?: { verifier: string; salt: string }) {
  const origins = job.reviewed.origins;
  const issuer = origins.identity + '/realms/platfolio';
  const db = 'postgresql://postgres:' + secrets.database + '@database:5432/platfolio';
  const { images } = bundle;
  const ownerSetup = ownerSetupTrustSchema.parse({ issuerKey: settings.jobKey,
    hubSite: settings.hub, hubApi: settings.api, teamId: job.scope.teamId, spokeId: job.spokeId,
    runnerId: job.runnerId, placementId: job.reviewed.placement.placementId,
    bindingRevision: job.reviewed.bindingRevision, site: origins.site, api: origins.api, identity: origins.identity,
    owner: serverOwnerFingerprint(settings.ownerEmail) });
  const ownerSetupEnv = { PLATFOLIO_SERVER_OWNER_SETUP: JSON.stringify(ownerSetup) };
  const selection = { PLATFOLIO_DEPLOY_PROFILE: 'spoke', PLATFOLIO_INSTALLATION_ID: job.spokeId,
    PLATFOLIO_INTEGRATION_MARKETPLACE: 'on', ...(bundle.pin.sourceTag ? { PLATFOLIO_RELEASE_TAG: bundle.pin.sourceTag } : {}) };
  const releasePublishing = bundle.marketplaceArtifactOrigin
    ? { PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN: bundle.marketplaceArtifactOrigin } : {};
  const privateWorker = 'worker.railway.internal';
  const privateVault = 'vault.railway.internal';
  const privateRegistry = 'registry-storage.railway.internal';
  const health = (path: string, port: number) => ({
    test: ['CMD', 'node', '-e', 'fetch("http://127.0.0.1:' + port + path + '").then(r=>process.exit(r.ok?0:1),()=>process.exit(1))'],
    interval: '8s', timeout: '5s', retries: 30, start_period: '12s',
  });
  return {
    services: {
      database: { image: images.database, restart: 'unless-stopped', volumes: ['database:/var/lib/postgresql/data'],
        environment: { POSTGRES_DB: 'platfolio', POSTGRES_PASSWORD: secrets.database, PGDATA: '/var/lib/postgresql/data/pgdata' },
        healthcheck: { test: ['CMD', 'pg_isready', '-U', 'postgres', '-d', 'platfolio'], interval: '4s', timeout: '4s', retries: 30 } },
      vault: { image: images.openbao, command: ['server'], restart: 'unless-stopped',
        volumes: ['vault:/openbao/file'], networks: { default: { aliases: [privateVault] } },
        environment: { BAO_LOCAL_CONFIG: JSON.stringify({ disable_mlock: true, api_addr: 'http://' + privateVault + ':8200',
          cluster_addr: 'http://' + privateVault + ':8201', storage: { raft: { path: '/openbao/file', node_id: job.spokeId } },
          listener: { tcp: { address: '0.0.0.0:8200', tls_disable: true } } }) } },
      'registry-storage': { image: images.registry, restart: 'unless-stopped', volumes: ['registry:/var/lib/registry'],
        networks: { default: { aliases: [privateRegistry] } }, environment: { REGISTRY_HTTP_RELATIVEURLS: 'true' } },
      identity: { image: images.identity, entrypoint: ['/opt/keycloak/bin/platfolio-entrypoint.sh'], command: ['start-private'],
        restart: 'unless-stopped', ports: ['127.0.0.1::8080'], depends_on: { database: { condition: 'service_healthy' } },
        environment: { ...selection, ...ownerSetupEnv, PLATFOLIO_SITE_ORIGIN: origins.site, KC_HOSTNAME: origins.identity, KC_PROXY_HEADERS: 'xforwarded',
          KC_HTTP_ENABLED: 'true', KC_HOSTNAME_STRICT: 'true', KC_DB: 'postgres', KC_DB_URL_HOST: 'database', KC_DB_URL_DATABASE: 'platfolio',
          KC_DB_SCHEMA: 'public', KC_DB_USERNAME: 'postgres', KC_DB_PASSWORD: secrets.database,
          PLATFOLIO_INSTALL_OWNER_EMAIL: settings.ownerEmail, PLATFOLIO_INSTALL_OWNER_SUBJECT: secrets.owner,
          PLATFOLIO_INSTALL_OWNER_VERIFIER: secrets.verifier, PLATFOLIO_INSTALL_OWNER_SALT: secrets.salt, PLATFOLIO_PRIVATE_SETUP_KEY: secrets.setup,
          ...(admin ? { PLATFOLIO_IDENTITY_ADMIN_VERIFIER: admin.verifier, PLATFOLIO_IDENTITY_ADMIN_SALT: admin.salt } : {}) } },
      worker: { image: images.api, restart: 'unless-stopped', user: '0', ports: ['127.0.0.1::8081'], volumes: ['worker:/launch-state'],
        networks: { default: { aliases: [privateWorker] } }, command: ['sh', '/app/apps/installation-worker/start.sh'],
        environment: { ...selection, ...releasePublishing, HOST: '::', PORT: '8080', PLATFOLIO_LAUNCH_STATE_DIR: '/launch-state',
          PLATFOLIO_LAUNCH_TEAM: 'team-' + secrets.owner, PLATFOLIO_LAUNCH_WORKER_KEY: secrets.worker,
          PLATFOLIO_OPENBAO_WORKER_SECRET: secrets.vault, PLATFOLIO_OPENBAO_URL: 'http://' + privateVault + ':8200',
          PLATFOLIO_RAILWAY_OAUTH_CALLBACK: origins.api + '/api/v1/railway/callback',
          PLATFOLIO_INTERNAL_API_ORIGIN: 'http://api:8080',
          PLATFOLIO_RETAINED_REGISTRY: 'http://' + privateRegistry + ':5000', PLATFOLIO_SPOKE_REGISTRY_ORIGIN: origins.registry,
          PLATFOLIO_REGISTRY_ORIGIN: settings.api, PLATFOLIO_MARKETPLACE_PAIRING_SITE: settings.hub,
          PLATFOLIO_MARKETPLACE_PAIRING_NAME: new URL(origins.site).hostname.split('.')[0]! } },
      api: { image: images.api, restart: 'unless-stopped', ports: ['127.0.0.1::8080'], healthcheck: health('/readyz', 8080),
        ...(admin ? { volumes: ['./' + workspaceBootstrapDirectory + ':' + workspaceBootstrapMount + ':ro'] } : {}),
        depends_on: { database: { condition: 'service_healthy' } },
        environment: { ...selection, ...ownerSetupEnv, ...releasePublishing, HOST: '0.0.0.0', PLATFOLIO_SITE_ORIGIN: origins.site, PLATFOLIO_API_ORIGIN: origins.api,
          PLATFOLIO_ALLOWED_ORIGINS: origins.site, PLATFOLIO_DB_URL: db, PLATFOLIO_DB_SCHEMA: 'platfolio', PLATFOLIO_DB_MIGRATE: 'true',
          PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_IDENTITY_JWKS_URI: 'http://identity:8080/realms/platfolio/protocol/openid-connect/certs',
          PLATFOLIO_SERVER_RUNNER_SIGNING_KEY: secrets.fleetSigningKey,
          PLATFOLIO_IDENTITY_AUDIENCE: 'platfolio-api', PLATFOLIO_INSTALL_OWNER_SUBJECT: secrets.owner,
          PLATFOLIO_LAUNCH_TEAM: 'team-' + secrets.owner, PLATFOLIO_LAUNCH_WORKER_KEY: secrets.worker,
          PLATFOLIO_LAUNCH_WORKER_URL: 'http://' + privateWorker + ':8080', PLATFOLIO_PRIVATE_SETUP_KEY: secrets.setup,
          PLATFOLIO_WEB_SESSION_KEY: secrets.session, PLATFOLIO_INTERNAL_IDENTITY_ORIGIN: 'http://identity:8080' } },
      site: { image: images.site, restart: 'unless-stopped', ports: ['127.0.0.1::4321'], healthcheck: health('/status', 4321),
        environment: { ...selection, ...ownerSetupEnv, HOST: '0.0.0.0', PORT: '4321', PLATFOLIO_SITE_ORIGIN: origins.site, PLATFOLIO_URL: origins.api,
          PLATFOLIO_IDENTITY_ISSUER: issuer, PLATFOLIO_INTERNAL_IDENTITY_ORIGIN: 'http://identity:8080',
          PLATFOLIO_INTERNAL_API_ORIGIN: 'http://api:8080', PLATFOLIO_WEB_SESSION_KEY: secrets.session } },
    }, volumes: Object.fromEntries(volumeNames.map(name => [name, {}])),
  };
}

export function composeCommand(directory: string, project: string, args: string[], signal?: AbortSignal) {
  return execute(docker, ['compose', '--env-file', '/dev/null', '-p', project, '-f', join(directory, 'compose.json'), ...args],
    { timeout: 300_000, maxBuffer: 16384, ...(signal ? { signal } : {}) }).then(reply => reply.stdout.trim());
}

export function applyWorkspaceCompose(directory: string, project: string, retainVault: boolean, signal: AbortSignal) {
  return composeCommand(directory, project, ['up', '-d', '--pull', 'missing', '--quiet-pull', '--no-build',
    '--wait', '--wait-timeout', '240', ...(retainVault ? ['--no-deps', ...nonVaultWorkspaceServices] : [])], signal);
}

export async function workspaceVaultRun(directory: string, project: string, signal: AbortSignal) {
  const containerId = await composeCommand(directory, project, ['ps', '-q', 'vault'], signal);
  if (!/^[a-f0-9]{12,64}$/.test(containerId)) throw new Error('The workspace Vault container is unavailable');
  const result = await execute(docker, ['inspect', '--type=container', '--format={{.State.Running}}|{{.State.StartedAt}}', containerId],
    { timeout: 5000, signal });
  const [running, startedAt] = result.stdout.trim().split('|');
  if (running !== 'true' || !startedAt || !Number.isFinite(Date.parse(startedAt))) throw new Error('The workspace Vault is not running');
  return containerId + ':' + startedAt;
}

export function projectName(placement: string) {
  return 'pf-' + runnerDocumentDigest(placement).slice(7, 39);
}
