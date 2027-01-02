import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { approvedProductContribution, readProductContract } from '@platfolio/api-contract/product';
import { serverProxyImage } from '../../../integrations/server/src/runner/compose-proxy.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createIdentityFixture, dropSchema, signToken, type Store } from '@platfolio/contracts';
import { marketplaceCredentialDigest, marketplaceEnrollmentPlacement, spokeMarketplaceEnrollment } from '@platfolio/workspaces/marketplace-enrollment';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { loadSpec } from '@platfolio/api-contract';
import { managedWorkspaceJob } from '../../../integrations/server/src/runner/engine.ts';
import { customerInstallationNames, installationWorkerReadiness, spokeRegistryPort } from '../../../packages/contracts/src/customer-installation-services.ts';
import { railwayTemplateDigest } from '../../../packages/contracts/src/railway-template.ts';
import { inspectIntegrationTarball, integrationTarballIntegrity } from '../../../packages/integration-marketplace/src/index.ts';
import { fleetAppWorkloadId } from '../../../integrations/server/src/fleet/app-deployments.ts';
import { nativeAdmissionFilename } from '../../../integrations/server/src/fleet/native-admission.ts';
import { newSharedServerFleet } from '../../../integrations/server/src/fleet/shared-server-fleet.ts';
import { runnerLedger, serverRunnerState } from '../../../integrations/server/src/fleet/server-runner-state.ts';
import { runnerDigest, runnerDiscoveryPlatforms, runnerDiscoveryProtocol, runnerFingerprint, runnerDocumentDigest, runnerRawKey, signFleetDelegationDecision, signFleetTransport, verifyFabricAssignment, verifyFleetDelegationDecision, verifyFleetUpdate, verifyRunnerDiscoveryProfile,
  verifyRunnerInstallProfile, verifyRunnerJob, writeFleetRunnerProof, writeInstallationRunnerProof, writeRunnerProof, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { encodeStagingInstallerInventory } from '../../../packages/manifest/src/server-installer-inventory.ts';
import { runnerInstallers } from '../src/server-spoke-reviews.ts';
import { verifyNativeDistribution } from '../src/server-native-release.ts';
import { productGateway } from '../src/product.ts';

async function serverAdapter(publisher: string, launcher?: string, artifactDigest = 'sha256:' + 'b'.repeat(64)) {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-server-adapter-'));
  try {
    const name = '@platfolio/server';
    const version = '1.0.0';
    const productContribution = launcher ? approvedProductContribution(readProductContract({
      sitemap: await readFile(new URL('../../../design/sitemap.yaml', import.meta.url), 'utf8'),
      openapi: await readFile(new URL('../../../design/openapi.yaml', import.meta.url), 'utf8'),
      mcp: await readFile(new URL('../../../design/mcp.yaml', import.meta.url), 'utf8'),
    }), name) : undefined;
    await writeFile(join(directory, 'package.json'), JSON.stringify({ name, version, platfolioIntegration: {
      format: 1, sdk: '1.0.0', entry: './index.mjs', ...(productContribution ? { productContribution } : {}), nativeDistribution: {
        ...(launcher ? { proxyImage: serverProxyImage } : {}),
        publisherKeyId: 'ed25519-' + runnerFingerprint(publisher).slice('SHA256:'.length),
        targets: runnerDiscoveryPlatforms.map(platform => ({ platform, launcher: 'https://fixtures.example.test/runner/launch.sh', launcherDigest: launcher ? runnerDigest(launcher) : 'sha256:' + 'b'.repeat(64),
          artifact: 'https://fixtures.example.test/runner/' + platform, artifactDigest, protocol: runnerDiscoveryProtocol })),
      }, capabilities: [{ name: 'installation', targets: [{ role: 'hub', process: 'api' }, { role: 'spoke', process: 'api' }],
        permissions: [{ operation: 'manage-installation', resource: 'server-runner', access: 'write' }] }],
    } }));
    if (launcher) await build({ entryPoints: [fileURLToPath(new URL('../../../integrations/server/src/index.ts', import.meta.url))],
      outfile: join(directory, 'index.mjs'), platform: 'node', format: 'esm', bundle: true,
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
    else await writeFile(join(directory, 'index.mjs'), 'export default () => ({installation:{workspaceOrigins(name,scope){return Object.fromEntries(["site","api","identity","registry"].map(kind=>[kind,"https://"+name+"-"+kind+"."+scope]))}}});');
    const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--json'], { cwd: directory, encoding: 'utf8' }));
    const tarball = await readFile(join(directory, filename));
    return inspectIntegrationTarball({ name, version }, tarball, integrationTarballIntegrity(tarball));
  } finally { await rm(directory, { recursive: true, force: true }); }
}

test('the hub reads all retained installers from a Railway-sized staging inventory', async () => {
  const contract = readProductContract({
    sitemap: await readFile(new URL('../../../design/sitemap.yaml', import.meta.url), 'utf8'),
    openapi: await readFile(new URL('../../../design/openapi.yaml', import.meta.url), 'utf8'),
    mcp: await readFile(new URL('../../../design/mcp.yaml', import.meta.url), 'utf8'),
  });
  const entries = Array.from({ length: 100 }, (_, index) => {
    const sourceCommit = runnerDigest('source-' + index).slice(7, 47);
    const release = 'spoke-' + sourceCommit + '-' + runnerDigest('recipe-' + index).slice(7);
    return { packageReleaseId: release, artifact: 'https://artifacts.example.test/' +
      runnerDigest('archive-' + index).slice(7, 47) + '/manifests/' + release + '.json',
      profileDigest: runnerDigest('profile-' + index), installerDigest: runnerDigest('installer-' + index),
      provenance: { kind: 'github_actions_attestation', sourceRef: 'refs/heads/staging' } };
  });
  assert.ok(Buffer.byteLength(JSON.stringify(entries)) > 32_768);
  const encoded = encodeStagingInstallerInventory(entries);
  assert.ok(encoded.startsWith('gzip:') && Buffer.byteLength(encoded) <= 32_768);
  assert.deepEqual([...runnerInstallers(contract, encoded).values()], entries);
  assert.deepEqual([...runnerInstallers(contract, JSON.stringify(entries.slice(0, 1))).values()], entries.slice(0, 1));
  assert.throws(() => runnerInstallers(contract, encodeStagingInstallerInventory([...entries.slice(0, 99), entries[0]])), /duplicate release/);
});

test('assembled hub enrolls by discovery, verifies fleet placement, and retains enrolled runner compatibility', async t => {
  const identity = createIdentityFixture();
  const signingKey = generateKeyPairSync('ed25519');
  const publisher = runnerRawKey(signingKey.publicKey);
  const adapter = await serverAdapter(publisher);
  const runnerKey = generateKeyPairSync('ed25519');
  const apiOrigin = 'https://server-hub-api.example.test';
  const digest = 'sha256:' + 'b'.repeat(64);
  const revision = 'a'.repeat(40);
  const installer = { services: Object.fromEntries(Object.entries(customerInstallationNames('staging')).map(([role, name]) => [name, {
    name, source: { image: (role === 'registry' ? 'registry:3' : 'ghcr.io/platfolio-fixtures/' + role) + '@' + digest },
    ...(['api', 'site', 'identity'].includes(role) ? { networking: { serviceDomains: {} } } : {}),
    ...(role === 'worker' ? { networking: { serviceDomains: { '<hasDomain>': { port: spokeRegistryPort } } },
      deploy: { healthcheckPath: installationWorkerReadiness } } : {}),
  }])) };
  const templateDigest = railwayTemplateDigest(installer);
  const releaseId = 'spoke-' + revision + '-' + templateDigest;
  const env = {
    PLATFOLIO_API_ORIGIN: apiOrigin, PLATFOLIO_SITE_ORIGIN: 'https://server-hub.example.test',
    PLATFOLIO_INSTALLATION_ID: 'server-hub', PLATFOLIO_DEPLOY_PROFILE: 'hub', PLATFOLIO_INTEGRATION_MARKETPLACE: 'on',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', HOST: '127.0.0.1', PORT: '0',
    PLATFOLIO_SERVER_RUNNER_SIGNING_KEY: signingKey.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
    PLATFOLIO_SERVER_RUNNER_BOOTSTRAP: JSON.stringify({ releaseOrigin: 'https://fixtures.example.test/runner',
      releaseKey: publisher, jobKey: publisher }),
    PLATFOLIO_SERVER_RUNNER_INSTALLERS: '[]',
    PLATFOLIO_SERVER_RUNNER_INSTALLERS_GZIP: 'gzip:' + gzipSync(JSON.stringify([
      { packageReleaseId: releaseId, artifact: 'https://fixtures.example.test/installer.json', installerDigest: digest, profileDigest: digest },
    ])).toString('base64url'),
  };
  const config = configFromEnv(env);
  config.installation = { returnTo: env.PLATFOLIO_SITE_ORIGIN, configuration: {
    clientId: 'fixture', callback: apiOrigin + '/callback', templateCode: 'fixture', installer, revision, templateDigest,
  } };
  const request: typeof fetch = async input => {
    assert.equal(String(input), env.PLATFOLIO_IDENTITY_JWKS_URI);
    return Response.json({ keys: [identity.jwk] });
  };
  const database = process.env.PLATFOLIO_DB_URL;
  const schema = 'server_runner_' + randomUUID().replaceAll('-', '');
  if (database) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  let adapterId: string;
  let runnerStore: Store['serverRunners'];
  const gateway = await boot(config, request, [{
    id: 'server-adapter-fixture', requires: ['store'],
    async onBoot({ store }) {
      const release = await store.runtimeIntegrations.retain(adapter);
      await store.runtimeIntegrations.retainPublication({ ...release, placement: 'hub_and_spokes', publisher: 'Platfolio',
        publishedAt: new Date().toISOString() });
      adapterId = release.id;
      runnerStore = store.serverRunners;
    },
  }, productGateway(config, env, request)]);
  t.after(async () => {
    await gateway.stop();
    if (database) await dropSchema(database, schema);
  });
  const local = 'http://127.0.0.1:' + gateway.address.port;
  const rest = createProductClient({ baseUrl: local + '/api/v2' });
  const auth = (subject: string, recent = true) => ({ Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user',
    extra: { azp: 'platfolio-web', auth_time: Math.floor(Date.now() / 1000) - (recent ? 0 : 600),
      email: subject + '@example.test', email_verified: true } }) });
  const owner = auth('owner');
  const header = () => ({ 'Idempotency-Key': randomUUID() });
  const team = await rest.POST('/teams', { headers: owner, params: { header: header() }, body: { slug: 'server-fixture', displayName: 'Server fixture' } });
  assert.equal(team.response.status, 201);
  const path = { teamId: team.data!.id };
  const write = () => ({ path, header: header() });
  const activation = await rest.POST('/teams/{teamId}/integrations/plans', { headers: owner, params: write(),
    body: { package: '@platfolio/server', action: 'enable', releaseId: adapterId!, expectedRevision: 0 } });
  assert.equal(activation.response.status, 201);
  const approve = async (id: string, planDigest: string) => {
    const planPath = { planId: id };
    const approval = await rest.POST('/plans/{planId}/approvals', { headers: owner, params: { path: planPath, header: header() },
      body: { digest: planDigest } });
    assert.equal(approval.response.status, 200);
    return rest.POST('/plans/{planId}/applications', { headers: owner, params: { path: planPath, header: header() },
      body: { digest: planDigest, approvalId: approval.data!.id } });
  };
  assert.equal((await approve(activation.data!.id, activation.data!.digest)).response.status, 202);
  const managedKey = generateKeyPairSync('ed25519').privateKey;
  const fabric = { id: randomUUID(), scope: { installationId: env.PLATFOLIO_INSTALLATION_ID, installationRole: 'hub', teamId: path.teamId },
    settings: { name: 'Retained test fabric', network: 'vpn', privateRanges: ['10.10.10.0/24'] },
    revision: 1, runnerCount: 0 } satisfies Model['ServerFabric'];
  const existingCode = randomBytes(32).toString('base64url');
  const verifier = runnerDigest(existingCode);
  await runnerStore!.change(env.PLATFOLIO_INSTALLATION_ID, path.teamId, undefined, document => {
    const ledger = runnerLedger(document);
    ledger.setup = { revision: 1, verifier, expiresAt: Date.now() + 900_000, challenges: {} };
    ledger.managed.fabrics[fabric.id] = fabric;
    return { document: ledger, codeDigests: [verifier], result: undefined };
  });
  const fabricsPath = local + '/api/v2/teams/' + path.teamId + '/server-fabrics';
  const retired = (url: string, method: string) => fetch(url, { method, headers: { ...owner, ...header() } });
  for (const method of ['GET', 'POST']) {
    const result = await retired(local + '/api/v2/teams/' + path.teamId + '/server-runner-setup', method);
    assert.equal(result.status, 404);
  }
  const removedWrite = await retired(fabricsPath, 'POST');
  const removedUpdate = await retired(fabricsPath + '/' + fabric.id, 'PUT');
  assert.equal(removedWrite.status, 404);
  assert.equal(removedUpdate.status, 404);
  assert.equal((await rest.GET('/teams/{teamId}/server-fabrics', { headers: auth('outsider'), params: { path } })).response.status, 404);
  assert.deepEqual((await rest.GET('/teams/{teamId}/server-fabrics', { headers: owner, params: { path } })).data?.items, [fabric]);
  const newHost = { label: 'managed-one', hostname: 'managed-one.example.test', privateAddress: '10.10.10.101',
    workspaceDomain: 'managed.example.test', platform: 'debian-x86_64' as const };
  const rollout = await rest.POST('/teams/{teamId}/server-fabrics/{fabricId}/runner-rollout-plans', {
    headers: owner, params: { path: { ...path, fabricId: fabric.id }, header: header() },
    body: { action: 'enroll', expectedFabricRevision: fabric.revision, expectedTlsPolicyRevision: 0,
      integrationReleaseId: adapterId!, targets: [newHost], waves: [[newHost.label]] },
  });
  assert.equal(rollout.response.status, 201, JSON.stringify(rollout.error));
  assert.equal((await approve(rollout.data!.id, rollout.data!.digest)).response.status, 202);
  const rolloutPath = { ...path, rolloutId: rollout.data!.id };
  const targetId = rollout.data!.serverRunnerRollout!.targets[0]!.targetId;
  const prepared = await rest.POST('/teams/{teamId}/server-runner-rollouts/{rolloutId}/installers', {
    headers: owner, params: { path: rolloutPath, header: header() }, body: { expectedRolloutRevision: 1, targetIds: [targetId] },
  });
  assert.equal(prepared.response.status, 201, JSON.stringify(prepared.error));
  const configured = prepared.data!.installers[0]!;
  const managedPath = '/api/v2/bridge/server-runner-installations';
  const modern = async (endpoint: string, body: object, credential: string, idem?: string) => fetch(local + managedPath + '/' + endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + credential, ...(idem ? { 'Idempotency-Key': idem } : {}) },
    body: JSON.stringify(body),
  });
  const managedChallenge = await modern('enrollment-challenges', {
    installProfileDigest: configured.profile.installProfileDigest, signingPublicKey: runnerRawKey(managedKey), privateAddress: newHost.privateAddress,
    host: { hostname: newHost.hostname, workspaceDomain: newHost.workspaceDomain, distribution: 'debian', distributionVersion: '12',
      architecture: 'x86_64', runnerVersion: '0.1.1' },
  }, configured.enrollmentCredential!);
  assert.equal(managedChallenge.status, 201, await managedChallenge.clone().text());
  const nonce = await managedChallenge.json() as Model['ServerRunnerProfileChallenge'];
  const managedProof = { challengeId: nonce.id, signature: sign(null, Buffer.from(nonce.signingBytes, 'base64url'), managedKey).toString('base64url') };
  const managedRegistered = await modern('registrations', managedProof, configured.enrollmentCredential!, randomUUID());
  assert.equal(managedRegistered.status, 201);
  const managedReceipt = await managedRegistered.json() as Model['ServerRunnerProfileReceipt'];
  assert.equal(managedReceipt.state, 'pending_approval');
  const pendingRollout = await rest.GET('/teams/{teamId}/server-runner-rollouts/{rolloutId}', { headers: owner, params: { path: rolloutPath } });
  assert.equal(pendingRollout.data?.targets[0]?.state, 'pending_approval');
  const chosen = await rest.POST('/teams/{teamId}/server-runner-rollouts/{rolloutId}/targets/{targetId}/decision', {
    headers: owner, params: { path: { ...rolloutPath, targetId }, header: header() },
    body: { action: 'approve', expectedDigest: pendingRollout.data!.targets[0]!.reviewDigest!, keyFingerprint: managedReceipt.fingerprint },
  });
  assert.equal(chosen.response.status, 200);
  const statusPath = managedPath + '/bindings/' + managedReceipt.runnerId;
  const statusProof = writeInstallationRunnerProof({ method: 'GET', path: statusPath, body: '' }, managedReceipt, apiOrigin, managedKey);
  const managedStatus = await fetch(local + statusPath, { headers: { Authorization: 'Bearer ' + statusProof } });
  assert.equal(managedStatus.status, 200);
  assert.equal((await managedStatus.json() as Model['ServerRunnerProfileReceipt']).state, 'checking');

  const discoveryPath = '/teams/{teamId}/server-runner-discovery';
  const requestInstallers = { params: write(), body: { integrationReleaseId: adapterId!, count: 2 } };
  const issueDiscovery = (headers: ReturnType<typeof auth>) => rest.POST('/teams/{teamId}/server-runner-discovery/installers', { headers, ...requestInstallers });
  assert.equal((await issueDiscovery(auth('outsider'))).response.status, 404);
  const issued = await issueDiscovery(auth('owner', false));
  assert.equal(issued.response.status, 201, JSON.stringify(issued.error));
  assert.equal(issued.response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual((await issueDiscovery(owner)).data, { id: issued.data!.id, installers: [] });
  const [discovery, other] = issued.data!.installers;
  assert.notEqual(discovery!.enrollmentCredential, other!.enrollmentCredential);
  assert.equal(discovery!.profile.packages.length, 4);
  assert.ok(verifyRunnerDiscoveryProfile(discovery!, publisher));
  const discoveryKey = generateKeyPairSync('ed25519').privateKey;
  const discovered = {
    protocol: runnerDiscoveryProtocol, installProfileDigest: discovery!.profileDigest, signingPublicKey: runnerRawKey(discoveryKey),
    host: { hostname: 'discovered.example.test', distribution: 'debian', distributionVersion: '26.04', architecture: 'arm64',
      runnerVersion: '1.0.0', addresses: ['10.50.60.70'], listenerAddress: '10.50.60.70', artifactDigest: digest },
  } satisfies Model['ServerRunnerDiscoveryEnrollment'];
  const challengeDiscovery = (body: object) => modern('enrollment-challenges', body, discovery!.enrollmentCredential);
  assert.equal((await challengeDiscovery({ ...discovered, host: { ...discovered.host, artifactDigest: 'sha256:' + 'f'.repeat(64) } })).status, 401);
  assert.equal((await challengeDiscovery({ ...discovered, host: { ...discovered.host, listenerAddress: '10.50.60.71' } })).status, 401);
  const discoveryChallenge = await challengeDiscovery(discovered);
  assert.equal(discoveryChallenge.status, 201, await discoveryChallenge.clone().text());
  const discoveryNonce = await discoveryChallenge.json() as Model['ServerRunnerProfileChallenge'];
  const discoveryProof = { challengeId: discoveryNonce.id,
    signature: sign(null, Buffer.from(discoveryNonce.signingBytes, 'base64url'), discoveryKey).toString('base64url') };
  const discoveryRequestKey = randomUUID();
  const register = () => modern('registrations', discoveryProof, discovery!.enrollmentCredential, discoveryRequestKey);
  const discoveredResponse = await register();
  assert.equal(discoveredResponse.status, 201, await discoveredResponse.clone().text());
  const pendingDiscovery = await discoveredResponse.json() as Model['ServerRunnerProfileReceipt'];
  assert.equal(pendingDiscovery.state, 'pending_approval');
  assert.equal(pendingDiscovery.bindingRevision, undefined);
  assert.deepEqual(await (await register()).json(), pendingDiscovery);
  assert.equal((await challengeDiscovery(discovered)).status, 401);
  const requestBinding = (key = discoveryKey) => {
    const statusPath = managedPath + '/bindings/' + pendingDiscovery.runnerId;
    const proof = writeInstallationRunnerProof({ method: 'GET', path: statusPath, body: '' }, pendingDiscovery, apiOrigin, key);
    return fetch(local + statusPath, { headers: { Authorization: 'Bearer ' + proof } });
  };
  assert.equal((await requestBinding(managedKey)).status, 401);
  assert.equal((await (await requestBinding()).json() as Model['ServerRunnerProfileReceipt']).pendingChangeProfile, undefined);
  assert.equal((await rest.GET(discoveryPath, { headers: auth('outsider'), params: { path } })).response.status, 404);
  const visible = await rest.GET(discoveryPath, { headers: owner, params: { path } });
  assert.equal(visible.data!.defaultFabricId, discovery!.profile.fabricId);
  assert.equal(visible.data!.items[0]!.id, pendingDiscovery.runnerId);
  assert.equal(JSON.stringify(visible.data).includes(discovery!.enrollmentCredential), false);
  const decision = (fingerprint: string, digest = visible.data!.items[0]!.reviewDigest) => rest.POST('/teams/{teamId}/server-runner-discovery/{runnerId}/decision', {
    headers: owner, params: { path: { ...path, runnerId: pendingDiscovery.runnerId }, header: header() },
    body: { action: 'approve', expectedDigest: digest, keyFingerprint: fingerprint },
  });
  assert.equal((await decision(runnerFingerprint(runnerRawKey(managedKey)))).response.status, 412);
  assert.equal((await decision(pendingDiscovery.fingerprint, digest)).response.status, 412);
  assert.equal((await decision(pendingDiscovery.fingerprint)).data?.state, 'checking');
  const binding = await (await requestBinding()).json() as Model['ServerRunnerProfileReceipt'];
  assert.equal(binding.state, 'checking');
  assert.equal(binding.bindingRevision, 1);
  assert.notEqual(binding.installProfileDigest, pendingDiscovery.installProfileDigest);
  const discoveryApplied = verifyRunnerInstallProfile(binding.pendingChangeProfile!, publisher) as Model['ServerRunnerInstallProfilePayload'];
  assert.equal(discoveryApplied.target.privateAddress, discovered.host.listenerAddress);
  assert.equal(discoveryApplied.target.package.platform, 'debian-arm64');
  assert.equal(discoveryApplied.target.workspaceDomain, discovered.host.hostname);

  const publicKey = runnerRawKey(runnerKey.publicKey);
  const host = { hostname: 'studio-node', distribution: 'debian', distributionVersion: '13', architecture: 'x86_64',
    runnerVersion: '0.1.0', workspaceDomain: 'lab.example.test' };
  const preflight = { service: 'passed', compose: 'passed', storage: 'passed', registry: 'passed', ingress: 'passed' };
  const runnerHeaders = { 'Content-Type': 'application/json' };
  const call = (endpoint: string, body: string, credential: string, requestKey?: string, method = 'POST') =>
    fetch(local + '/api/v2/bridge/server-runners/' + endpoint, { method, headers: {
      ...runnerHeaders, Authorization: 'Bearer ' + credential, ...(requestKey ? { 'Idempotency-Key': requestKey } : {}),
    }, ...(body ? { body } : {}) });
  const enrollment = JSON.stringify({ signingPublicKey: publicKey, host, preflight });
  assert.equal((await call('enrollment-challenges', enrollment, randomBytes(32).toString('base64url'))).status, 401);
  const challenge = await call('enrollment-challenges', enrollment, existingCode);
  assert.equal(challenge.status, 201);
  const seed = await challenge.json() as Model['ServerRunnerEnrollmentChallenge'];
  const proof = JSON.stringify({ challengeId: seed.id, signature: sign(null, Buffer.from(seed.signingBytes, 'base64url'), runnerKey.privateKey).toString('base64url') });
  const serial = randomUUID();
  const registration = await call('registrations', proof, existingCode, serial);
  assert.equal(registration.status, 201);
  const pending = await registration.json() as Model['ServerRunnerRegistrationReceipt'];
  assert.deepEqual(await (await call('registrations', proof, existingCode, serial)).json(), pending);
  assert.equal((await call('registrations', proof, existingCode, randomUUID())).status, 409);
  const send = (endpoint: string, input?: object, requestKey = randomUUID(), method: 'GET' | 'POST' = 'POST') => {
    const body = input ? JSON.stringify(input) : '';
    const key = method === 'GET' ? undefined : requestKey;
    const auth = writeRunnerProof({ path: '/api/v2/bridge/server-runners/' + endpoint, method, body,
      ...(key ? { requestKey: key } : {}) }, pending.scope, pending.runnerId, apiOrigin, runnerKey.privateKey);
    return call(endpoint, body, auth, key, method);
  };
  assert.equal((await send('claims')).status, 403);
  assert.equal((await rest.GET('/teams/{teamId}/server-runners', { headers: auth('outsider'), params: { path } })).response.status, 404);
  const target = { ...path, runnerId: pending.runnerId };
  const review = await rest.GET('/teams/{teamId}/server-runner-registrations/{runnerId}', { headers: owner, params: { path: target } });
  assert.equal(review.response.status, 200);
  const decide = (fingerprint: string) => rest.POST('/teams/{teamId}/server-runner-registrations/{runnerId}/decision', {
    headers: owner, params: { path: target, header: header() },
    body: { action: 'approve', expectedDigest: review.data!.reviewDigest, keyFingerprint: fingerprint },
  });
  assert.equal((await decide('SHA256:' + 'c'.repeat(43))).response.status, 422);
  assert.equal((await decide(runnerFingerprint(publicKey))).response.status, 200);
  assert.equal((await rest.GET('/teams/{teamId}/server-runners/{runnerId}', { headers: owner, params: { path: target } })).data?.state, 'checking');
  const heartbeat = await send('heartbeats', { expectedBindingRevision: 1, host, preflight });
  assert.equal(heartbeat.status, 200);
  const plan = await rest.POST('/teams/{teamId}/server-spoke-plans', { headers: owner, params: write(),
    body: { action: 'launch', name: 'studio-lab', packageReleaseId: releaseId, runnerId: pending.runnerId, expectedBindingRevision: 1 } });
  assert.equal(plan.response.status, 201, JSON.stringify(plan.error));
  const started = await approve(plan.data!.id, plan.data!.digest);
  assert.equal(started.response.status, 202, JSON.stringify(started.error));
  assert.equal(started.data?.state, 'queued');
  const claim = await send('claims');
  assert.equal(claim.status, 200);
  const envelope = (await claim.json() as Model['ServerRunnerClaim']).signedJob;
  const job = verifyRunnerJob(envelope, runnerRawKey(signingKey.publicKey)) as Model['ServerRunnerJob'];
  assert.equal(job.planDigest, plan.data!.digest);
  assert.equal(job.runnerId, pending.runnerId);
  const leaseRevision = job.lease.revision;
  assert.equal((await send('jobs/' + job.id + '/progress', { leaseRevision, sequence: 1, phase: 'started' })).status, 200);
  const observed = { placementId: job.reviewed.placement.placementId, installerDigest: digest, profileDigest: digest,
    services: { site: 'passed', api: 'passed', identity: 'passed', registry: 'passed' } };
  assert.equal((await send('jobs/' + job.id + '/progress', { leaseRevision, sequence: 2, phase: 'succeeded',
    observed: { ...observed, profileDigest: 'sha256:' + 'a'.repeat(64) } })).status, 422);
  assert.equal((await send('jobs/' + job.id + '/progress', { leaseRevision, sequence: 2, phase: 'succeeded', observed })).status, 200);
  const spoke = await rest.GET('/teams/{teamId}/spokes/{spokeId}', { headers: owner, params: { path: { ...path, spokeId: job.spokeId } } });
  assert.equal(spoke.data?.state, 'succeeded');
  assert.equal(spoke.data?.serverRunner?.firstSignIn, 'local_owner_setup');
  assert.deepEqual(spoke.data?.serverRunner?.origins, job.reviewed.origins);
  const brandingPath = { ...path, spokeId: job.spokeId };
  const branding = (actor: typeof owner) => rest.PUT('/teams/{teamId}/spokes/{spokeId}/logo', {
    headers: actor, params: {path: brandingPath, header:{...header(),'If-Match':'"0"'}},
    body:{logo:'https://images.example.test/server.webp'},
  });
  assert.equal((await branding(auth('outsider'))).response.status,404);
  assert.equal((await branding(owner)).response.status,204);
  const branded = await rest.GET('/teams/{teamId}/spokes/{spokeId}',{headers:owner,params:{path:brandingPath}});
  assert.equal(branded.data?.logo,'https://images.example.test/server.webp');
  assert.deepEqual(branded.data?.serverRunner,spoke.data.serverRunner);

  const state = serverRunnerState(runnerStore!, env.PLATFOLIO_INSTALLATION_ID, apiOrigin);
  async function reportSetup(changes: Partial<Model['ServerWorkspaceOwnerSetupObservation']> = {}, bindingRevision = 1) {
    await state.change(path.teamId, undefined, ({ managed }, now) => {
      const fleet = managed.sharedFleet ??= newSharedServerFleet({ installationId: pending.scope.hubId, installationRole: 'hub', teamId: path.teamId });
      const time = new Date(now).toISOString();
      fleet.observations[pending.runnerId] = {
        observedAt: time, bindingRevision,
        capacity: { observedAt: time, sampleWindowSeconds: 30, cpuCores: 2, cpuUsedMillis: 500,
          memoryBytes: 2 ** 32, memoryUsedBytes: 2 ** 30, storageBytes: 2 ** 36, storageUsedBytes: 2 ** 32,
          availableStorageBytes: 2 ** 35 },
        proxy: { state: 'verified', observedAt: time, imageDigest: digest, configurationDigest: digest },
        artifactDigest: digest, installedRelease: { integrationReleaseId: 'test-release', version: '1.0.0',
          nativeDescriptorDigest: digest, bundleDigest: digest, proxyDigest: digest, protocol: runnerDiscoveryProtocol },
        workspaceOwnerSetup: [{ spokeId: job.spokeId, placementId: job.reviewed.placement.placementId, observedAt: time,
          state: 'temporary_credential_active', ...changes }],
      };
    });
  }
  const handoffPath = { ...path, spokeId: job.spokeId };
  const startHandoff = (headers: ReturnType<typeof auth>, key = header(), credentialPurpose?: Model['SpokeBootstrapPurpose']) =>
    rest.POST('/teams/{teamId}/spokes/{spokeId}/server-owner-setup', {
      headers, params: { path: handoffPath, header: key },
      body: { browserChallenge: runnerDigest('browser-fixture'), ...(credentialPurpose ? { credentialPurpose } : {}) },
    });
  assert.equal((await startHandoff(auth('owner', false))).response.status, 503);
  assert.equal((await startHandoff(auth('another-owner'))).response.status, 404);
  assert.equal((await startHandoff(owner)).response.status, 503);
  await reportSetup({ placementId: randomUUID() });
  assert.equal((await startHandoff(owner)).response.status, 503);
  await reportSetup({ observedAt: new Date(Date.now() - 91_000).toISOString() });
  assert.equal((await startHandoff(owner)).response.status, 503);
  await reportSetup({}, 2);
  assert.equal((await startHandoff(owner)).response.status, 503);
  await reportSetup();
  const handoffKey = header();
  const handoff = await startHandoff(auth('owner', false), handoffKey);
  assert.equal(handoff.response.status, 200, JSON.stringify(handoff.error));
  assert.equal(handoff.data?.setupUrl, job.reviewed.origins.site + '/setup/server-owner');
  assert.equal((await startHandoff(owner, handoffKey)).data?.ticket, handoff.data?.ticket);
  assert.equal((await startHandoff(owner, header(), 'identity_admin')).response.status, 503);
  await reportSetup({ state: 'complete', credentialAccess: { owner: 'complete', identity_admin: 'available' } });
  assert.equal((await startHandoff(owner)).response.status, 409);
  assert.equal((await startHandoff(owner, header(), 'owner')).response.status, 409);
  const adminRequestKey = header();
  const adminHandoff = await startHandoff(auth('owner', false), adminRequestKey, 'identity_admin');
  assert.equal(adminHandoff.response.status, 200);
  assert.equal((await startHandoff(owner, adminRequestKey, 'identity_admin')).data?.ticket, adminHandoff.data?.ticket);
  assert.equal((await startHandoff(auth('another-owner'), header(), 'identity_admin')).response.status, 404);
  const safeRead = await rest.GET('/teams/{teamId}/spokes/{spokeId}', { headers: owner, params: { path: handoffPath } });
  assert.deepEqual(safeRead.data?.serverRunner?.credentialAccess, { owner: 'complete', identity_admin: 'available' });

  const revoked = await rest.POST('/teams/{teamId}/server-runners/{runnerId}/revocation', { headers: owner, params: { path: target, header: header() },
    body: { reason: 'Runner was retired', expectedBindingRevision: 1 } });
  assert.equal(revoked.response.status, 200);
  assert.equal((await send('claims')).status, 403);

  const installCall = (pathname: string, method: 'POST' | 'GET', input?: object,
    requestKey: string | undefined = method === 'POST' ? randomUUID() : undefined) => {
    const body = input ? JSON.stringify(input) : '';
    const proof = writeInstallationRunnerProof({ path: pathname, method, body, ...(requestKey ? { requestKey } : {}) }, binding, apiOrigin, discoveryKey);
    return fetch(local + pathname, { method, headers: { ...runnerHeaders, Authorization: 'Bearer ' + proof,
      ...(requestKey ? { 'Idempotency-Key': requestKey } : {}) }, ...(body ? { body } : {}) });
  };
  const capacity = { observedAt: new Date().toISOString(), sampleWindowSeconds: 30, cpuCores: 10, cpuUsedMillis: 1000,
    memoryBytes: 64 * 1024 ** 3, memoryUsedBytes: 6 * 1024 ** 3, storageBytes: 512 * 1024 ** 3,
    storageUsedBytes: 32 * 1024 ** 3, availableStorageBytes: 480 * 1024 ** 3 };
  const discoveredStatusPath = managedPath + '/bindings/' + pendingDiscovery.runnerId;
  const managedHeartbeat = await installCall(discoveredStatusPath + '/heartbeats', 'POST', { bindingRevision: 1,
    installProfileDigest: binding.installProfileDigest, artifactDigest: digest, privateAddress: discovered.host.listenerAddress, preflight, capacity,
    tls: { state: 'verified', checkedAt: new Date().toISOString(), validUntil: new Date(Date.now() + 86400_000).toISOString(), certificateFingerprint: digest } });
  assert.equal(managedHeartbeat.status, 200, await managedHeartbeat.clone().text());
  const ready = await rest.GET(discoveryPath, { headers: owner, params: { path } });
  assert.equal(ready.data?.items.find(row => row.id === binding.runnerId)?.state, 'ready');
  const fleet = await rest.GET('/teams/{teamId}/server-fabrics/{fabricId}', { headers: owner,
    params: { path: { ...path, fabricId: discovery!.profile.fabricId } } });
  assert.equal(fleet.data?.members[0]?.runnerId, binding.runnerId);
  const placement = await rest.POST('/teams/{teamId}/server-fabrics/{fabricId}/placement-plans', {
    headers: owner, params: { path: { ...path, fabricId: discovery!.profile.fabricId }, header: header() }, body: { expectedFabricRevision: fleet.data!.fabric.revision,
      subject: { kind: 'workspace', name: 'fleet-lab', packageReleaseId: releaseId },
      resources: { cpuMillis: 2000, memoryBytes: 4 * 1024 ** 3, storageBytes: 8 * 1024 ** 3 } },
  });
  assert.equal(placement.response.status, 201, JSON.stringify(placement.error));
  const before = await installCall(discoveredStatusPath + '/placement-offers', 'GET');
  assert.equal(before.status, 200);
  assert.deepEqual((await before.json() as Model['ServerFabricOfferPage']).items, []);
  assert.equal((await approve(placement.data!.id, placement.data!.digest)).data?.serverFabricPlacement?.state, 'offering');
  const offers = await installCall(discoveredStatusPath + '/placement-offers', 'GET');
  assert.equal(offers.status, 200);
  const [offer] = (await offers.json() as Model['ServerFabricOfferPage']).items;
  assert.ok(offer);
  const reserved = await installCall(discoveredStatusPath + '/placement-claims', 'POST', { bindingRevision: 1,
    offerId: offer.id, round: offer.round, planDigest: offer.planDigest, capacity });
  assert.equal(reserved.status, 201, await reserved.clone().text());
  const { signedAssignment } = await reserved.json() as Model['ServerFabricPlacementLease'];
  const assignment = verifyFabricAssignment(signedAssignment, publisher) as Model['ServerFabricAssignment'];
  const runnerJobs = '/api/v2/bridge/server-runners/';
  assert.equal((await installCall(runnerJobs + 'claims', 'POST')).status, 204);
  const exact = await installCall(runnerJobs + 'claims', 'POST', undefined, assignment.id);
  assert.equal(exact.status, 200, await exact.clone().text());
  const { signedJob } = await exact.json() as Model['ServerRunnerClaim'];
  const managedJob = verifyRunnerJob(signedJob, publisher) as Model['ServerRunnerJob'];
  assert.equal(managedJob.operationId, placement.data!.id);
  assert.equal(managedJob.id, assignment.placementId);
  assert.equal(managedJob.reviewed.installer.packageReleaseId, releaseId);
  const spec = loadSpec(await readFile(new URL('../../../design/openapi.yaml', import.meta.url), 'utf8'));
  const localEngine = { installationId: env.PLATFOLIO_INSTALLATION_ID, targetId: binding.targetId,
    installProfileDigest: binding.installProfileDigest,
    privateKey: discoveryKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
    settings: { hub: env.PLATFOLIO_SITE_ORIGIN, api: apiOrigin, teamId: path.teamId, jobKey: publisher, releaseKey: publisher,
      domain: discovered.host.hostname, listenAddress: discovered.host.listenerAddress, ownerEmail: 'owner@example.test',
      certificate: '/mock/certificate.pem', certificateKey: '/mock/certificate-key.pem' } };
  assert.equal(managedWorkspaceJob(spec, localEngine, JSON.stringify({ job: signedJob })), undefined);
  assert.equal(managedWorkspaceJob(spec, localEngine, JSON.stringify({ assignment: signedAssignment, job: envelope })), undefined);
  assert.equal(managedWorkspaceJob(spec, localEngine, JSON.stringify({ assignment: signedAssignment, job: signedJob }))?.job.id, managedJob.id);
  const progress = runnerJobs + 'jobs/' + managedJob.id + '/progress';
  const managedLease = { leaseRevision: managedJob.lease.revision };
  assert.equal((await installCall(progress, 'POST', { ...managedLease, sequence: 1, phase: 'started' })).status, 200);
  assert.equal((await installCall(progress, 'POST', { ...managedLease, sequence: 2, phase: 'succeeded',
    observed: { ...observed, placementId: managedJob.id } })).status, 200);
  const result = await rest.GET('/operations/{operationId}', { headers: owner, params: { path: { operationId: placement.data!.id } } });
  assert.equal(result.response.status, 202, JSON.stringify(result.error));
  assert.equal(result.data?.serverFabricPlacement?.state, 'verified');
  assert.equal(result.data?.serverSpoke?.origins.site, 'https://fleet-lab-site.discovered.example.test');
});

