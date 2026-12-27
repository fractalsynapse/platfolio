import { appProviderScope, r2Grant, type AppProviderScope } from '../../../contracts/src/app-provider-integrations.ts';
import { privateIntegrationNpmGrant } from '../../../contracts/src/private-integration-npm.ts';
import { cloudflareGrant, type CloudflareGrant, type CloudflareTarget } from '../../../contracts/src/cloudflare-domain-integration.ts';
import type { PendingMarketplacePairing } from './spoke-marketplace-pairing.ts';
import { constants, createDecipheriv, createHash, createPublicKey, generateKeyPairSync, randomBytes, privateDecrypt, publicEncrypt } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { RailwayWorkspaceGrant } from './customer-railway-workspace-token.ts';
import type { GithubGrantRecord } from './customer-github-connection.ts';
import type { ServiceRelayKeyPair } from '../../../contracts/src/service-relay-crypto.ts';
import type { createServiceBindingSigningKey } from '../../../contracts/src/service-binding-peer.ts';

import { sharedCredentialProvisionerInput } from '../../../contracts/src/deployment-dependency.ts';

interface Recovery { shares: string[]; bootstrap: string }
export interface RailwayGrant { access: string; refresh: string; expires: number }
export type RailwayGrantRecord = RailwayGrant | RailwayWorkspaceGrant | { disconnectedBy: string };
export interface RailwayOAuthClient { id: string; callback: string; managementUrl: string; managementToken: string }
export interface MarketplaceGrant { hub: string; installationId: string; credential: string; claimed: boolean; revokedBy?: string; reauthorizationId?: string;
  independentPlacement?: string; serviceRelayKey?: ServiceRelayKeyPair; serviceBindingSigningKey?: ReturnType<typeof createServiceBindingSigningKey> }
type BaoState = 'unreachable' | 'uninitialized' | 'sealed' | 'setup-required' | 'ready';
interface SealStatus { type: string; sealed: boolean; migration: boolean }
const policy = 'platfolio-launcher';
const recoveryRole = 'platfolio-owner-recovery';
const recoveryAttempt = 'sys/generate-root-token/attempt';
const recoveryUpdate = 'sys/generate-root-token/update';
const recoveryPolicy = `path "${recoveryAttempt}" { capabilities = ["create", "read", "update", "delete", "sudo"] }\n` +
  `path "${recoveryUpdate}" { capabilities = ["update", "sudo"] }`;
const path = 'customer-launch/data/railway';
const marketplacePath = 'customer-launch/data/marketplace';
const marketplacePairingPath = marketplacePath + '-pairing';
const clientPath = 'customer-launch/data/railway-client';
const githubPath = 'customer-launch/data/github';
const registryPath = 'customer-launch/data/registry-upstream';
const appSecretPath = 'customer-launch/data/app-secrets/';
const identityPath = 'customer-launch/data/identity/';
const integrationNpmPath = 'customer-launch/data/integrations/npm/';
const cloudflareGrantPath = 'customer-launch/data/integrations/cloudflare/';
const r2Path = 'customer-launch/data/integrations/r2/';
const dependencyPlacementPath = 'customer-launch/data/deployment-dependencies/';
const dependencyAuthorityPath = 'customer-launch/data/integrations/deployment-dependencies/';
const workerPolicy = [path, marketplacePath, marketplacePairingPath, clientPath, githubPath, registryPath, appSecretPath + '*'].map((entry) =>
  `path "${entry}" { capabilities = ["create", "read", "update"] }`).concat([
  `path "${identityPath}providers/*" { capabilities = ["create", "read"] }`,
  `path "${identityPath}consumers/*" { capabilities = ["read"] }`,
  `path "${identityPath}inputs/*" { capabilities = ["create", "read"] }`,
  `path "${identityPath}state/*" { capabilities = ["create", "read", "update"] }`,
  `path "${identityPath}clients/*" { capabilities = ["create", "read", "update"] }`,
  'path "customer-launch/metadata/identity/clients/*" { capabilities = ["delete"] }',
  `path "${cloudflareGrantPath}*" { capabilities = ["read"] }`,
  `path "${integrationNpmPath}*" { capabilities = ["read"] }`,
  `path "${r2Path}*" { capabilities = ["read"] }`,
  `path "${dependencyPlacementPath}*" { capabilities = ["create", "read", "update"] }`,
  `path "${dependencyAuthorityPath}*" { capabilities = ["read"] }`,
]).join('\n');
const settings = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' };

