import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type RequestListener } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createKernel, disposeKernel, type KernelContext } from '@platfolio/kernel';
import { MemoryStore } from '@platfolio/contracts';
import type { RuntimeIntegrationCapability } from '../../../packages/contracts/src/runtime-integration.ts';
import { inspectIntegrationTarball } from '../../../packages/integration-marketplace/src/index.ts';
import { cordisIntegrationDriver, runtimeIntegrations } from '../../../packages/kernel/src/runtime-integrations.ts';
import { packIntegration } from '../../../scripts/integration-release.ts';
import { installationIntegrationDriver } from '../../api/src/installation-integration-driver.ts';
import { scopedCustomerProviderRoute } from '../../api/src/scoped-provider-route.ts';
import { customerLaunch } from '../../control-plane/src/customer-launch.ts';
import { authorizeInstallation, bindScopedRailwayAuthorization } from '../../control-plane/src/scoped-installation-authorization.ts';
import { r2Input } from '../../../packages/contracts/src/app-provider-integrations.ts';
import { providerBindingHeader } from '../../../packages/contracts/src/scoped-provider-command.ts';
import { installationCommands } from '../src/commands.ts';
import { installationIntegrationWorker } from '../src/runtime-integrations.ts';
import type { InstallationRuntime } from '../src/runtime.ts';
import { installationTransport } from '../src/transport.ts';
import { scopedProviderDispatch } from '../src/scoped-provider-dispatch.ts';
import { registerSetup } from '../src/commands/setup.ts';
import { customerRailwayOAuth } from '../../../packages/deployments/src/hosting/customer-railway-oauth.ts';
import type { RailwayWorkspaceGrant } from '../../../packages/deployments/src/hosting/customer-railway-workspace-token.ts';
import { railwayWorkspaceTokenPurpose } from '../../../packages/workspaces/src/recovery-crypto.ts';
import type { ProviderCommand } from '../../../packages/contracts/src/scoped-provider-command.ts';