test('a spoke signs its own authenticated discovery downloads and rejects out-of-scope fabric selection', async t => {
  const keys = generateKeyPairSync('ed25519');
  const publisher = runnerRawKey(keys.publicKey);
  const identity = createIdentityFixture();
  const env = {
    PLATFOLIO_API_ORIGIN: 'https://api.spoke.example.test', PLATFOLIO_SITE_ORIGIN: 'https://spoke.example.test',
    PLATFOLIO_INSTALLATION_ID: 'fixture-spoke', PLATFOLIO_DEPLOY_PROFILE: 'spoke', PLATFOLIO_INTEGRATION_MARKETPLACE: 'on',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', HOST: '127.0.0.1', PORT: '0',
    PLATFOLIO_SERVER_RUNNER_SIGNING_KEY: keys.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
    PLATFOLIO_SERVER_RUNNER_BOOTSTRAP: JSON.stringify({ releaseOrigin: 'https://fixtures.example.test/runner', releaseKey: publisher, jobKey: publisher }),
  };
  const config = configFromEnv(env);
  const packageArtifact = await serverAdapter(publisher);
  let releaseId = '';
  const request: typeof fetch = async input => String(input) === env.PLATFOLIO_IDENTITY_JWKS_URI
    ? Response.json({ keys: [identity.jwk] }) : new Response(null, { status: 404 });
  const gateway = await boot(config, request, [{
    id: 'spoke-server-adapter-fixture', requires: ['store'],
    async onBoot({ store }) {
      const release = await store.runtimeIntegrations.retain(packageArtifact);
      await store.runtimeIntegrations.retainPublication({ ...release, placement: 'hub_and_spokes', publisher: 'Platfolio',
        publishedAt: new Date().toISOString() });
      const enabled = await store.runtimeIntegrations.switch({ scope: { kind: 'workspace' }, package: '@platfolio/server',
        expectedRevision: 0, releaseId: release.id, action: 'enable', installationRole: 'spoke', actorId: 'fixture-local-admin',
        changeId: randomUUID() });
      assert.equal(enabled.kind, 'changed');
      releaseId = release.id;
    },
  }, productGateway(config, env, request)]);
  t.after(() => gateway.stop());
  const rest = createProductClient({ baseUrl: 'http://127.0.0.1:' + gateway.address.port + '/api/v2' });
  const headers = { Authorization: 'Bearer ' + signToken(identity, { subject: 'local-owner', scope: 'platfolio.user',
    extra: { azp: 'platfolio-web', auth_time: Math.floor(Date.now() / 1000) } }) };
  const header = () => ({ 'Idempotency-Key': randomUUID() });
  const team = await rest.POST('/teams', { headers, params: { header: header() }, body: { slug: 'local-team', displayName: 'Local team' } });
  assert.equal(team.response.status, 201, JSON.stringify(team.error));
  const path = { teamId: team.data!.id };
  const issue = (fabricId?: string) => rest.POST('/teams/{teamId}/server-runner-discovery/installers', {
    headers, params: { path, header: header() }, body: { count: 1, integrationReleaseId: releaseId, ...(fabricId ? { fabricId } : {}) },
  });
  assert.equal((await issue('fabric-from-another-installation')).response.status, 404);
  const first = await issue();
  assert.equal(first.response.status, 201, JSON.stringify(first.error));
  const installer = first.data!.installers[0]!;
  assert.deepEqual(installer.profile.scope, { installationRole: 'spoke', installationId: 'fixture-spoke', teamId: path.teamId });
  assert.equal(installer.profile.api, env.PLATFOLIO_API_ORIGIN);
  assert.ok(verifyRunnerDiscoveryProfile(installer, publisher));
});

