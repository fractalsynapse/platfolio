import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createIdentityFixture, signToken } from '../packages/contracts/src/index.ts';
import { SHARED_IDENTITY_RELEASE, templateCatalogEntry } from '../packages/manifest/src/index.ts';
import { brandedSharedIdentityImage } from '../packages/manifest/src/shared-identity-release.ts';
import { openBaoConfig, openBaoData, openBaoImage } from '../packages/workspaces/src/installation-topology.ts';
import { createServiceRelayKey, openServiceBindingCredential } from '../packages/contracts/src/service-relay-crypto.ts';
import { verifyStarterWebIdentity } from './shared-identity-app-smoke.ts';
import { customerIdentityProvider, realmManagerSlot, type SavedManager } from '../packages/deployments/src/hosting/customer-identity-provider.ts';
import { recoverySession, retainManagedRecovery, type RecoveryGrant } from '../packages/deployments/src/hosting/customer-app-recovery.ts';
import { verifyRealmManager } from '../packages/deployments/src/hosting/keycloak-application-realm.ts';
import { ServiceBindingCredentialSchema, ServiceBindingPeerResultSchema } from '../packages/contracts/src/service-binding-peer.ts';
import { AppAccessWorkerCommandSchema } from '../packages/contracts/src/customer-hosting-commands.ts';
import { customerOpenBao } from '../packages/deployments/src/hosting/customer-openbao.ts';
import { verifyAppAccessWorker } from './smoke-app-access-worker.ts';
import { seedKeycloakServiceAccount } from '../apps/api/test/fixtures/keycloak-service-account.ts';

const checkout = process.argv[2];
if (!checkout || process.argv.length !== 3) throw new Error('Pass the local Starter Web checkout');
const starter = templateCatalogEntry('starter-web');
const source = resolve(checkout);
const git = (...args: string[]) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' }).trim();
assert.equal(git('remote', 'get-url', 'origin'), 'https://github.com/' + starter.repo + '.git');
assert.equal(git('status', '--porcelain'), '', 'Commit the local Starter Web candidate before testing');
const revision = git('rev-parse', 'HEAD');
const secret = () => randomBytes(36).toString('base64url');
const workDir = mkdtempSync(resolve(tmpdir(), 'platfolio-shared-identity-'));
const containers: string[] = [];
const processes: ChildProcess[] = [];
const docker = (args: string[], env?: NodeJS.ProcessEnv, input?: Buffer) => execFileSync('docker', args, {
  encoding: 'utf8', stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'], timeout: 240_000,
  ...(env ? { env: { ...process.env, ...env } } : {}), ...(input ? { input } : {}),
}).trim();
function run(image: string, port: number, env: NodeJS.ProcessEnv = {}, ...command: string[]) {
  const id = docker(['run', '--detach', '--rm', '--publish', '127.0.0.1::' + port,
    ...Object.keys(env).flatMap((key) => ['-e', key]), image, ...command], env);
  containers.push(id);
  return 'http://' + docker(['port', id, port + '/tcp']);
}
async function freePort() {
  const server = createServer();
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((closed) => server.close(() => closed()));
  return address.port;
}
async function waitUntil(ready: () => boolean | Promise<boolean>, name: string) {
  for (let attempt = 0; attempt < 90; attempt++) {
    try { if (await ready()) return; } catch {}
    await delay(500);
  }
  throw new Error(name + ' did not become ready');
}
const waitFor = (url: string, name: string) => waitUntil(async () =>
  (await fetch(url, { signal: AbortSignal.timeout(1000) })).ok, name);
async function requireStatus(response: Response, expected: number, stage: string) {
  assert.equal(response.status, expected, stage + ' HTTP status');
  return response;
}
const http = (url: string, init?: RequestInit) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(120_000), ...init });