type AppSecretAddress = { appId: string; environment: string; name: string };
type DependencyAddress = { appId: string; environment: string; id: string };
type DependencyAuthority = { providerId: string; serviceId: string; contractVersion: string; approvalId: string;
  local?: { publicationId: string } | undefined };
const dependencyKey = (value: readonly string[]) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
type VaultAppSecret = { services: readonly string[]; value: string };
const appSecretKey = ({ appId, environment, name }: AppSecretAddress) =>
  appSecretPath + createHash('sha256').update(JSON.stringify([appId, environment, name])).digest('hex');

function closedOpenBaoConnection(error: unknown) {
  const cause = error instanceof Error ? error.cause : undefined;
  return !!cause && typeof cause === 'object' && 'code' in cause &&
    (cause.code === 'ECONNRESET' || cause.code === 'UND_ERR_SOCKET' || cause.code === 'EPIPE');
}

function privateOpenBaoRequest(origin: string, fetchImpl: typeof fetch = fetch) {
  const url = new URL(origin);
  if (!['http:', 'https:'].includes(url.protocol) || !/^[a-z0-9-]+\.railway\.internal$|^127\.0\.0\.1$/.test(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Use the private OpenBao origin');
  return async function request<T>(path: string, body?: object, credential?: string, method = body ? 'POST' : 'GET') {
    const address = new URL('/v1/' + path, url);
    async function send() {
      const response = await fetchImpl(address, {
        // A fresh Raft store waits for leader election before returning the only copy of the recovery material.
        method, redirect: 'error', signal: AbortSignal.timeout(path === 'sys/init' ? 30_000 : 8_000),
        headers: { ...(credential ? { 'x-vault-token': credential } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await response.json().catch((error: unknown) => {
        if (closedOpenBaoConnection(error)) throw error;
      }) as T | undefined;
      return { ok: response.ok, status: response.status, data };
    }
    try { return await send(); }
    catch (error) {
      // A pooled socket can close between requests. Repeat only a read, since a write may have committed.
      if (method === 'GET' && closedOpenBaoConnection(error)) return send();
      throw error;
    }
  };
}

function recoverySecret(first: string, second: string) {
  return createHash('sha256').update('platfolio-openbao-owner-recovery\0').update([first, second].sort().join('\0')).digest('base64url');
}

async function ownerRecoveryToken(request: ReturnType<typeof privateOpenBaoRequest>, first: string, second: string) {
  const login = await request<{ auth?: { client_token?: string } }>('auth/approle/login', {
    role_id: recoveryRole, secret_id: recoverySecret(first, second),
  });
  const ownerToken = login.data?.auth?.client_token;
  if (!login.ok || !ownerToken) throw new Error('OpenBao did not accept owner recovery. Use the recovery file for this workspace.');
  return ownerToken;
}

export function customerOpenBao(origin: string, secretId: string, directory: string, fetchImpl: typeof fetch = fetch) {
  const request = privateOpenBaoRequest(origin, fetchImpl);
  const keys = generateKeyPairSync('rsa', { modulusLength: 3072 });
  const publicKey = keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const openEnvelope = (value: string) => privateDecrypt({ key: keys.privateKey, ...settings }, Buffer.from(value, 'base64')).toString();
  const receipt = join(directory, 'encrypted-recovery.json');
  let changing = false;

  function readRecoveryFile() {
    if (!existsSync(receipt)) return;
    return JSON.parse(readFileSync(receipt, 'utf8')) as { ownerKey: string; recovery: string };
  }

  function decryptHandoff(purpose: string, envelope: string) {
    const [version, wrapped, nonce, ciphertext, extra] = envelope.split('.');
    if (version !== 'v1' || !wrapped || !nonce || !ciphertext || extra !== undefined) throw new Error('Invalid encrypted handoff');
    const key = privateDecrypt({ key: keys.privateKey, ...settings }, Buffer.from(wrapped, 'base64'));
    const iv = Buffer.from(nonce, 'base64');
    const payload = Buffer.from(ciphertext, 'base64');
    if (key.length !== 32 || iv.length !== 12 || payload.length <= 16) throw new Error('Invalid encrypted handoff');
    const decrypt = createDecipheriv('aes-256-gcm', key, iv);
    decrypt.setAAD(Buffer.from(purpose));
    decrypt.setAuthTag(payload.subarray(-16));
    return Buffer.concat([decrypt.update(payload.subarray(0, -16)), decrypt.final()]).toString('utf8');
  }

  async function health() {
    return (await request<{ initialized: boolean; sealed: boolean }>('sys/health')).data;
  }

  async function sealStatus(): Promise<SealStatus> {
    const { ok, data } = await request<SealStatus>('sys/seal-status');
    if (!ok || !data || typeof data.type !== 'string' ||
        typeof data.sealed !== 'boolean' || typeof data.migration !== 'boolean') throw new Error('Cannot read the OpenBao seal configuration');
    return data;
  }

  async function autoUnseal(): Promise<'configured' | 'migration-required' | undefined> {
    const seal = await sealStatus();
    if (seal.type === 'static') return seal.migration ? 'migration-required' : 'configured';
  }
  async function waitForActiveStorage() {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const response = await request<{ initialized: boolean; sealed: boolean; standby: boolean }>('sys/health');
      if (response.status === 200 && response.data?.initialized && response.data.sealed === false && response.data.standby === false) return;
      await delay(250);
    }
    throw new Error('OpenBao storage is not ready. Wait for an active server and try again');
  }
  function workerLogin() {
    return request<{ auth?: { client_token?: string } }>('auth/approle/login', { role_id: policy, secret_id: secretId });
  }
  async function serviceToken() {
    const reply = await workerLogin();
    return reply.ok ? reply.data?.auth?.client_token : undefined;
  }
  async function workerPolicyReady(token: string) {
    // The reserved path holds no data. A 404 proves the worker may read this part of the mount.
    const reply = await request(identityPath + 'inputs/_policy_check/staging', undefined, token);
    if (reply.status === 403) return false;
    if (reply.status !== 404) throw new Error('OpenBao did not return an empty policy check path');
    const registry = await request(registryPath, undefined, token);
    if (registry.status !== 200 && registry.status !== 403 && registry.status !== 404) throw new Error('OpenBao did not verify registry policy');
    return registry.status !== 403;
  }

  async function appSecretPolicyReady(token: string) {
    const reply = await request(appSecretPath + '_policy_check', undefined, token);
    if (reply.status === 403) return false;
    if (reply.status !== 404) throw new Error('OpenBao did not verify the app secret policy');
    return true;
  }

  async function dependencyPolicyReady(token: string) {
    for (const path of [dependencyPlacementPath, dependencyAuthorityPath]) {
      const reply = await request(path + '_policy_check', undefined, token);
      if (reply.status === 403) return false;
      if (reply.status !== 404) throw new Error('OpenBao did not verify the deployment dependency policy');
    }
    return true;
  }

  async function workerAccess(): Promise<{ state: BaoState; token?: string }> {
    try {
      const state = await health();
      if (!state || typeof state.initialized !== 'boolean' || typeof state.sealed !== 'boolean') return { state: 'unreachable' };
      if (!state.initialized) return { state: 'uninitialized' };
      if (state.sealed) return { state: 'sealed' };
      const login = await workerLogin();
      const token = login.ok && login.data?.auth?.client_token;
      if (token) return { state: 'ready', token };
      return { state: [400, 403, 404].includes(login.status) ? 'setup-required' : 'unreachable' };
    } catch { return { state: 'unreachable' }; }
  }

  async function status(): Promise<BaoState> {
    return (await workerAccess()).state;
  }

  async function fleetPostgresPolicy(): Promise<BaoState | 'stale'> {
    const { state, token } = await workerAccess();
    if (!token) return state;
    try {
      const probe = dependencyPlacementPath + '_policy_check/' + randomBytes(24).toString('hex');
      const read = await request(probe, undefined, token);
      if (read.status === 403) return 'stale';
      if (read.status !== 404) return 'unreachable';
      // A fresh reserved path has version zero. OpenBao must reject this CAS before storing any data.
      const create = await request<{ errors?: string[] }>(probe, { options: { cas: 1 }, data: {} }, token);
      if (create.status === 403) return 'stale';
      return create.status === 400 &&
        create.data?.errors?.includes('check-and-set parameter did not match the current version') ? 'ready' : 'unreachable';
    } catch { return 'unreachable'; }
  }

  async function initialize(ownerKey: string) {
    const owner = createPublicKey({ key: Buffer.from(ownerKey, 'base64'), format: 'der', type: 'spki' });
    if (owner.asymmetricKeyType !== 'rsa' || owner.asymmetricKeyDetails?.modulusLength !== 3072 || changing) throw new Error('Invalid recovery key');
    const document = readRecoveryFile();
    if (document) {
      if (document.ownerKey !== ownerKey) throw new Error('Use the original recovery key file');
      return document.recovery;
    }
    changing = true;
    try {
      const seal = await sealStatus();
      const auto = seal.type === 'static';
      const options = auto ? { recovery_shares: 3, recovery_threshold: 2 } : { secret_shares: 3, secret_threshold: 2 };
      const reply = await request<{ keys_base64?: string[]; recovery_keys_base64?: string[]; root_token?: string }>('sys/init', options, undefined, 'PUT');
      const shares = auto ? reply.data?.recovery_keys_base64 : reply.data?.keys_base64;
      if (!reply.ok || shares?.length !== 3 || !reply.data?.root_token) throw new Error('OpenBao initialization did not complete');
      const data: Recovery = { shares, bootstrap: reply.data.root_token };
      const recovery = publicEncrypt({ key: owner, ...settings }, Buffer.from(JSON.stringify(data))).toString('base64');
      writeFileSync(receipt + '.tmp', JSON.stringify({ ownerKey, recovery }), { mode: 0o600 });
      renameSync(receipt + '.tmp', receipt);
      return recovery;
    } finally { changing = false; }
  }

  async function configure(root: string, shares: readonly [string, string, string]) {
    const mounts = await request<Record<string, unknown>>('sys/mounts', undefined, root);
    if (!mounts.ok) throw new Error('OpenBao rejected bootstrap');
    const auth = await request<Record<string, unknown>>('sys/auth', undefined, root);
    if (!auth.ok) throw new Error('OpenBao rejected bootstrap');
    const put = async (path: string, body: object) => {
      if (!(await request(path, body, root)).ok) throw new Error('OpenBao rejected the worker policy');
    };
    if (!mounts.data?.['customer-launch/']) await put('sys/mounts/customer-launch', { type: 'kv', options: { version: '2' } });
    for (const provider of ['railway', 'github']) await put('customer-launch/metadata/' + provider, { max_versions: 1 });
    if (!auth.data?.['approle/']) await put('sys/auth/approle', { type: 'approle' });
    // Configure owner recovery before enabling the worker or revoking the initial administrator.
    await put('sys/policies/acl/' + recoveryRole, { policy: recoveryPolicy });
    await put('auth/approle/role/' + recoveryRole, { token_policies: [recoveryRole], token_no_default_policy: true, token_type: 'batch', token_ttl: '5m' });
    await put('auth/approle/role/' + recoveryRole + '/role-id', { role_id: recoveryRole });
    const [first, second, third] = shares;
    for (const [left, right] of [[first, second], [first, third], [second, third]] as const) {
      const secret = { secret_id: recoverySecret(left, right) };
      const login = await request('auth/approle/login', { role_id: recoveryRole, ...secret });
      if (!login.ok) await put('auth/approle/role/' + recoveryRole + '/custom-secret-id', secret);
    }
    await put('sys/policies/acl/' + policy, { policy: workerPolicy });
    await put('auth/approle/role/' + policy, { token_policies: [policy], token_no_default_policy: true, token_type: 'batch', token_ttl: '120s' });
    await put('auth/approle/role/' + policy + '/role-id', { role_id: policy });
    await put('auth/approle/role/' + policy + '/custom-secret-id', { secret_id: secretId });
  }

  async function unlockRecovery(data: Recovery, migrate = false) {
    if (changing) throw new Error('The worker is completing setup');
    changing = true;
    try {
      if (!Array.isArray(data.shares) || data.shares.length !== 3 || data.shares.some((key) => typeof key !== 'string' || !/^[a-zA-Z0-9+/=]{40,64}$/.test(key)) ||
          typeof data.bootstrap !== 'string' || data.bootstrap.length > 100) throw new Error('Invalid recovery envelope');
      const seal = await sealStatus();
      if (seal.migration && (seal.type !== 'static' || !migrate)) throw new Error('Request the pending static seal migration explicitly');
      if (migrate && (seal.type !== 'static' || (seal.sealed && !seal.migration))) throw new Error('No static seal migration is available');
      if (seal.sealed && (seal.type === 'shamir' || seal.migration)) {
        for (const key of data.shares.slice(0, 2)) {
          const reply = await request<{ sealed: boolean }>('sys/unseal', { key, ...(seal.migration ? { migrate: true } : {}) }, undefined, 'PUT');
          if (!reply.ok) throw new Error('Invalid OpenBao recovery shares');
          if (reply.data?.sealed === false) break;
        }
      }
      await waitForActiveStorage();
      if (seal.migration && (await sealStatus()).migration) throw new Error('OpenBao did not finish migrating its seal');
      const [first, second, third] = data.shares as [string, string, string];
      if (!await serviceToken()) await configure(data.bootstrap, [first, second, third]);
      const token = await serviceToken();
      if (!token) throw new Error('OpenBao did not authorize the worker');
      if (!await workerPolicyReady(token) || !await appSecretPolicyReady(token) || !await dependencyPolicyReady(token)) {
        await restoreOpenBaoLauncherPolicy(origin, [first, second]);
        if (!await workerPolicyReady(token) || !await appSecretPolicyReady(token) || !await dependencyPolicyReady(token)) {
          throw new Error('OpenBao did not authorize the worker’s credential paths');
        }
      } else {
        // A healthy worker alone does not prove these shares belong to its Vault.
        await ownerRecoveryToken(request, first, second);
      }
      const root = await request('auth/token/lookup-self', undefined, data.bootstrap);
      if (root.ok && !(await request('auth/token/revoke-self', {}, data.bootstrap)).ok) throw new Error('OpenBao did not retire the bootstrap credential');
    } finally { changing = false; }
  }

  function unlock(envelope: string, migrate = false) {
    return unlockRecovery(JSON.parse(openEnvelope(envelope)) as Recovery, migrate);
  }

  async function recover(action: 'initialize' | 'unlock' | 'migrate_seal', envelope: string) {
    const value = decryptHandoff('platfolio-vault:' + action, envelope);
    if (action === 'initialize') await initialize(value);
    else await unlockRecovery(JSON.parse(value) as Recovery, action === 'migrate_seal');
  }

  async function read<T>(key: string) {
    const token = await serviceToken();
    if (!token) throw new Error('Unlock OpenBao before connecting providers');
    const stored = await request<{ data?: { data?: T; metadata?: { version?: number } } }>(key, undefined, token);
    if (stored.status === 404) return { version: 0, grant: undefined };
    if (!stored.ok || !stored.data?.data?.metadata?.version) throw new Error('OpenBao could not read the provider grant');
    return { version: stored.data.data.metadata.version, grant: stored.data.data.data };
  }

  async function write(key: string, grant: object, version: number) {
    const token = await serviceToken();
    if (!token || !(await request(key, { options: { cas: version }, data: grant }, token)).ok) {
      throw new Error('OpenBao could not save the provider grant');
    }
  }

  function identityKey(kind: 'providers' | 'consumers' | 'inputs' | 'state' | 'clients', id: string, environment: string) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || !['production', 'staging'].includes(environment)) {
      throw new Error('The identity binding did not match a customer environment');
    }
    return `${kind}/${id}/${environment}`;
  }

  return {
    publicKey, status, autoUnseal, initialize, unlock, openEnvelope, recover, decryptHandoff, fleetPostgresPolicy,
    recoveryFile: () => readRecoveryFile()?.recovery,
    async fleetPostgresPassword({ appId, environment, id }: DependencyAddress) {
      const key = dependencyPlacementPath + dependencyKey(['server-postgresql@1', appId, environment, id]);
      const scoped = (grant?: { password?: string }) => grant?.password && /^[A-Za-z0-9_-]{43}$/.test(grant.password)
        ? grant.password : undefined;
      const current = await read<{ password?: string }>(key);
      if (current.grant) {
        const password = scoped(current.grant);
        if (!password) throw new Error('The stored PostgreSQL credential is invalid.');
        return password;
      }
      const password = randomBytes(32).toString('base64url');
      try {
        await write(key, { password }, current.version);
        return password;
      } catch (error) {
        const saved = scoped((await read<{ password?: string }>(key)).grant);
        if (saved) return saved;
        throw error;
      }
    },
    appSecrets: {
      async provisioner({ appId, environment }: Pick<AppSecretAddress, 'appId' | 'environment'>, service: string) {
        const key = appSecretKey({ appId, environment, name: sharedCredentialProvisionerInput });
        const scoped = (grant: VaultAppSecret | undefined) => grant?.services.length === 1 &&
          grant.services[0] === service && /^[A-Za-z0-9_-]{43}$/.test(grant.value) ? grant.value : undefined;
        const current = await read<VaultAppSecret>(key);
        if (current.grant) {
          const saved = scoped(current.grant);
          if (!saved) throw new Error('The provider credential is already reserved for another service.');
          return saved;
        }
        const value = randomBytes(32).toString('base64url');
        try {
          await write(key, { services: [service], value }, current.version);
          return value;
        } catch (error) {
          const saved = scoped((await read<VaultAppSecret>(key)).grant);
          if (saved) return saved;
          throw error;
        }
      },
      async save(address: AppSecretAddress, secret: VaultAppSecret) {
        const key = appSecretKey(address);
        const { version } = await read<VaultAppSecret>(key);
        await write(key, secret, version);
      },
      async read(address: AppSecretAddress, service: string) {
        const { grant } = await read<VaultAppSecret>(appSecretKey(address));
        return grant?.services.includes(service) ? grant.value : undefined;
      },
    },
    dependency(capability: string, { appId, environment, id }: DependencyAddress, approval?: DependencyAuthority) {
      const key = dependencyPlacementPath + dependencyKey([capability, appId, environment, id]);
      return {
        read: () => read<unknown>(key),
        write: (value: object, version: number) => write(key, value, version),
        async authority() {
          if (!approval) return;
          const { providerId, serviceId, contractVersion, approvalId, local } = approval;
          const slot = local ? 'local/' + dependencyKey([capability, providerId, serviceId, contractVersion, local.publicationId])
            : dependencyKey([capability, providerId, serviceId, contractVersion, approvalId]);
          return (await read<unknown>(dependencyAuthorityPath + slot)).grant;
        },
      };
    },
    async readR2Grant(input: AppProviderScope) {
      const scope = appProviderScope.parse(input);
      const record = await read<unknown>(r2Path + scope.appId + '/' + scope.environment);
      const grant = r2Grant.safeParse(record.grant).data;
      if (grant?.teamId === scope.teamId && grant.appId === scope.appId && grant.environment === scope.environment) {
        return { grant, version: record.version };
      }
    },
    async readPrivateIntegrationNpmGrant(name: string) {
      const address = integrationNpmPath + createHash('sha256').update(name).digest('hex');
      const { grant } = await read<unknown>(address);
      const registered = privateIntegrationNpmGrant.safeParse(grant).data;
      return registered?.name === name ? registered.token : undefined;
    },
    async readCloudflareGrant(scope: CloudflareTarget) {
      const record = await read<CloudflareGrant>(cloudflareGrantPath + scope.appId + '/' + scope.environment);
      const grant = cloudflareGrant.safeParse(record.grant).data;
      return grant ? { grant, version: record.version } : undefined;
    },
    async identityPolicyNeedsRecovery() {
      const token = await serviceToken();
      return token !== undefined && !await workerPolicyReady(token);
    },
    registry: {
      open: (envelope: string) => decryptHandoff('platfolio-registry:attach', envelope),
      read: <T>() => read<T>(registryPath),
      write: (grant: object, version: number) => write(registryPath, grant, version),
    },
    readGrant: () => read<RailwayGrantRecord>(path),
    writeGrant: (grant: RailwayGrantRecord, version: number) => write(path, grant, version),
    readRailwayClient: () => read<RailwayOAuthClient>(clientPath),
    writeRailwayClient: (client: RailwayOAuthClient, version: number) => write(clientPath, client, version),
    readGithubGrant: () => read<GithubGrantRecord>(githubPath),
    writeGithubGrant: (grant: GithubGrantRecord, version: number) => write(githubPath, grant, version),
    async readMarketplacePairing() {
      const { grant, version } = await read<PendingMarketplacePairing>(marketplacePairingPath);
      return { pairing: grant, version };
    },
    writeMarketplacePairing: (pending: PendingMarketplacePairing, version: number) => write(marketplacePairingPath, pending, version),
    readMarketplaceGrant: () => read<MarketplaceGrant>(marketplacePath),
    writeMarketplaceGrant: (grant: MarketplaceGrant, version: number) => write(marketplacePath, grant, version),
    identity: {
      read: <T>(kind: 'providers' | 'consumers' | 'inputs' | 'state' | 'clients', id: string, environment: string) =>
        read<T>(identityPath + identityKey(kind, id, environment)),
      write: (kind: 'providers' | 'inputs' | 'state' | 'clients', id: string, environment: string, value: object, version: number) =>
        write(identityPath + identityKey(kind, id, environment), value, version),
      async deleteClient(id: string, environment: string) {
        const token = await serviceToken();
        const key = identityKey('clients', id, environment);
        if (!token) throw new Error('Unlock OpenBao before revoking an identity client');
        const removed = await request('customer-launch/metadata/identity/' + key, undefined, token, 'DELETE');
        if (!removed.ok && removed.status !== 404) throw new Error('OpenBao could not remove the identity placement');
      },
    },
  };
}

export async function restoreOpenBaoLauncherPolicy(origin: string, shares: readonly [string, string]) {
  const [first, second] = shares;
  if (first === second || shares.some((share) => !/^[a-zA-Z0-9+/=]{40,64}$/.test(share))) {
    throw new Error('Use two distinct OpenBao shares');
  }
  const request = privateOpenBaoRequest(origin);
  const ownerToken = await ownerRecoveryToken(request, first, second);
  const attempt = await request<{ data?: { nonce?: string; otp?: string } }>(recoveryAttempt, {}, ownerToken);
  const nonce = attempt.data?.data?.nonce;
  const otp = attempt.data?.data?.otp;
  if (!attempt.ok || !nonce) throw new Error('OpenBao could not start a recovery session. Check whether one is already in progress.');
  let root: string | undefined;
  try {
    if (!otp) throw new Error('OpenBao did not return the one-time recovery password');
    let encoded: string | undefined;
    for (const key of shares) {
      const submitted = await request<{ data?: { encoded_token?: string; complete?: boolean } }>(recoveryUpdate, { key, nonce }, ownerToken);
      if (!submitted.ok) throw new Error('OpenBao refused an owner share');
      if (submitted.data?.data?.complete) encoded = submitted.data.data.encoded_token;
    }
    if (!encoded) throw new Error('OpenBao did not reach its recovery threshold');
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.length !== otp.length) throw new Error('OpenBao returned an invalid recovery token');
    root = Buffer.from(bytes.map((byte, index) => byte ^ otp.charCodeAt(index))).toString('utf8');
    const target = 'sys/policies/acl/' + policy;
    const changed = await request(target, { policy: workerPolicy }, root);
    const confirmed = await request<{ data?: { policy?: string } }>(target, undefined, root);
    if (!changed.ok || confirmed.data?.data?.policy?.trim() !== workerPolicy.trim()) throw new Error('OpenBao could not verify the launcher policy');
  } finally {
    if (root) {
      const retired = await request('auth/token/revoke-self', {}, root);
      const rejected = await request('auth/token/lookup-self', undefined, root);
      if (!retired.ok || rejected.status !== 403) throw new Error('OpenBao could not verify retirement of the temporary recovery token');
    } else {
      const current = await request<{ data?: { nonce?: string } }>(recoveryAttempt, undefined, ownerToken);
      if (current.data?.data?.nonce === nonce) await request(recoveryAttempt, undefined, ownerToken, 'DELETE');
    }
  }
}