test('staging verifies exact native files and detached signatures against the signed admission evidence', async () => {
  const publisher = generateKeyPairSync('ed25519');
  const key = runnerRawKey(publisher.publicKey);
  const launcher = 'reviewed installer';
  const native = Buffer.from('reviewed package');
  const { evidence: { manifest } } = await serverAdapter(key, launcher, runnerDigest(native));
  const distribution = manifest.platfolioIntegration.nativeDistribution!;
  const assets = new Map([['launch.sh', Buffer.from(launcher)],
    ...distribution.targets.map(({ platform }) => [platform, native] as const)]);
  const origin = 'https://fixtures.example.test/runner/';
  const file = Buffer.from(JSON.stringify({
    purpose: 'platfolio.server.native-admission.v1', descriptorDigest: runnerDocumentDigest(distribution),
    assets: Object.fromEntries([...assets].map(([name, data]) => {
      const signature = sign(null, data, publisher.privateKey);
      return [name, { digest: runnerDigest(data), signatureDigest: runnerDigest(signature) }];
    })),
  }));
  for (const [name, data] of [...assets, [nativeAdmissionFilename, file] as const]) {
    assets.set(name, data);
    assets.set(name + '.sig', sign(null, data, publisher.privateKey));
  }
  const verify = verifyNativeDistribution({ key, origin }, async input => {
    const data = assets.get(new URL(String(input)).pathname.split('/').at(-1)!);
    return data ? new Response(new Uint8Array(data)) : new Response(null, { status: 404 });
  }, true);
  assert.equal(await verify(manifest), true);
  const target = distribution.targets[0]!.platform;
  assets.set(target, Buffer.from('substituted package'));
  assert.equal(await verify(manifest), false);
  assets.set(target, native);
  assets.set(target + '.sig', Buffer.alloc(64));
  assert.equal(await verify(manifest), false);
  assets.set(target + '.sig', sign(null, native, publisher.privateKey));
  assets.set(nativeAdmissionFilename + '.sig', Buffer.alloc(64));
  assert.equal(await verify(manifest), false);
});