test('enables worker adapters only once their exact approved bundles load on the real worker route', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-integration-worker-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new MemoryStore();
  const state = store.runtimeIntegrations;
  const version = '0.0.0-rehearsal';
  const teamId = 'fixture-team';
  const workerKey = 'fixture-worker-key-that-stays-in-the-test';
  const server = createServer();
  const routes = new Map<string, RequestListener>();
  server.on('request', (request, reply) => {
    const handler = routes.get(request.url ?? '');
    if (handler) handler(request, reply);
    else reply.writeHead(404).end();
  });
  let admitted = false;
  const worker = installationIntegrationWorker({
    workerKey, team: teamId, directory,
    marketplace: { async browseProduct(path) {
      const release = await state.publication(path.split('/').at(-1)!);
      if (!release) return { status: 404 };
      const { manifest, bundleDigest } = release.evidence;
      if (path !== '/integrations/' + manifest.name.split('/')[1] + '/releases/' + release.id) return { status: 404 };
      return { status: 200, body: { id: release.id, package: manifest.name, version: manifest.version, bundleDigest,
        placement: admitted ? release.placement : 'spokes_only' } };
    } },
    bao: { async readCloudflareGrant() { assert.fail('Preparing an adapter must not use a Vault grant'); } },
  });
  let builtInCalls = 0;
  let githubReads = 0;
  let railwayReads = 0;
  let bucketReads = 0;
  const fixtureApp = randomUUID();
  const bao = {
    async readR2Grant() { bucketReads++; return undefined; },
    async readGithubGrant() { githubReads++; return { version: 0 }; },
    async status() { railwayReads++; return 'sealed'; },
  };
  const connection = { callback: 'https://spoke.example.test/api/v1/railway/callback', workspaceId: 'fixture-workspace' };
  const installed = {
    workerKey, team: teamId, bao, provider: { launch: {}, privateRun() {} },
    providerOptions: { connection, bao, directory, team: teamId, workerKey, marketplace: {}, sources: {} },
    sourceCommands: () => () => assert.fail('The test only uses GitHub connection status'),
    attachedBucket: () => undefined,
    runWithWorkspaceProvider: (_provider: unknown, invoke: () => Promise<void>) => invoke(),
  } as unknown as InstallationRuntime;
  const handlers = installationCommands();
  handlers.register(on => on(['github-connection-status', 'hosting-observe'], (_command, reply) => {
    builtInCalls++;
    reply(200, { provider: 'built-in' });
  }));
  const context = { infra: { providerCapability: () => installed.provider },
    server: { mountGateway(path: string, handler: RequestListener) {
      routes.set(path, handler);
      return () => routes.delete(path);
    } },
  } as unknown as KernelContext;
  const cleanup = await worker.onBoot!(context);
  const unmount = await installationTransport(installed, handlers, 'fixture', worker).onBoot!(context);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const workerUrl = 'http://127.0.0.1:' + address.port;
  const config = { workerUrl, workerKey, teamId, siteOrigin: workerUrl };
  const driver = installationIntegrationDriver(config, fetch);
  const runtime = runtimeIntegrations(state, {
    trusted: { api: cordisIntegrationDriver(), 'installation-worker': driver }, sandbox: {},
  }, () => {});
  const support = runtimeIntegrations(state, { trusted: { 'support-worker': cordisIntegrationDriver() }, sandbox: {} }, () => {});
  const unroute = scopedCustomerProviderRoute(config, store, runtime);
  const client = customerLaunch(config, fetch);
  t.after(async () => {
    runtime.close();
    support.close();
    unroute();
    if (typeof unmount === 'function') await unmount();
    if (typeof cleanup === 'function') await cleanup();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  const packages = [
    ['railway', 'volume-backup'],
    ['github', 'workflow'],
    ['cloudflare', 'object-storage'],
  ] as const satisfies ReadonlyArray<readonly [string, RuntimeIntegrationCapability]>;

  for (const [name, capability] of packages) {
    const { file, integrity } = await packIntegration(name, version, '0'.repeat(40), directory);
    const artifact = await inspectIntegrationTarball({ name: '@platfolio/' + name, version }, await readFile(join(directory, file)), integrity);
    const release = await state.retain(artifact);
    const scope = { kind: 'platform', teamId, platformId: fixtureApp } as const;
    const change = { scope, package: artifact.evidence.manifest.name, releaseId: release.id, installationRole: 'spoke',
      action: 'enable', expectedRevision: 0, changeId: randomUUID(), actorId: randomUUID() } as const;
    await state.retainPublication({ ...release, placement: 'hub_and_spokes', publisher: 'Platfolio', publishedAt: new Date().toISOString() });
    admitted = false;
    assert.equal((await runtime.change(change)).kind, 'unavailable');
    assert.equal(await state.current(scope, change.package), undefined);
    admitted = true;
    assert.equal(await runtime.available('spoke', release.id), true);
    assert.equal((await runtime.change(change)).kind, 'changed');
    assert.equal(await runtime.use(scope, change.package, 'installation-worker', capability,
      async (_binding, pin) => pin.bundleDigest), artifact.evidence.bundleDigest);
    if (name === 'github') {
      assert.deepEqual(await client.call('github-connection-status', undefined, scope.platformId),
        { ok: true, body: { status: 'pending' } });
      const direct = await fetch(workerUrl + '/launch', { method: 'POST',
        headers: { Authorization: 'Bearer ' + workerKey }, body: JSON.stringify({ action: 'github-connection-status' }) });
      assert.equal(direct.status, 503);
    }
    if (name === 'railway') {
      const target = { id: scope.platformId, teamId, provider: 'railway', name: 'starter-web' };
      const handle = await runtime.use(scope, change.package, 'installation-worker', 'hosting',
        async binding => (binding as { handle: string }).handle);
      const forged = await fetch(workerUrl + '/launch', { method: 'POST',
        headers: { Authorization: 'Bearer ' + workerKey, [providerBindingHeader]: handle! },
        body: JSON.stringify({ action: 'hosting-observe', body: { ...target, id: 'different-platform' } }) });
      assert.equal(forged.status, 503);
      assert.equal(railwayReads, 0);
      const selected = await client.call('hosting-observe', target);
      assert.equal(selected.status, 503);
      assert.equal(railwayReads, 1, 'the packaged adapter fails at the sealed Vault');
      const legacy = { id: 'railway', revision: 'fixture', authorize() { return assert.fail('the legacy installer was called'); } };
      const hub = { kind: 'team', teamId } as const;
      const warnings: string[] = [];
      const project = { id: 'fixture-project', name: 'starter-web' };
      const targetProject = {
        id: 'fixture-spoke', projectId: project.id, workspaceId: 'fixture-workspace', name: project.name, requested: ['production'] as const,
      };
      let grantedScope = 'openid email profile project:member offline_access workspace:admin';
      let tokenRequests = 0;
      let projectReads = 0;
      const authorize = bindScopedRailwayAuthorization(legacy, {
        clientId: 'fixture-client', callback: 'https://hub.example.test/integrations/railway/callback',
        templateCode: 'fixture', templateDigest: 'fixture', revision: 'fixture',
      }, runtime, async (input, init) => {
        if (input === 'https://backboard.railway.com/oauth/token') {
          tokenRequests++;
          return Response.json({ access_token: 'fixture-access', refresh_token: 'fixture-refresh', expires_in: 3600, scope: grantedScope });
        }
        assert.equal(input, 'https://backboard.railway.com/graphql/v2');
        assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer fixture-access');
        projectReads++;
        const { query } = JSON.parse(String(init?.body)) as { query: string };
        return Response.json({ data: query.includes('externalWorkspaces')
          ? { externalWorkspaces: [{ id: targetProject.workspaceId, projects: [project] }] }
          : { project: { ...project, workspaceId: targetProject.workspaceId, description: 'Platfolio installation ' + targetProject.id,
            environments: { edges: [{ node: { id: 'fixture-environment', name: 'production' } }], pageInfo: { hasNextPage: false } } } } });
      }, message => warnings.push(message));
      assert.equal(await authorizeInstallation(legacy, teamId), undefined);
      assert.equal((await runtime.change({ ...change, installationRole: 'hub', scope: hub, changeId: randomUUID() })).kind, 'changed');
      const pending = await authorizeInstallation(legacy, teamId);
      assert.equal(new URL(pending!.url).searchParams.get('client_id'), 'fixture-client');
      const projectConsent = await authorizeInstallation(legacy, teamId, targetProject);
      assert.ok(projectConsent);
      await assert.rejects(projectConsent.complete({ code: 'fixture-code', issuer: 'https://backboard.railway.com',
        state: projectConsent.state, error: '' }), /Railway did not authorize deployment/);
      assert.equal(projectReads, 0, 'a broader access scope is rejected before project lookup');
      grantedScope = 'openid email profile project:member';
      const exactConsent = await authorizeInstallation(legacy, teamId, targetProject);
      assert.ok(exactConsent);
      const grant = await exactConsent.complete({ code: 'fixture-code', issuer: 'https://backboard.railway.com', state: exactConsent.state, error: '' });
      assert.deepEqual(grant.project, { ...project, workspaceId: targetProject.workspaceId, spokeId: targetProject.id });
      assert.deepEqual(grant.workspaces, []);
      assert.equal(projectReads, 2, 'the exact project grant and environment are read back');
      assert.equal(await authorizeInstallation(legacy, 'other-team'), undefined);
      assert.equal((await runtime.change({ ...change, installationRole: 'hub', scope: hub,
        changeId: randomUUID(), action: 'disable', expectedRevision: 1 })).kind, 'changed');
      await assert.rejects(pending!.complete({ code: '', issuer: '', state: pending!.state, error: '' }), /Enable this Railway release/);
      await assert.rejects(projectConsent.complete({ code: 'private-fixture', issuer: '', state: projectConsent.state, error: '' }), /Enable this Railway release/);
      assert.deepEqual(warnings, [
        'Railway project reconnect failed: token evidence rejected',
        'Railway project reconnect failed: integration activation changed',
      ]);
      assert.equal(tokenRequests, 2, 'disabled grants do not exchange another code');
      authorize();
    }
    const digest = 'sha256:' + 'a'.repeat(64);
    const provider = 'railway';
    const target = { id: fixtureApp, teamId, name: 'starter-web', provider, workspaceId: 'fixture-workspace' };
    const appPlan = { instanceId: fixtureApp, teamId, provider, contract: '1', planHash: 'a'.repeat(64),
      manifestRef: { template: 'starter-web', version: '1' },
      environments: [{ name: 'staging', buckets: [], databases: [], domains: [], services: [{
        name: 'site', image: 'registry.example.test/platfolio-fixtures/site@' + digest, digest, replicas: 1,
        limits: { cpu: 1, memoryMB: 128 }, env: [], secrets: name === 'cloudflare'
          ? Object.keys(r2Input).map(name => ({ name, source: 'customer-held' })) : [],
      }] }] };
    const preview = { adapter: name, mode: 'preview', target, plan: appPlan };
    if (name === 'cloudflare') {
      const direct = await fetch(workerUrl + '/launch', { method: 'POST',
        headers: { Authorization: 'Bearer ' + workerKey }, body: JSON.stringify({ action: 'hosting-app-provider', body: preview }) });
      assert.equal(direct.status, 503);
      assert.equal((await client.call('hosting-app-provider', preview)).status, 422, 'the packaged adapter requires an app grant');
    }
    assert.equal((await runtime.change({ ...change, action: 'disable', expectedRevision: 1, changeId: randomUUID() })).kind, 'changed');
    assert.equal(await runtime.use(scope, change.package, 'installation-worker', capability, async () => true), undefined);
    if (name === 'cloudflare') {
      assert.equal((await client.call('hosting-app-provider', preview)).status, 503);
    }
    if (name === 'github') {
      const inherited = { kind: 'workspace' } as const;
      assert.equal((await runtime.change({ ...change, scope: inherited, changeId: randomUUID() })).kind, 'changed');
      assert.equal((await client.call('github-connection-status', undefined, scope.platformId)).status, 503);
      assert.equal(githubReads, 1);
      assert.deepEqual(await client.call('github-connection-status', undefined, 'different-platform'),
        { ok: true, body: { status: 'pending' } });
      assert.equal(await support.use(inherited, change.package, 'support-worker', 'support-issues',
        async binding => typeof (binding as { connect?: unknown }).connect), 'function');
      assert.equal((await runtime.change({ ...change, scope: inherited, changeId: randomUUID(), action: 'disable', expectedRevision: 1 })).kind, 'changed');
      assert.equal(await support.use(inherited, change.package, 'support-worker', 'support-issues', async () => true), undefined);
      assert.equal((await client.call('github-disconnect-target')).status, 409);
      assert.equal(githubReads, 3, 'explicit connection revocation can inspect the grant through the retained adapter');
    }
    if (name === 'railway') {
      assert.equal((await client.call('hosting-observe', { id: scope.platformId, teamId, provider: 'railway', name: 'starter-web' })).status, 503);
      assert.equal(railwayReads, 1);
    }
  }
  const legacyTransport = await installationTransport(installed, handlers, 'fixture').onBoot!(context);
  try {
    const stale = await fetch(workerUrl + '/launch', { method: 'POST',
      headers: { Authorization: 'Bearer ' + workerKey, [providerBindingHeader]: randomUUID() },
      body: JSON.stringify({ action: 'github-connection-status' }) });
    assert.equal(stale.status, 503, 'a worker without the feature refuses a scoped request');
  } finally {
    if (typeof legacyTransport === 'function') await legacyTransport();
  }
  assert.equal(bucketReads, 1);
  assert.equal(builtInCalls, 0);
});

test('a Server-hosted spoke uses the Railway workspace verified in Vault on its first connection', async t => {
  const teamId = 'server-spoke-team';
  const workspaceId = 'actual-railway-workspace';
  const requestKey = randomUUID();
  let grant: RailwayWorkspaceGrant | undefined;
  let revision = 0;
  let scopeReads = 0;
  const makeToken = (workspace: string): ProviderCommand => ({
    action: 'railway-workspace-token',
    body: { workspaceId: workspace, requestKey, encryptedHandoff: 'encrypted-fixture' },
  });
  const mockRailway: typeof fetch = async (_url, init) => {
    const { query, variables } = JSON.parse(String(init?.body));
    if (query.includes(' me ')) return new Response(null, { status: 401 });
    scopeReads++;
    assert.equal(typeof variables.workspaceId, 'string');
    return Response.json({ data: { apiToken: { workspaces: [{ id: workspaceId }] }, workspace: { id: workspaceId } } });
  };
  const bao = {
    async status() { return 'ready'; },
    async autoUnseal() { return; },
    async readGrant() { return { grant, version: revision }; },
    async writeGrant(candidate: RailwayWorkspaceGrant, expectedRevision: number) {
      assert.equal(expectedRevision, revision);
      grant = candidate;
      revision++;
    },
    decryptHandoff(purpose: string) {
      const expected = [workspaceId, 'unrelated-placement'].map(id => railwayWorkspaceTokenPurpose({
        teamId, workspaceId: id, requestKey,
      }));
      assert.ok(expected.includes(purpose));
      return 'fixture-railway-token';
    },
  };
  const worker = {
    team: teamId, bao, provider: { launch: {}, privateRun() {} },
    providerOptions: { connection: { callback: 'https://spoke.example.test/api/v1/railway/callback', workspaceId: '' }, bao },
    attachedBucket: () => undefined,
    runWithWorkspaceProvider: (_provider: unknown, invoke: () => Promise<void>) => invoke(),
  } as unknown as InstallationRuntime;
  const binding = {
    createSpoke: (options: InstallationRuntime['providerOptions']) => ({
      oauth: customerRailwayOAuth(options.connection, options.bao, mockRailway),
      hosting: {},
    }),
  };
  const kernel = await createKernel();
  t.after(() => disposeKernel(kernel));
  const dispatch = scopedProviderDispatch(worker, kernel.deploymentDependencies);
  async function connect(workspace: string) {
    let result: unknown;
    await dispatch({ installation: binding }, 'approved-railway', 'installation', 'fixture-digest', makeToken(workspace),
      (status, body) => { result = { status, body }; });
    return result;
  }
  const setup = installationCommands();
  setup.register(on => registerSetup(on, { ...worker, oauth: worker.provider.oauth }, true));
  async function observedTarget() {
    let target: string | undefined;
    await setup.dispatch({ action: 'setup' }, (_, body) => { target = (body as { railwayTarget?: string }).railwayTarget; });
    return target;
  }
  assert.equal(await observedTarget(), undefined);
  assert.deepEqual(await connect('unrelated-placement'), { status: 200, body: 'refused' });
  assert.equal(grant, undefined);
  assert.deepEqual(await connect(workspaceId), { status: 200, body: 'verified' });
  assert.equal(await observedTarget(), workspaceId);
  assert.deepEqual(await connect('unrelated-placement'), { status: 200, body: 'refused' });
  assert.equal(revision, 1);
  assert.equal(scopeReads, 2, 'a replacement cannot probe or change the pinned workspace');
});