let vaultVolume: string | undefined;
let localImage: string | undefined;
let stage = 'start local services';
async function runSmoke() {
  const kcAdminPassword = secret();
  const baoWorkerSecret = secret();
  const workerKey = secret();
  const kc = run(SHARED_IDENTITY_RELEASE.image, 8080, { KC_BOOTSTRAP_ADMIN_USERNAME: 'local-admin', KC_BOOTSTRAP_ADMIN_PASSWORD: kcAdminPassword }, 'start-dev');
  const vaultPort = await freePort();
  const marketplaceOrigin = 'https://127.0.0.1:' + await freePort();
  vaultVolume = docker(['volume', 'create']);
  const vaultConfig = { BAO_LOCAL_CONFIG: openBaoConfig('127.0.0.1', 'shared-identity-smoke') };
  function startVault() {
    const container = docker(['run', '--detach', '--rm', '--publish', '127.0.0.1:' + vaultPort + ':8200',
      '--volume', vaultVolume + ':' + openBaoData, '-e', 'BAO_LOCAL_CONFIG', openBaoImage, 'server'], vaultConfig);
    containers.push(container);
    return container;
  }
  let vaultContainer = startVault();
  const bao = 'http://127.0.0.1:' + vaultPort;
  async function expectVaultState(expected: number) {
    for (let attempt = 0; attempt < 90; attempt++) {
      try {
        if ((await http(bao + '/v1/sys/health')).status === expected) return;
      } catch {}
      await delay(500);
    }
    assert.fail('OpenBao did not reach status ' + expected);
  }
  await expectVaultState(501);
  const init = await requireStatus(await http(bao + '/v1/sys/init', {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret_shares: 3, secret_threshold: 2 }),
  }), 200, 'initialize isolated Raft storage');
  const { keys_base64: shares, root_token: root } = await init.json() as { keys_base64: string[]; root_token: string };
  async function unsealVault() {
    for (const key of shares.slice(0, 2)) {
      await requireStatus(await http(bao + '/v1/sys/unseal', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }),
      }), 200, 'unseal the fixture vault');
    }
    await expectVaultState(200);
  }
  await unsealVault();
  const registry = run('registry:3', 5000);
  const workerPort = await freePort();
  const appPort = await freePort();
  const appOrigin = 'http://127.0.0.1:' + appPort;
  const workerOrigin = 'http://127.0.0.1:' + workerPort;
  const issuer = kc + '/realms/phase2-apps';
  const teamId = 'team-phase2-local';
  const managementId = 'phase2-client-manager';
  const managementSecret = secret();
  const testUser = 'starter-user';
  const testPassword = secret();

  await Promise.all([waitFor(kc + '/realms/master', 'Keycloak'), waitFor(bao + '/v1/sys/health', 'OpenBao'),
    waitFor(registry + '/v2/', 'OCI registry')]);

  stage = 'configure application realm and OpenBao';
  const keycloak = await seedKeycloakServiceAccount({ origin: kc, username: 'local-admin', password: kcAdminPassword,
    realm: 'phase2-apps', clientId: managementId, clientSecret: managementSecret,
    users: [
      { username: testUser, enabled: true, firstName: 'Local', lastName: 'Starter', email: 'starter-user@example.test',
        emailVerified: true, credentials: [{ type: 'password', value: testPassword, temporary: false }] },
    ],
  }, http);
  const realmPath = '/phase2-apps';
  const vault = (path: string, body?: object, credential = root, method = body ? 'POST' : 'GET') => http(bao + '/v1/' + path, {
    method, headers: { 'x-vault-token': credential, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const vaultPut = async (path: string, body: object) => requireStatus(await vault(path, body), 204, path.split('/').slice(0, 2).join('/'));
  await vaultPut('sys/mounts/customer-launch', { type: 'kv', options: { version: '2' } });
  await vaultPut('sys/auth/approle', { type: 'approle' });
  const mount = 'customer-launch/data/identity/';
  const setPlacementAllowed = (allowed: boolean) => vaultPut('sys/policies/acl/platfolio-launcher', { policy: [
    'path "customer-launch/data/marketplace" { capabilities = ["read"] }',
    'path "customer-launch/data/app-secrets/*" { capabilities = ["create", "read", "update"] }',
    `path "${mount}inputs/*" { capabilities = ["read"] }`,
    `path "${mount}state/*" { capabilities = ["create", "read", "update"] }`,
    `path "${mount}clients/*" { capabilities = [${allowed ? '"create", "read", "update"' : '"read"'}] }`,
    'path "customer-launch/metadata/identity/clients/*" { capabilities = ["delete"] }',
  ].join('\n') });
  await setPlacementAllowed(false);
  await vaultPut('auth/approle/role/platfolio-launcher', { token_policies: ['platfolio-launcher'], token_no_default_policy: true, token_type: 'batch' });
  await vaultPut('auth/approle/role/platfolio-launcher/role-id', { role_id: 'platfolio-launcher' });
  await requireStatus(await vault('auth/approle/role/platfolio-launcher/custom-secret-id', { secret_id: baoWorkerSecret }), 200, 'bootstrap app role');
  await requireStatus(await vault('customer-launch/data/marketplace', { data: { hub: marketplaceOrigin,
    installationId: '00000000-0000-4000-8000-000000000001', credential: secret(), claimed: true } }), 200, 'save fixture hub connection');
  async function startWorker() {
    const child = spawn(process.execPath, ['--import', 'tsx', 'apps/installation-worker/src/index.ts'], {
      stdio: 'ignore',
      env: { ...process.env, PORT: String(workerPort), HOST: '127.0.0.1', PLATFOLIO_LAUNCH_TEAM: teamId,
        PLATFOLIO_LAUNCH_WORKER_KEY: workerKey, PLATFOLIO_LAUNCH_STATE_DIR: workDir, PLATFOLIO_OPENBAO_WORKER_SECRET: baoWorkerSecret,
        PLATFOLIO_OPENBAO_URL: bao, PLATFOLIO_RAILWAY_OAUTH_CALLBACK: 'https://private.example.test/api/v1/railway/callback',
        RAILWAY_WORKSPACE_ID: 'local-fixture', PLATFOLIO_REGISTRY_ORIGIN: marketplaceOrigin },
    });
    processes.push(child);
    await waitFor(workerOrigin + '/status', 'private worker');
    return child;
  }
  let worker = await startWorker();
  async function stopWorker() {
    if (worker.exitCode !== null || worker.signalCode !== null) return;
    const exited = once(worker, 'exit');
    worker.kill();
    await exited;
  }
  const workerCall = (action: string, body?: object) => http(workerOrigin + '/launch', {
    method: 'POST', headers: { authorization: 'Bearer ' + workerKey, 'content-type': 'application/json', connection: 'close' },
    body: JSON.stringify({ action, body }),
  });
  const controlPlaneIdentity = createIdentityFixture();
  stage = 'provision a managed application realm from the deployment credential in OpenBao';
  const managedOrigin = 'https://managed-identity.fixture.test';
  const managedKeycloak = run(brandedSharedIdentityImage, 8080, {
    KC_BOOTSTRAP_ADMIN_USERNAME: 'fixture-admin', KC_BOOTSTRAP_ADMIN_PASSWORD: kcAdminPassword,
  }, 'start-dev', '--hostname=' + managedOrigin, '--proxy-headers=xforwarded');
  await waitFor(managedKeycloak + '/realms/master', 'managed Keycloak');
  const managedRequest: typeof fetch = (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, managedOrigin);
    const headers = new Headers(init?.headers);
    headers.set('x-forwarded-proto', 'https');
    headers.set('x-forwarded-port', '443');
    return fetch(managedKeycloak + url.pathname + url.search, { ...init, headers });
  };
  const managedApp = { teamId, appId: randomUUID(), deploymentId: randomUUID(), environment: 'production' as const,
    origin: managedOrigin, bootstrapUser: 'fixture-admin', controlPlaneIssuer: controlPlaneIdentity.issuer };
  const managedVault = customerOpenBao(bao, baoWorkerSecret, workDir);
  await managedVault.appSecrets.save({ appId: managedApp.appId, environment: managedApp.environment, name: 'KC_BOOTSTRAP_ADMIN_PASSWORD' },
    { services: ['keycloak'], value: kcAdminPassword });
  const readManaged = { ...managedApp, action: 'read' as const };
  const readiness = (await customerIdentityProvider(teamId, managedVault, managedRequest)(readManaged)).body;
  assert.ok(readiness && 'canProvision' in readiness && readiness.canProvision);
  const provision = { ...managedApp, action: 'provision' as const, realm: 'managed-apps', requestKey: randomUUID() };
  const provisioned = await customerIdentityProvider(teamId, managedVault, managedRequest)(provision);
  assert.equal(provisioned.status, 200, 'Provision the Keycloak realm without opening its admin console');
  assert.equal(provisioned.body?.state, 'ready');
  assert.equal(provisioned.body?.managed, true);
  assert.equal(JSON.stringify(provisioned).includes('clientSecret'), false);
  const nextVault = customerOpenBao(bao, baoWorkerSecret, workDir);
  assert.equal((await customerIdentityProvider(teamId, nextVault, managedRequest)(provision)).status, 200);
  const managed = await nextVault.identity.read<SavedManager>('state', realmManagerSlot(managedApp.appId), 'production');
  assert.equal(managed.version, 1, 'Replay did not replace the retained grants');
  assert.ok(managed.grant?.recovery);
  assert.notEqual(managed.grant.clientId, managed.grant.recovery.clientId);
  assert.equal(await verifyRealmManager(managed.grant.recovery, controlPlaneIdentity.issuer, managedRequest).catch(() => false), false);
  assert.equal(await recoverySession(managed.grant, controlPlaneIdentity.issuer, managedRequest), undefined);
  assert.ok(await recoverySession(managed.grant.recovery, controlPlaneIdentity.issuer, managedRequest));
  const themed = { ...provision, branded: true as const, requestKey: randomUUID() };
  assert.equal((await customerIdentityProvider(teamId, nextVault, managedRequest)(themed)).status, 200,
    'Apply the verified theme to the existing managed realm');
  const upgraded = await nextVault.identity.read<SavedManager>('state', realmManagerSlot(managedApp.appId), 'production');
  assert.equal(upgraded.version, 2);
  assert.deepEqual(upgraded.grant?.recovery, managed.grant.recovery, 'Installing the theme preserved the recovery grant');
  assert.equal(upgraded.grant?.clientSecret, managed.grant.clientSecret, 'Installing the theme preserved the client-management grant');
  const bootstrap = await requireStatus(await managedRequest(managedOrigin + '/realms/master/protocol/openid-connect/token', {
    method: 'POST', body: new URLSearchParams({ grant_type: 'password', client_id: 'admin-cli',
      username: managedApp.bootstrapUser, password: kcAdminPassword }),
  }), 200, 'open the isolated themed identity fixture');
  const { access_token } = await bootstrap.json() as { access_token: string };
  const themeCallback = 'https://starter.fixture.test/auth/callback';
  await requireStatus(await managedRequest(managedOrigin + '/admin/realms/managed-apps/clients', {
    method: 'POST', headers: { authorization: 'Bearer ' + access_token, 'content-type': 'application/json' },
    body: JSON.stringify({ clientId: 'theme-check', enabled: true, publicClient: true, standardFlowEnabled: true,
      redirectUris: [themeCallback] }),
  }), 201, 'register the isolated sign-in check');
  for (const prompt of ['login', 'create']) {
    const query = new URLSearchParams({ client_id: 'theme-check', redirect_uri: themeCallback,
      response_type: 'code', scope: 'openid', prompt });
    let screen = await managedRequest(themed.origin + '/realms/managed-apps/protocol/openid-connect/auth?' + query, { redirect: 'manual' });
    if (screen.status === 302) {
      const next = new URL(screen.headers.get('location')!, themed.origin);
      const cookie = screen.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
      await screen.body?.cancel();
      screen = await managedRequest(next, { headers: { cookie }, redirect: 'error' });
    }
    await requireStatus(screen, 200, 'render themed ' + prompt);
    assert.match(await screen.text(), /\/login\/platfolio\/css\/auth-[a-f0-9]+\.css/);
  }
  const consumingApp = randomUUID();
  await retainManagedRecovery(nextVault.identity, consumingApp, 'staging', managed.grant.recovery);
  assert.equal((await nextVault.identity.read<RecoveryGrant>('state', 'app-recovery-' + consumingApp, 'staging')).grant?.clientId,
    managed.grant.recovery.clientId);
  assert.equal((await nextVault.identity.read<RecoveryGrant>('state', 'app-recovery-' + consumingApp, 'production')).grant, undefined);
  assert.equal((await customerIdentityProvider(teamId, nextVault, managedRequest)({ ...provision, teamId: 'unrelated-team' })).status, 404);
  console.log('Provisioned and replayed a managed realm with real Keycloak and OpenBao. Branded sign-in and registration retained the separate grants.');

  stage = 'check the assembled successor worker boundary';
  const successorCommand = { mode: 'observe', planId: randomUUID(), deploymentId: randomUUID(), installationId: 'local-fixture',
    approvalId: randomUUID(), requestId: randomUUID(), providerApiOrigin: 'https://next-provider.fixture.test', operationKey: 'successor-test-scope-only',
    controlPlaneIssuer: controlPlaneIdentity.issuer, callback: 'https://starter.fixture.test/auth/callback', environment: 'staging',
    previous: { approvalId: randomUUID(), requestId: randomUUID(), providerApiOrigin: 'https://prior-provider.fixture.test' } };
  const readSuccessor = (targetTeam: string) => workerCall('service-binding-successor', { ...successorCommand,
    target: { teamId: targetTeam, id: randomUUID(), name: 'starter-web', provider: 'railway', workspaceId: 'local-fixture',
      projectId: 'fixture-project', planHash: 'reviewed-plan', image: 'registry.fixture.test/starter-web@sha256:' + 'a'.repeat(64) },
  });
  await requireStatus(await readSuccessor('unrelated-team'), 404, 'refuse a successor from another team');
  await requireStatus(await readSuccessor(teamId), 409, 'refuse a successor without a private preparation record');
  stage = 'verify the direct provider worker with real Keycloak and OpenBao';
  const providerAppId = randomUUID();
  const managerGrant = { issuer, clientId: managementId, clientSecret: managementSecret };
  assert.equal(await verifyRealmManager(managerGrant, controlPlaneIdentity.issuer, fetch), true, 'The real service account has only application client management');
  await requireStatus(await vault(mount + 'state/' + realmManagerSlot(providerAppId) + '/production', { data: managerGrant }), 200, 'save the exact provider realm manager');

  const peer = await createServiceRelayKey();
  const unrelatedPeer = await createServiceRelayKey();
  const bindingId = randomUUID();
  const clientPath = mount + 'clients/' + bindingId + '/staging';
  const peerCommand = { teamId, requestId: bindingId, bindingId, approvalId: randomUUID(), providerAppId,
    providerEnvironment: 'production', consumerEnvironment: 'staging', approvedAt: new Date().toISOString(),
    controlPlaneIssuer: controlPlaneIdentity.issuer, callback: appOrigin + '/auth/callback', recipient: peer.public };
  const direct = async (action: 'check' | 'place' | 'revoke', expected = 200) =>
    requireStatus(await workerCall('service-binding-provider', { ...peerCommand, action }), expected, 'provider ' + action);
  const clients = async () => {
    const response = await requireStatus(await keycloak(realmPath + '/clients'), 200, 'read registered application clients');
    return (await response.json() as Array<{ id: string; clientId: string; enabled: boolean }>)
      .filter(({ clientId }) => clientId.startsWith('platfolio-app-')).map(({ id, clientId, enabled }) => ({ id, clientId, enabled }));
  };

  stage = 'retry the same approval after a denied Vault write';
  assert.equal(ServiceBindingPeerResultSchema.parse(await (await direct('check')).json()).state, 'pending');
  await direct('place', 503);
  await requireStatus(await vault(clientPath), 404, 'denied write leaves no credential in Vault');
  const registered = await clients();
  assert.equal(registered.length, 1, 'the first attempt registered exactly one application client');
  await setPlacementAllowed(true);
  await stopWorker();
  worker = await startWorker();
  const readPlacement = async () => {
    const result = ServiceBindingPeerResultSchema.parse(await (await direct('place')).json());
    assert.equal(result.state, 'placed');
    assert.ok(result.credentialEnvelope);
    assert.equal(result.clientId, registered[0]?.clientId);
    assert.equal(await openServiceBindingCredential(result.credentialEnvelope, unrelatedPeer), undefined);
    const credential = ServiceBindingCredentialSchema.parse(await openServiceBindingCredential(result.credentialEnvelope, peer));
    assert.equal(credential.requestId, peerCommand.requestId);
    assert.equal(credential.approvalId, peerCommand.approvalId);
    assert.equal(credential.callback, peerCommand.callback);
    assert.equal(credential.configuration.OIDC_ISSUER, issuer);
    assert.equal(credential.configuration.OIDC_CLIENT_ID, result.clientId);
    return credential.configuration;
  };
  const placed = await readPlacement();
  assert.deepEqual(await clients(), registered, 'recovering placement reused the existing Keycloak client');

  stage = 'build and start the pinned Starter Web image';
  localImage = new URL(registry).host + '/starter-web:binding-local';
  const archive = execFileSync('git', ['-C', source, 'archive', revision], { maxBuffer: 64 * 1024 * 1024 });
  docker(['build', '--quiet', '--tag', localImage, '-'], undefined, archive);
  const digest = docker(['push', localImage]).match(/digest: (sha256:[a-f0-9]{64})/)?.[1];
  assert.ok(digest, 'OCI registry returned the built manifest pin');
  const pin = localImage + '@' + digest;
  async function startApp(env: Record<string, string>) {
    const runtime = { ...env, HOST: '127.0.0.1', PORT: String(appPort) };
    const container = docker(['run', '--detach', '--network', 'host', '--pull=always',
      ...Object.keys(runtime).flatMap((key) => ['-e', key]), pin], runtime);
    containers.push(container);
    try { await waitFor(appOrigin + '/healthz', 'Starter Web'); }
    catch {
      const state = docker(['inspect', '--format', '{{.State.Status}} ({{.State.ExitCode}})', container]);
      throw new Error('Starter Web did not become ready. Container state ' + state);
    }
    assert.equal(docker(['inspect', '--format', '{{.Config.Image}}', container]), pin);
    return container;
  }
  const originalApp = await startApp(placed);
  await verifyStarterWebIdentity(appOrigin, kc, testUser, testPassword);
  const operator = signToken(controlPlaneIdentity, { scope: 'platfolio.user', subject: 'owner' });
  await requireStatus(await http(appOrigin + '/api/session', { headers: { authorization: 'Bearer ' + operator } }),
    401, 'control plane credential does not authenticate application users');

  stage = 'restart Vault and the private worker with the hub unreachable';
  await stopWorker();
  docker(['stop', vaultContainer]);
  vaultContainer = startVault();
  await expectVaultState(503);
  await unsealVault();
  worker = await startWorker();
  const marketplace = await requireStatus(await workerCall('marketplace-status'), 200, 'read the private marketplace connection');
  assert.equal((await marketplace.json() as { state: string }).state, 'unavailable');
  const restored = await readPlacement();
  assert.ok(restored.OIDC_CLIENT_SECRET === placed.OIDC_CLIENT_SECRET, 'recovery returned the original client credential');
  assert.deepEqual(await clients(), registered, 'recovery created no additional client');
  docker(['stop', originalApp]);
  const recoveredApp = await startApp(restored);
  assert.notEqual(recoveredApp, originalApp, 'cold start used a new container with the same pin');
  await verifyStarterWebIdentity(appOrigin, kc, testUser, testPassword);

  stage = 'revoke the restored client and reject delayed placement';
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal(ServiceBindingPeerResultSchema.parse(await (await direct('revoke')).json()).state, 'revoked');
  }
  const delayed = ServiceBindingPeerResultSchema.parse(await (await direct('place')).json());
  assert.equal(delayed.state, 'revoked');
  assert.equal(delayed.credentialEnvelope, undefined);
  assert.deepEqual(await clients(), [{ ...registered[0], enabled: false }]);
  await requireStatus(await vault(clientPath), 404, 'revoked placement is absent from Vault');
  const nextLogin = await requireStatus(await http(appOrigin + '/login'), 302, 'start a fresh app sign-in');
  await requireStatus(await http(nextLogin.headers.get('location')!), 400, 'Keycloak refuses sign-in from the revoked app client');
  console.log('Shared Identity recovered the approved client and pinned Starter Web sign-in with the hub offline, then verified revocation.');

  stage = 'verify app invitations using the worker authority and Vault';
  docker(['stop', recoveredApp]);
  // The provider and consumer share this rehearsal vault and use different slots.
  const invitePlacement = { ...peerCommand, requestId: randomUUID(), bindingId: randomUUID(), approvalId: randomUUID(),
    callback: 'https://starter-access.fixture.test/auth/callback' };
  const issued = ServiceBindingPeerResultSchema.parse(await (await requireStatus(
    await workerCall('service-binding-provider', { ...invitePlacement, action: 'place' }), 200, 'register the exact app access callback')).json());
  assert.equal(issued.state, 'placed');
  assert.ok(issued.credentialEnvelope);
  const credential = ServiceBindingCredentialSchema.parse(await openServiceBindingCredential(issued.credentialEnvelope, peer));
  assert.equal(credential.callback, invitePlacement.callback);
  const databasePassword = secret();
  const database = docker(['run', '--detach', '--rm', '--publish', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD', 'postgres:17.11'],
    { POSTGRES_PASSWORD: databasePassword });
  containers.push(database);
  await waitUntil(() => docker(['exec', database, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']).includes('accepting connections'), 'app database');
  const databaseUrl = 'postgres://postgres:' + databasePassword + '@' + docker(['port', database, '5432/tcp']) + '/postgres';
  const accessApp = await startApp({ ...credential.configuration, DATABASE_URL: databaseUrl, OIDC_APP_INVITE_ROLE: 'app-member' });
  const command = AppAccessWorkerCommandSchema.parse({ installationId: 'local-fixture',
    requestId: invitePlacement.requestId, approvalId: invitePlacement.approvalId, callback: invitePlacement.callback,
    controlPlaneIssuer: controlPlaneIdentity.issuer, environment: 'staging', providerApiOrigin: 'https://provider.fixture.test',
    operationKey: 'starter-web-app-access-rehearsal', target: { id: randomUUID(), name: 'starter-web', teamId, provider: 'railway',
      workspaceId: 'local-fixture', projectId: 'fixture-project', image: pin, planHash: 'reviewed-app-access' },
  });
  await verifyAppAccessWorker({ command, configuration: credential.configuration, appOrigin,
    vault: customerOpenBao(bao, baoWorkerSecret, workDir).identity, deploymentId: accessApp,
    readRunningImage: () => docker(['inspect', '--format', '{{if .State.Running}}{{.Config.Image}}{{end}}', accessApp]) });
  console.log('The private worker used the Vault credential to observe app policy, retry the same invitation and revoke that grant on the verified Starter Web container.');
}

try {
  await runSmoke();
} catch (error) {
  console.error('Shared Identity smoke failed during ' + stage);
  if (error instanceof assert.AssertionError) console.error(error.message);
  else if (error instanceof Error && error.message.startsWith('Starter Web did not become ready. Container state ')) console.error(error.message);
  else if (error instanceof Error) {
    const frames = error.stack?.split('\n').filter((line) => line.startsWith('    at ')).slice(0, 3) ?? [];
    const cause = error.cause && typeof error.cause === 'object' && 'code' in error.cause ? error.cause.code : undefined;
    const reason = typeof cause === 'string' && /^[A-Z_]{1,40}$/.test(cause) ? cause : '';
    console.error([error.name, reason, ...frames].filter(Boolean).join('\n'));
  } else console.error('Unexpected error');
  process.exitCode = 1;
} finally {
  for (const child of processes) child.kill();
  for (const id of containers.reverse()) {
    try { docker(['stop', id]); } catch {}
    try { docker(['rm', id]); } catch {}
  }
  if (vaultVolume) try { docker(['volume', 'rm', vaultVolume]); } catch {}
  if (localImage) try { docker(['image', 'rm', localImage]); } catch {}
  rmSync(workDir, { recursive: true, force: true });
}