test('assembled hub gates the shared fleet, protects the signed download and reuses interactive approval', async t => {
  const identity = createIdentityFixture();
  const issuer = generateKeyPairSync('ed25519');
  const publisher = generateKeyPairSync('ed25519');
  const consumerKey = generateKeyPairSync('ed25519');
  const marketplaceKey = randomBytes(32).toString('base64url');
  const consumer = { installationRole: 'spoke', installationId: randomUUID(), teamId: 'consumer-team' } as const;
  const database = process.env.PLATFOLIO_DB_URL;
  const schema = 'fleet_relay_' + randomUUID().replaceAll('-', '');
  if (database) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  const launcher = 'test "$#" -eq 0\n';
  const nativeBytes = Buffer.from('reviewed runner package fixture');
  const nativeSignature = sign(null, nativeBytes, publisher.privateKey);
  const artifact = await serverAdapter(runnerRawKey(publisher.publicKey), launcher, runnerDigest(nativeBytes));
  const apiOrigin = 'https://shared-fleet-api.example.test';
  const env = {
    HOST: '127.0.0.1', PORT: '0', PLATFOLIO_API_ORIGIN: apiOrigin, PLATFOLIO_SITE_ORIGIN: 'https://shared-fleet.example.test',
    PLATFOLIO_HUB_BOOTSTRAP_KEY: marketplaceKey,
    PLATFOLIO_INSTALLATION_ID: 'shared-fleet-hub', PLATFOLIO_DEPLOY_PROFILE: 'hub', PLATFOLIO_INTEGRATION_MARKETPLACE: 'on',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs',
    PLATFOLIO_SERVER_RUNNER_SIGNING_KEY: issuer.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
    PLATFOLIO_SERVER_RUNNER_BOOTSTRAP: JSON.stringify({ releaseOrigin: 'https://fixtures.example.test/runner',
      releaseKey: runnerRawKey(publisher.publicKey), jobKey: runnerRawKey(issuer.publicKey) }),
  };
  const config = configFromEnv(env);
  const request: typeof fetch = async input => {
    const url = String(input);
    if (url === env.PLATFOLIO_IDENTITY_JWKS_URI) return Response.json({ keys: [identity.jwk] });
    if (url === 'https://fixtures.example.test/runner/launch.sh') return new Response(launcher);
    if (url === 'https://fixtures.example.test/runner/launch.sh.sig') return new Response(sign(null, Buffer.from(launcher), publisher.privateKey));
    if (url === 'https://fixtures.example.test/runner/debian-x86_64') return new Response(nativeBytes);
    if (url === 'https://fixtures.example.test/runner/debian-x86_64.sig') return new Response(nativeSignature);
    return new Response(null, { status: 404 });
  };
  let releaseId: string;
  const gateway = await boot(config, request, [{
    id: 'shared-fleet-fixture', requires: ['store'],
    async onBoot({ store }) {
      const release = await store.runtimeIntegrations.retain(artifact);
      const published = { ...release, placement: 'hub_and_spokes' as const, publisher: 'Platfolio', publishedAt: new Date().toISOString() };
      await store.runtimeIntegrations.retainPublication(published);
      releaseId = release.id;
    },
  }, productGateway(config, env, request)]);
  t.after(async () => { await gateway.stop(); if (database) await dropSchema(database, schema); });
  const origin = 'http://127.0.0.1:' + gateway.address.port;
  const client = createProductClient({ baseUrl: origin + '/api/v2' });
  const auth = (subject: string, sid: string, ageSeconds = 0) => ({ Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', extra: {
    azp: 'platfolio-web', sid, auth_time: Math.floor(Date.now() / 1000) - ageSeconds, email: 'owner@example.test', email_verified: true,
  } }) });
  const owner = auth('owner', 'enrollment-browser');
  const earlierSignIn = auth('owner', 'still-signed-in', 20 * 60);
  const header = () => ({ 'Idempotency-Key': randomUUID() });
  const team = await client.POST('/teams', { headers: owner, params: { header: header() },
    body: { slug: 'fleet-fixture', displayName: 'Shared fleet test team' } });
  assert.equal(team.response.status, 201);
  const path = { teamId: team.data!.id };
  const operation = '/extensions/server/teams/{teamId}/fleet';
  const read = () => client.GET(operation, { headers: owner, params: { path } });
  assert.equal((await read()).response.status, 404);

  async function apply(plan: Model['Plan']) {
    const params = { path: { planId: plan.id }, header: header() };
    const approval = await client.POST('/plans/{planId}/approvals', { headers: owner, params, body: { digest: plan.digest } });
    assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
    return client.POST('/plans/{planId}/applications', { headers: owner, params,
      body: { digest: plan.digest, approvalId: approval.data!.id } });
  }

  const enable = await client.POST('/teams/{teamId}/integrations/plans', { headers: owner, params: { path, header: header() },
    body: { package: '@platfolio/server', action: 'enable', releaseId: releaseId!, expectedRevision: 0 } });
  assert.equal(enable.response.status, 201, JSON.stringify(enable.error));
  assert.equal((await apply(enable.data!)).response.status, 202);
  const fleet = await read();
  assert.equal(fleet.response.status, 200, JSON.stringify(fleet.error));
  assert.equal(fleet.data?.desiredRelease?.version, '1.0.0');
  const certificates = await client.GET('/extensions/server/teams/{teamId}/fleet/certificates', { headers: owner, params: { path } });
  assert.equal(certificates.response.status, 200, JSON.stringify(certificates.error));
  assert.equal(certificates.data?.eligibleCount, 0);
  const hiddenCertificates = await client.GET('/extensions/server/teams/{teamId}/fleet/certificates',
    { headers: auth('other-person', 'other-session'), params: { path } });
  assert.equal(hiddenCertificates.response.status, 404);
  const hubRenewal = await client.POST('/extensions/server/teams/{teamId}/fleet/certificates/renewal-plans',
    { headers: owner, params: { path, header: header() }, body: { asOf: certificates.data!.asOf, snapshotDigest: certificates.data!.snapshotDigest } });
  assert.equal(hubRenewal.response.status, 404);
  assert.deepEqual(fleet.data?.awaitingApproval, []);
  const stranger = await client.GET(operation, { headers: auth('stranger', 'foreign'), params: { path } });
  assert.equal(stranger.response.status, 404);

  const prepared = await client.POST('/extensions/server/teams/{teamId}/fleet/installer', {
    headers: earlierSignIn, params: { path, header: header() }, body: { action: 'enroll', expectedRevision: fleet.data!.revision },
  });
  assert.equal(prepared.response.status, 201, JSON.stringify(prepared.error));
  assert.equal(prepared.data!.filename, 'platfolio-runner-installer.sh');
  const download = origin + new URL(prepared.data!.download.href).pathname;
  assert.equal((await fetch(download, { headers: auth('owner', 'other-session') })).status, 404);
  const delivered = await fetch(download, { headers: earlierSignIn });
  assert.equal(delivered.status, 200);
  assert.equal(delivered.headers.get('content-type'), 'application/x-sh');
  assert.equal(delivered.headers.get('content-disposition'), 'attachment; filename="platfolio-runner-installer.sh"');
  const script = await delivered.text();
  assert.equal(runnerDigest(script), prepared.data!.digest);
  assert.equal((await fetch(download, { headers: earlierSignIn })).status, 412);
  const repeated = await client.POST('/extensions/server/teams/{teamId}/fleet/installer', {
    headers: earlierSignIn, params: { path, header: header() }, body: { action: 'enroll', expectedRevision: fleet.data!.revision },
  });
  assert.equal(repeated.response.status, 201, JSON.stringify(repeated.error));
  assert.equal(repeated.data?.digest, prepared.data?.digest);
  assert.equal(repeated.data?.expiresAt, prepared.data?.expiresAt);
  const repeatUrl = origin + new URL(repeated.data!.download.href).pathname;
  assert.equal((await fetch(repeatUrl, { headers: owner })).status, 404);
  const repeatedScript = await fetch(repeatUrl, { headers: earlierSignIn });
  assert.equal(repeatedScript.status, 200);
  assert.equal(await repeatedScript.text(), script);
  assert.equal((await fetch(repeatUrl, { headers: earlierSignIn })).status, 412);
  const protectedProfile = /^profile_envelope='([^']+)'/m.exec(script)?.[1];
  assert.ok(protectedProfile);
  const { credential, profileDigest } = JSON.parse(Buffer.from(protectedProfile, 'base64').toString('utf8')) as {
    credential: string; profileDigest: string;
  };
  const installPath = origin + '/api/v2/bridge/server-runner-installations/';
  const installerRequest = (operation: string, body: object) => fetch(installPath + operation, {
    method: 'POST', headers: { authorization: 'Bearer ' + credential, 'content-type': 'application/json', ...header() },
    body: JSON.stringify(body),
  });
  const nativeDigest = artifact.evidence.manifest.platfolioIntegration.nativeDistribution!.targets.find(row =>
    row.platform === 'debian-x86_64')!.artifactDigest;
  const receipts = await Promise.all([1, 2, 3].map(async index => {
    const key = generateKeyPairSync('ed25519');
    const address = '10.10.10.' + index;
    const response = await installerRequest('enrollment-challenges', {
      protocol: runnerDiscoveryProtocol, installProfileDigest: profileDigest, signingPublicKey: runnerRawKey(key.publicKey),
      host: { hostname: 'runner-' + index, architecture: 'x86_64', distribution: 'debian', distributionVersion: '13',
        runnerVersion: '1.0.0', addresses: [address], listenerAddress: address, artifactDigest: nativeDigest },
    });
    assert.equal(response.status, 201);
    const challenge = await response.json() as Model['ServerRunnerProfileChallenge'];
    const enrolled = await installerRequest('registrations', { challengeId: challenge.id,
      signature: sign(null, Buffer.from(challenge.signingBytes, 'base64url'), key.privateKey).toString('base64url') });
    assert.equal(enrolled.status, 201);
    return enrolled.json() as Promise<Model['ServerRunnerProfileReceipt']>;
  }));
  assert.equal(new Set(receipts.map(receipt => receipt.runnerId)).size, 3);
  assert.equal((await read()).data?.awaitingApproval.length, 3);
  const enrollmentState = (await read()).data!.enrollment!;
  assert.equal(enrollmentState.registrationCount, 3);
  assert.equal(JSON.stringify(await read()).includes(credential), false);
  const rotated = await client.POST('/extensions/server/teams/{teamId}/fleet/installer', {
    headers: earlierSignIn, params: { path, header: header() }, body: { action: 'replace_enrollment',
      expectedRevision: fleet.data!.revision, expectedEnrollmentGeneration: enrollmentState.generation },
  });
  assert.equal(rotated.response.status, 201, JSON.stringify(rotated.error));
  assert.equal(rotated.data!.filename, prepared.data!.filename);
  assert.notEqual(rotated.data!.digest, prepared.data!.digest);
  const replacementState = (await read()).data!;
  assert.equal(replacementState.enrollment?.registrationCount, 0);
  assert.equal(replacementState.awaitingApproval.length, 3);

  const person = await gateway.ctx.store.resolvePerson({ issuer: identity.issuer, subject: 'owner' });
  assert.ok(person.ok);
  const proof = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(marketplaceKey, {
    spokeId: consumer.installationId, intentId: randomUUID(), hubTeamId: path.teamId, actorId: person.value.person.id, hub: apiOrigin,
  }), apiOrigin);
  const enrollment = randomUUID();
  assert.ok(await gateway.ctx.store.issueMarketplaceEnrollment(path.teamId, consumer.installationId, enrollment,
    new Date(Date.now() + 60_000).toISOString()));
  assert.ok(await gateway.ctx.store.redeemMarketplaceEnrollment(consumer.installationId, enrollment,
    marketplaceCredentialDigest(proof.credential), new Date().toISOString()));

  const proposed = await client.POST('/extensions/server/teams/{teamId}/fleet/plans', {
    headers: owner, params: { path, header: header() }, body: { action: 'offer_delegation', expectedRevision: fleet.data!.revision,
      consumer },
  });
  assert.equal(proposed.response.status, 201, JSON.stringify(proposed.error));
  assert.equal((await read()).data?.delegations?.length, 0);
  assert.equal((await apply(proposed.data!)).response.status, 202);
  assert.equal((await read()).data?.delegations?.[0]?.state, 'awaiting_acceptance');
  const relay = '/api/v2/bridge/extensions/server/delegation-decisions';
  assert.equal((await fetch(origin + relay)).status, 401);
  const sent = await fetch(origin + relay, { headers: { authorization: 'Bearer ' + proof.extensionProof({ path: relay, method: 'GET' }) } });
  assert.equal(sent.status, 200);
  const { items } = await sent.json() as { items: Model['SharedServerFleetDelegationDecision'][] };
  assert.equal(items.length, 1);
  const offer = verifyFleetDelegationDecision(items[0]!.signedDecision, runnerRawKey(issuer.publicKey)) as
    Model['SharedServerFleetDelegationDecisionClaims'];
  assert.equal(offer.action, 'offer');
  assert.equal(offer.planDigest, proposed.data?.digest);
  const submit = async (decision: Model['SharedServerFleetDelegationDecision'], envelope = JSON.stringify(decision)) => {
    const requestKey = randomUUID();
    return fetch(origin + relay, { method: 'POST',
      headers: { authorization: 'Bearer ' + proof.extensionProof({ path: relay, method: 'POST', requestKey, body: JSON.stringify(decision) }),
        'content-type': 'application/json', 'Idempotency-Key': requestKey }, body: envelope });
  };
  const acceptance = signFleetDelegationDecision({ ...offer, action: 'accept', delegationRevision: 2, planId: 'consumer-plan',
    planDigest: runnerDigest('consumer-plan'), operationId: 'consumer-approval', offerDigest: runnerDigest(items[0]!.signedDecision) }, consumerKey.privateKey);
  assert.equal((await submit(acceptance, JSON.stringify({ signedDecision: 'tampered' }))).status, 401);
  assert.equal((await submit(acceptance)).status, 200);
  assert.equal((await submit(acceptance)).status, 200);
  assert.equal((await read()).data?.delegations?.[0]?.state, 'active');

  const consumerApi = 'https://starter-web-spoke.example.test';
  assert.ok(await gateway.ctx.store.saveInstallationJournal({ id: randomUUID(), name: 'starter-workspace', teamId: path.teamId,
    personId: person.value.person.id, workspaceId: 'fixture-zone', provider: 'railway', revision: 'a'.repeat(40),
    projectId: consumer.installationId, requested: ['production'], submitted: ['production'],
    environments: [{ name: 'production', origin: 'https://starter-workspace.example.test', apiOrigin: consumerApi }],
    events: [], state: 'ready', version: 0, leaseUntil: new Date().toISOString() }));
  const operationId = randomUUID();
  const state = serverRunnerState(gateway.ctx.store.serverRunners, env.PLATFOLIO_INSTALLATION_ID, apiOrigin);
  const availableRunner = randomUUID();
  await state.change(path.teamId, undefined, ({ managed }, now) => {
    const fleet = managed.sharedFleet!;
    const { release, native } = fleet.rollouts[fleet.desiredRolloutId!]!.desired;
    const artifact = native['debian-x86_64']!;
    const observedAt = new Date(now).toISOString();
    const host = { hostname: 'local-runner', workspaceDomain: 'fleet.example.test', distribution: 'debian',
      distributionVersion: '13', architecture: 'x86_64', runnerVersion: release.version } as const;
    managed.runners[availableRunner] = { key: runnerRawKey(consumerKey.publicKey), host, receiptEvidenceAt: now,
      receipt: { runnerId: availableRunner, scope: fleet.owner, targetId: availableRunner, state: 'ready', bindingRevision: 1,
        fingerprint: runnerFingerprint(runnerRawKey(consumerKey.publicKey)), installProfileDigest: runnerDigest('profile') },
      target: { targetId: availableRunner, scope: fleet.owner, fabricId: fleet.id, label: 'local-runner', hostname: host.hostname,
        workspaceDomain: host.workspaceDomain, privateAddress: '10.10.0.10', package: artifact, issuer: apiOrigin, api: apiOrigin,
        tls: { mode: 'existing_certificate', certificateSlot: 'cert', keySlot: 'key' }, tlsSource: 'team_default',
        tlsPolicyRevision: 1, tlsOverrideRevision: 0 },
    };
    fleet.observations[availableRunner] = { observedAt, bindingRevision: 1, installedRelease: release,
      artifactDigest: artifact.artifactDigest, capacity: { observedAt, cpuCores: 4, cpuUsedMillis: 0, sampleWindowSeconds: 2,
        memoryBytes: 4 * 2 ** 30, memoryUsedBytes: 512 * 2 ** 20, storageBytes: 100 * 2 ** 30, storageUsedBytes: 10 * 2 ** 30,
        availableStorageBytes: 90 * 2 ** 30 }, proxy: { state: 'verified', observedAt, imageDigest: release.proxyDigest,
          configurationDigest: runnerDigest('proxy') } };
  });
  const capacityPath = '/api/v2/bridge/extensions/server/fleets/' + fleet.data!.id + '/delegations/' + offer.delegationId + '/capacity';
  const capacityResult = await fetch(origin + capacityPath, { headers: { authorization: 'Bearer ' + proof.extensionProof({ path: capacityPath, method: 'GET' }) } });
  assert.equal(capacityResult.status, 200);
  const capacity = await capacityResult.json() as Model['DelegatedServerFleetCapacity'];
  assert.equal(capacity.delegationRevision, 2);
  assert.deepEqual(capacity.candidates.map(candidate => candidate.runnerId), [availableRunner]);

  const recipe: Model['SharedServerFleetAppRecipe'] = { kind: 'app_environment', scope: consumer, appId: randomUUID(),
    environment: 'staging', releaseId: 'starter-web-release', services: [{
      name: 'web', image: 'ghcr.io/platfolio-fixtures/starter-web@' + runnerDigest('image'), cpuMillis: 1000,
      memoryBytes: 2 ** 30, environment: {}, volumes: [],
    }], inputs: [] };
  const workloadId = fleetAppWorkloadId(recipe);
  const servicePlanDigest = runnerDocumentDigest(recipe);
  const requirements = { cpuMillis: 1000, memoryBytes: 2 ** 30, storageBytes: 2 ** 31 };
  const offered: Model['SharedServerFleetOfferInput'] = { operationId, workloadId, delegationId: offer.delegationId,
    planDigest: runnerDigest('starter-web-approved-review'), servicePlanDigest, requirements,
    desiredPin: { kind: 'source', digest: runnerDigest('starter-web-pin'), sourceCommit: 'a'.repeat(40), composeDigest: servicePlanDigest } };
  const placement: Model['ServerFabricPlacementPlan'] = { fabricId: capacity.fleetId, fabricRevision: capacity.fleetRevision, policy: 'first_eligible',
    servicePlanDigest, resources: requirements, integrationDigest: capacity.desiredRelease.bundleDigest,
    subject: { kind: 'app_environment', appId: recipe.appId, environment: recipe.environment, releaseId: recipe.releaseId },
    serviceNames: ['web'], candidates: capacity.candidates };
  const offersPath = '/api/v2/bridge/extensions/server/fleets/' + capacity.fleetId + '/offers';
  async function submitWork(broker: string) {
    const signedApproval = signFleetTransport('approval', { fleetId: capacity.fleetId, delegationId: offer.delegationId,
      delegationRevision: 2, consumer, consumerApi: broker, operationId, approvalId: randomUUID(), offerDigest: runnerDocumentDigest(offered),
      placementDigest: runnerDocumentDigest(placement), recipeDigest: servicePlanDigest, expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }, consumerKey.privateKey);
    const body = JSON.stringify({ offer: offered, placement, recipe, signedApproval });
    return fetch(origin + offersPath, { method: 'POST', headers: { 'Idempotency-Key': operationId, 'Content-Type': 'application/json',
      authorization: 'Bearer ' + proof.extensionProof({ path: offersPath, method: 'POST', requestKey: operationId, body }) }, body });
  }
  assert.equal((await submitWork('https://wrong-vault.example.test')).status, 412);
  const accepted = await submitWork(consumerApi);
  assert.equal(accepted.status, 201, await accepted.clone().text());
  assert.equal((await submitWork(consumerApi)).status, 201);
  assert.equal((await state.read(path.teamId)).managed.sharedFleet?.workloads[workloadId]?.execution?.consumerApi, consumerApi);
  const workloadPath = '/api/v2/bridge/extensions/server/fleets/' + fleet.data!.id + '/workloads/' + workloadId;
  assert.equal((await fetch(origin + workloadPath, { headers: owner })).status, 401);
  const headers = { authorization: 'Bearer ' + proof.extensionProof({ path: workloadPath, method: 'GET' }) };
  assert.equal((await fetch(origin + workloadPath + '-other', { headers })).status, 401);
  const status = await fetch(origin + workloadPath, { headers });
  assert.equal(status.status, 200, await status.clone().text());
  const result = await status.json() as Model['SharedServerFleetWorkload'];
  assert.equal(result.operationId, operationId);
  assert.equal(result.placement.state, 'offering');

  await state.change(path.teamId, undefined, ({ managed }) => {
    const current = managed.sharedFleet!;
    const runner = current.observations[availableRunner]!;
    const desired = current.rollouts[current.desiredRolloutId!]!.desired;
    const previous = { ...desired, release: { ...desired.release, version: '0.13.16' },
      native: { ...desired.native, 'debian-x86_64': { ...desired.native['debian-x86_64']!, artifactDigest: runnerDigest('previous package') } } };
    current.rollouts.previous = { id: 'previous', generation: 0, desired: previous, assignments: {}, results: {} };
    runner.installedRelease = previous.release;
    runner.artifactDigest = previous.native['debian-x86_64'].artifactDigest;
  });
  const runnerRoot = '/api/v2/bridge/extensions/server/fleets/' + fleet.data!.id + '/runners/' + availableRunner;
  const runnerBinding = { fleetId: fleet.data!.id, runnerId: availableRunner, bindingRevision: 1 };
  const runnerGet = async (endpoint: string) => fetch(origin + endpoint, { headers: {
    authorization: 'Bearer ' + writeFleetRunnerProof({ method: 'GET', path: endpoint, body: '' }, runnerBinding,
      apiOrigin, consumerKey.privateKey, Date.now()),
  } });
  const work = await runnerGet(runnerRoot + '/work');
  assert.equal(work.status, 200, await work.clone().text());
  const assignment = verifyFleetUpdate((await work.json() as Model['SharedServerFleetRunnerWork']).updateAssignment!,
    runnerRawKey(issuer.publicKey)) as Model['SharedServerFleetUpdateAssignment'];
  assert.ok(assignment?.id);
  const artifactPath = runnerRoot + '/updates/' + assignment.id + '/artifacts/' + encodeURIComponent(runnerDigest(nativeBytes));
  for (const [part, expected] of [['package', nativeBytes], ['signature', nativeSignature]] as const) {
    const response = await runnerGet(artifactPath + '/' + part);
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
  }
  assert.equal((await runnerGet(artifactPath.replace(assignment.id, randomUUID()) + '/package')).status, 404);
  assert.equal((await fetch(origin + artifactPath + '/package', { headers: owner })).status, 401);
});

test('a spoke owner approves one exact batch and observes both signed certificate results', async t => {
  const identity = createIdentityFixture();
  const issuer = generateKeyPairSync('ed25519');
  const publisher = runnerRawKey(issuer.publicKey);
  const api = 'https://api.certificate-spoke.example.test';
  const site = 'https://certificate-spoke.example.test';
  const installationId = 'certificate-spoke';
  const vault = 'https://vault.certificate-spoke.example.test';
  const env = {
    PLATFOLIO_API_ORIGIN: api, PLATFOLIO_SITE_ORIGIN: site, PLATFOLIO_INSTALLATION_ID: installationId,
    PLATFOLIO_DEPLOY_PROFILE: 'spoke', PLATFOLIO_INTEGRATION_MARKETPLACE: 'on',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', HOST: '127.0.0.1', PORT: '0',
    PLATFOLIO_SERVER_RUNNER_SIGNING_KEY: issuer.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
    PLATFOLIO_SERVER_RUNNER_DNS_VAULT: JSON.stringify({ origin: vault, token: 'vault-read-fixture' }),
  };
  let connection: object | undefined;
  const request: typeof fetch = async input => {
    const url = String(input);
    if (url === env.PLATFOLIO_IDENTITY_JWKS_URI) return Response.json({ keys: [identity.jwk] });
    if (url.startsWith(vault + '/v1/customer-launch/data/server-runner-dns/spoke/')) {
      return Response.json({ data: { metadata: { version: 1 }, data: { grants: connection ? [connection] : [] } } });
    }
    return new Response(null, { status: 404 });
  };
  const fixture = await mkdtemp(join(tmpdir(), 'platfolio-certificate-spoke-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const { packIntegration } = await import('../../../scripts/integration-release.ts');
  const dnsPackage = await packIntegration('cloudflare', '1.0.0', 'a'.repeat(40), fixture);
  const dnsBytes = await readFile(join(fixture, dnsPackage.file));
  const dns = await inspectIntegrationTarball({ name: '@platfolio/cloudflare', version: '1.0.0' }, dnsBytes, dnsPackage.integrity);
  const server = await serverAdapter(publisher, 'exit 0\n');
  const database = process.env.PLATFOLIO_DB_URL;
  const previousSchema = process.env.PLATFOLIO_DB_SCHEMA;
  const previousMigrate = process.env.PLATFOLIO_DB_MIGRATE;
  const schema = 'certificate_spoke_' + randomUUID().replaceAll('-', '');
  if (database) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  const config = configFromEnv(env);
  let fixtureStore!: Pick<Store, 'serverRunners'>;
  let native!: Model['ServerRunnerNativePackage'];
  const gateway = await boot(config, request, [{
    id: 'spoke-certificate-fixture', requires: ['store'],
    async onBoot({ store }) {
      fixtureStore = store;
      for (const [name, artifact] of [['@platfolio/server', server], ['@platfolio/cloudflare', dns]] as const) {
        const release = await store.runtimeIntegrations.retain(artifact);
        await store.runtimeIntegrations.retainPublication({ ...release, placement: 'hub_and_spokes',
          publisher: 'Platfolio', publishedAt: new Date().toISOString() });
        assert.equal((await store.runtimeIntegrations.switch({ scope: { kind: 'workspace' }, package: name,
          expectedRevision: 0, releaseId: release.id, action: 'enable', installationRole: 'spoke',
          actorId: 'fixture-admin', changeId: randomUUID() })).kind, 'changed');
        if (name === '@platfolio/cloudflare') connection = { id: 'marketplace-dns', releaseId: release.id,
          packageName: name, bundleDigest: release.evidence.bundleDigest, zone: { id: 'zone', name: 'example.test' },
          providerBase: 'https://dns.example.test', recordsPath: '/records', providerToken: 'provider-dns-fixture' };
        else native = { ...release.evidence.manifest.platfolioIntegration.nativeDistribution!.targets[0]!,
          integrationReleaseId: release.id, bundleDigest: release.evidence.bundleDigest,
          publisherKeyId: 'test-publisher', descriptorDigest: runnerDigest('native-fixture') };
      }
    },
  }, productGateway(config, env, request)]);
  t.after(async () => {
    await gateway.stop();
    if (database) await dropSchema(database, schema);
    if (previousSchema === undefined) delete process.env.PLATFOLIO_DB_SCHEMA;
    else process.env.PLATFOLIO_DB_SCHEMA = previousSchema;
    if (previousMigrate === undefined) delete process.env.PLATFOLIO_DB_MIGRATE;
    else process.env.PLATFOLIO_DB_MIGRATE = previousMigrate;
  });
  assert.ok(connection);
  const http = 'http://127.0.0.1:' + gateway.address.port;
  const client = createProductClient({ baseUrl: http + '/api/v2' });
  const owner = { Authorization: 'Bearer ' + signToken(identity, { subject: 'local-owner', scope: 'platfolio.user',
    extra: { azp: 'platfolio-web', sid: 'certificate-browser', auth_time: Math.floor(Date.now() / 1000) } }) };
  const key = () => ({ 'Idempotency-Key': randomUUID() });
  const team = await client.POST('/teams', { headers: owner, params: { header: key() }, body: { slug: 'certificate-team', displayName: 'Certificates' } });
  assert.equal(team.response.status, 201, JSON.stringify(team.error));
  const path = { teamId: team.data!.id };
  const scope = { teamId: path.teamId, installationId, installationRole: 'spoke' } as const;
  const ledger = serverRunnerState(fixtureStore.serverRunners, installationId, api);
  const grant = connection as { releaseId: string; bundleDigest: string };
  const bindings = [1, 2].map(index => {
    const runnerId = randomUUID();
    const host = { hostname: 'runner-' + index, workspaceDomain: 'runner-' + index + '.example.test',
      distribution: 'debian', distributionVersion: '12', architecture: 'x86_64', runnerVersion: '1.0.0' } as const;
    const keys = generateKeyPairSync('ed25519');
    const receipt: Model['ServerRunnerProfileReceipt'] = { scope, targetId: runnerId, runnerId,
      fingerprint: runnerFingerprint(runnerRawKey(keys.publicKey)), installProfileDigest: runnerDigest(runnerId), state: 'ready', bindingRevision: 1 };
    const target: Model['ServerRunnerProfileTarget'] = { ...host, scope, api, issuer: site,
      targetId: runnerId, label: host.hostname, fabricId: 'fleet-fixture', privateAddress: '10.10.10.' + index,
      tls: { mode: 'dns_01', connectionId: 'marketplace-dns', connectionRevision: 1, dnsReleaseId: grant.releaseId,
        bundleDigest: grant.bundleDigest, zoneId: 'zone', zoneName: 'example.test' }, tlsSource: 'team_default',
      tlsPolicyRevision: 0, tlsOverrideRevision: 0, package: native };
    const utc = new Date().toISOString();
    const heartbeat: Model['ServerRunnerProfileHeartbeat'] = { bindingRevision: 1, installProfileDigest: receipt.installProfileDigest,
      artifactDigest: native.artifactDigest, privateAddress: target.privateAddress,
      preflight: { service: 'passed', compose: 'passed', storage: 'passed', registry: 'passed', ingress: 'passed' },
      capacity: { observedAt: utc, sampleWindowSeconds: 2, cpuCores: 4, cpuUsedMillis: 35, memoryBytes: 8000, memoryUsedBytes: 2000,
        storageBytes: 512000, storageUsedBytes: 2000, availableStorageBytes: 510000 },
      tls: { state: 'verified', checkedAt: utc, certificateFingerprint: runnerDigest('old-' + index),
        validUntil: new Date(Date.now() + 10 * 86_400_000).toISOString() } };
    return { keys, host, receipt, target, heartbeat };
  });
  await ledger.change(path.teamId, undefined, ({ managed }, at) => {
    for (const { keys, receipt, target, host, heartbeat } of bindings) {
      managed.runners[receipt.runnerId] = { key: runnerRawKey(keys.publicKey), receipt, host, target, observed: heartbeat,
        receiptEvidenceAt: at, certificateRenewalCapable: true };
      managed.rollouts[receipt.runnerId] = { id: receipt.runnerId, planId: receipt.runnerId, scope, fabricId: target.fabricId,
        revision: 1, state: 'succeeded', currentWave: 1, waves: [[target.label]], targets: [{ target, state: 'ready', tls: heartbeat.tls }] };
    }
  });
  const read = (cursor?: string) => client.GET('/extensions/server/teams/{teamId}/fleet/certificates', {
    headers: owner, params: { path, query: { limit: 1, ...(cursor ? { cursor } : {}) } } });
  const page = await read();
  assert.equal(page.response.status, 200, JSON.stringify(page.error));
  assert.equal(page.data?.eligibleCount, 2);
  const more = await read(page.data!.nextCursor!);
  assert.equal(more.data?.asOf, page.data?.asOf);
  assert.equal(more.data?.snapshotDigest, page.data?.snapshotDigest);
  assert.notEqual(more.data?.items[0]?.bindingId, page.data?.items[0]?.bindingId);
  const preview = await client.POST('/extensions/server/teams/{teamId}/fleet/certificates/renewal-plans', {
    headers: owner, params: { path, header: key() }, body: { asOf: page.data!.asOf, snapshotDigest: page.data!.snapshotDigest },
  });
  assert.equal(preview.response.status, 201, JSON.stringify(preview.error));
  const plan = preview.data!;
  assert.equal(plan.changes.length, 2);
  assert.equal((await ledger.read(path.teamId)).managed.certificateRenewals, undefined);
  const params = { path: { planId: plan.id }, header: key() };
  const approval = await client.POST('/plans/{planId}/approvals', { headers: owner, params, body: { digest: plan.digest } });
  assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
  const started = await client.POST('/plans/{planId}/applications', { headers: owner, params, body: { digest: plan.digest, approvalId: approval.data!.id } });
  assert.equal(started.response.status, 202, JSON.stringify(started.error));
  assert.equal(started.data?.evidence.length, 2);
  for (const { keys, receipt, heartbeat } of bindings) {
    const root = '/api/v2/bridge/server-runner-installations/bindings/' + receipt.runnerId;
    async function call(method: 'GET' | 'POST', suffix: string, userAgent?: string, body = '') {
      const endpoint = root + suffix;
      const requestKey = method === 'POST' ? randomUUID() : undefined;
      const proof = writeInstallationRunnerProof({ method, path: endpoint, body, ...(requestKey ? { requestKey } : {}) }, receipt, api, keys.privateKey);
      return fetch(http + endpoint, { method, headers: { Authorization: 'Bearer ' + proof,
        ...(userAgent ? { 'User-Agent': userAgent } : {}),
        ...(requestKey ? { 'Idempotency-Key': requestKey, 'Content-Type': 'application/json' } : {}) }, ...(body ? { body } : {}) });
    }
    const legacy = await call('GET', '');
    assert.equal(legacy.status, 200);
    assert.equal((await legacy.json() as Model['ServerRunnerProfileReceipt']).certificateRenewalAssignment, undefined);
    const agent = 'Platfolio-Server-Runner/certificate-renewal-v1';
    const compatible = await call('GET', '', agent);
    assert.equal(compatible.status, 200);
    const assignment = (await compatible.json() as Model['ServerRunnerProfileReceipt']).certificateRenewalAssignment;
    assert.ok(assignment);
    assert.equal(assignment.priorCertificateDigest, heartbeat.tls.certificateFingerprint);
    const verified = { ...heartbeat, tls: { ...heartbeat.tls, checkedAt: new Date().toISOString(),
      certificateFingerprint: runnerDigest('renewed-' + receipt.runnerId), validUntil: new Date(Date.now() + 80 * 86_400_000).toISOString() },
      certificateRenewalResult: { assignmentId: assignment.assignmentId, state: 'renewed' } };
    const reply = await call('POST', '/heartbeats', agent, JSON.stringify(verified));
    assert.equal(reply.status, 200);
  }
  const result = await client.GET('/operations/{operationId}', { headers: owner, params: { path: { operationId: plan.id } } });
  assert.equal(result.data?.state, 'succeeded');
  assert.equal(result.data?.evidence.every(row => row.result === 'verified'), true);
});

test('installer inventory retains attested workspace provenance for the exact immutable release', async () => {
  const contract = readProductContract({
    sitemap: await readFile(new URL('../../../design/sitemap.yaml', import.meta.url), 'utf8'),
    openapi: await readFile(new URL('../../../design/openapi.yaml', import.meta.url), 'utf8'),
    mcp: await readFile(new URL('../../../design/mcp.yaml', import.meta.url), 'utf8'),
  });
  const digest = runnerDigest('workspace-fixture');
  const entry = { packageReleaseId: 'spoke-' + 'a'.repeat(40) + '-' + 'b'.repeat(64),
    artifact: 'https://artifacts.example.test/immutable.json', installerDigest: digest, profileDigest: digest };
  const provenance = { kind: 'github_actions_attestation', sourceRef: 'refs/heads/staging' };
  const retained = runnerInstallers(contract, JSON.stringify([{ ...entry, provenance }]));
  assert.deepEqual(retained.get(entry.packageReleaseId), { ...entry, provenance });
  assert.deepEqual(runnerInstallers(contract, JSON.stringify([entry])).get(entry.packageReleaseId), entry);
});
