import { composePublicationWorker, publicationRegistry, verifyComposePublication } from './fixtures/compose-publication-acceptance.ts';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createIdentityFixture, dropSchema, marketplacePlatformDescriptorDigest, physicalServiceName, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import type { components } from '@platfolio/api-contract/product-types';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';
import { defaultsRepoResponse, defaultsRepository, verifyMaintainerHosting } from './fixtures/maintainer-hosting.ts';
import { draftCompose, verifyComposeInclude, verifyComposeMappingMcp } from './fixtures/compose-draft.ts';
import { verifyComposePlacement } from './fixtures/compose-placement.ts';
import { fixtureOciAcquisition } from './fixtures/oci-acquisition.ts';
import { retentionWorker, verifyRetention } from './fixtures/retention-acceptance.ts';
import { verifyFirstDeployment } from './fixtures/deployment-acceptance.ts';
import { prepareInboxRules, verifyManagedDatabaseHealth, verifyNotificationInbox } from './fixtures/notification-inbox-acceptance.ts';
import { checkReviewedVariable, secretWorker, verifyConfiguration, verifyConfigurationDeployment, verifyPlacedSecret } from './fixtures/configuration-acceptance.ts';
import { verifyAppDomains, verifyAppHealth } from './fixtures/app-domain-acceptance.ts';
import { coldDeploymentFixture } from './fixtures/cold-deployment-acceptance.ts';
import { stagedReleaseWorker } from './fixtures/staged-release-worker.ts';
import { verifyRetainedLifecycle } from './fixtures/retained-lifecycle-acceptance.ts';
import { sharedServiceWorker, verifySharedServiceDeployment } from './fixtures/shared-service-deployment.ts';
import { verifyServiceDrafts } from './fixtures/service-draft-acceptance.ts';
import { fixtureBuildRegistry, proveRegistryReport, verifySourceBuild } from './fixtures/source-build-acceptance.ts';
import { newerSourceCommit, sourceComposeForBuild, sourcePromotionProvider, verifySourcePromotion } from './fixtures/source-promotion.ts';
import { checkpointWorker, verifyCheckpoint } from './fixtures/checkpoint-acceptance.ts';
import { verifyAppRemoval } from './fixtures/app-removal-acceptance.ts';
import { withRemovalBindingFixture } from '../../../packages/contracts/test/removal-binding-fixture.ts';
import { workerProcessing } from '@platfolio/deployments/worker-processing';
import { redeployReportingWorker, verifyWorkerProcessing } from './fixtures/worker-processing-acceptance.ts';

const database = process.env.PLATFOLIO_DB_URL;
test('Compose drafts and independent hosting settings survive restart and share authorization across REST and MCP', { skip: !database }, async (t) => {
  const identity = createIdentityFixture();
  const buildIdentity = createIdentityFixture();
  const schema = 'app_drafts_' + randomUUID().replaceAll('-', '');
  process.env.PLATFOLIO_DB_SCHEMA = schema;
  process.env.PLATFOLIO_DB_MIGRATE = 'true';
  const teamId = 'draft-team-' + randomUUID();
  const workerUrl = 'http://127.0.0.1:6001';
  const workerKey = 'local-test-worker-key-at-least-thirty-two-characters';
  const env = { PLATFOLIO_INSTALLATION_ID: 'draft-spoke-fixture', PLATFOLIO_DEPLOY_PROFILE: 'spoke',
    PLATFOLIO_CROSS_SPOKE_SERVICES: 'on',
    PLATFOLIO_MARKETPLACE_ARTIFACT_ORIGIN: 'https://' + publicationRegistry,
    PLATFOLIO_API_ORIGIN: 'https://spoke-api.fixture.test', PLATFOLIO_SITE_ORIGIN: 'https://spoke.fixture.test',
    PLATFOLIO_ALLOWED_ORIGINS: 'https://spoke.fixture.test', PLATFOLIO_LAUNCH_TEAM: teamId,
    PLATFOLIO_LAUNCH_WORKER_URL: workerUrl, PLATFOLIO_LAUNCH_WORKER_KEY: workerKey,
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', HOST: '127.0.0.1', PORT: '0' };
  const config = configFromEnv(env);
  const releaseId = 'fixture-starter-0.1.0';
  const descriptor = { platformId: 'fixture-starter', version: '0.1.0',
    source: { repo: 'platfolio-fixtures/source-fixture', revision: 'a'.repeat(40) },
    installer: 'compose-source@1' as const, images: [] };
  const descriptorDigest = marketplacePlatformDescriptorDigest(descriptor);
  const evidence = { id: 'fixture-acquisition', teamId: 'fixture-hub-team', acquiredAt: new Date().toISOString() };
  const productReceipt: components['schemas']['Receipt'] = { ...evidence, releaseId,
    pin: { kind: 'source', digest: 'sha256:' + descriptorDigest, composeDigest: 'sha256:' + createHash('sha256').update(draftCompose).digest('hex'),
      sourceCommit: descriptor.source.revision } };
  const oci = fixtureOciAcquisition({ staging: true, requireSecret: true, recovery: true });
  const shared = fixtureOciAcquisition({ shared: true });
  const retention = retentionWorker(oci);
  const checkpoint = checkpointWorker();
  let imageChecks = 0;
  let imagesVerified = false;
  let marketplaceCalls = 0;
  let starterInspections = 0;
  let starterPushes = 0;
  let buildDispatches = 0;
  let starterBuildCompleted = false;
  const verifyBuildRegistry = fixtureBuildRegistry();
  const sourceProvider = sourcePromotionProvider('starter');
  const publicationWorker = composePublicationWorker(teamId);
  let productionBuild = false;
  let confirmPush = false;
  const sharedWorker = sharedServiceWorker(teamId, shared, workerKey);
  const cold = coldDeploymentFixture();
  const delivery = stagedReleaseWorker(oci, cold, true);
  const secretPlacement = secretWorker(teamId);
  let workspace = 'fixture-hosting-target';
  const starterTarget = { repository: 'platfolio-fixtures/approved-destination', repositoryId: 96, branch: 'main' };
  const starterCommit = 'a1'.repeat(20);
  const starterTree = 'b1'.repeat(20);
  let marketplaceOnline = true;
  let sharedServiceCatalog: components['schemas']['ServiceContractPage'] | undefined;
  const publicationRequests: unknown[] = [];
  const keys: typeof fetch = async (input, init) => {
    if (String(input) === env.PLATFOLIO_IDENTITY_JWKS_URI) return Response.json({ keys: [identity.jwk] });
    if (String(input) === 'https://token.actions.githubusercontent.com/.well-known/jwks') return Response.json({ keys: [buildIdentity.jwk] });
    assert.equal(String(input), workerUrl + '/launch');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + workerKey);
    const command = JSON.parse(String(init?.body));
    const publication = publicationWorker.reply(command);
    if (publication) return publication;
    if (command.action === 'github-compose-source') return command.body.repository === defaultsRepository
      ? defaultsRepoResponse(command.body) : sourceComposeForBuild(command.body, starterTarget.repository);
    if (command.action === 'github-build-dispatch') {
      assert.equal(command.body.repository, starterTarget.repository);
      assert.equal(command.body.commit, productionBuild ? newerSourceCommit : starterCommit);
      buildDispatches++;
      if (productionBuild) return sourceProvider.run(command.body.buildId);
      return Response.json(command.body.attempt === 1 ? { state: 'unconfirmed' } : { state: 'running', runId: 2, repositoryId: 123 });
    }
    if (command.action === 'github-build-observe') {
      if (productionBuild) return sourceProvider.run(command.body.buildId, true);
      if (command.body.attempt === 1) return Response.json({ state: 'failed', runId: 1, repositoryId: 123 });
      return Response.json({ state: starterBuildCompleted ? 'built' : 'running', runId: 2, repositoryId: 123 });
    }
    if (command.action === 'registry-verify-build') return verifyBuildRegistry(command.body);
    if (command.action === 'setup') {
      return Response.json({ openBao: 'ready', railway: 'connected', railwayTarget: workspace });
    }
    const delivered = checkpoint.reply(command) ?? secretPlacement.reply(command) ?? sourceProvider.reply(command) ??
      await sharedWorker.reply(command) ?? delivery.reply(command, teamId);
    if (delivered) return delivered;
    if (command.action === 'github-starter-inspect') {
      assert.equal(command.body.sourceRepository, descriptor.source.repo);
      assert.equal(command.body.repository, starterTarget.repository);
      assert.equal(command.body.commit, descriptor.source.revision);
      starterInspections++;
      return Response.json({ destination: starterTarget, commit: starterCommit, tree: starterTree,
        compose: draftCompose, workflows: ['.github/workflows/build.yaml'] });
    }
    if (command.action === 'github-starter-publish') {
      assert.equal(command.body.source.commit, descriptor.source.revision);
      assert.deepEqual(command.body.expected, { destination: starterTarget, commit: starterCommit, tree: starterTree });
      starterPushes++;
      return confirmPush ? Response.json({ commit: starterCommit }) : new Response(null, { status: 409 });
    }
    if (command.action === 'marketplace-verify-receipt') {
      assert.equal(command.body.target.teamId, teamId);
      if (command.body.receipt.id === shared.receipt.id) {
        assert.deepEqual(command.body.receipt, shared.acquisition);
        return Response.json({ verified: true });
      }
      assert.deepEqual(command.body.receipt, oci.acquisition);
      imageChecks++;
      return Response.json({ verified: imagesVerified });
    }
    if (command.action === 'registry-release-status' || command.action === 'registry-release-sync') {
      assert.deepEqual(command.body, oci.acquisition);
      return retention.respond(command.action === 'registry-release-sync' ? 'sync' : 'status');
    }
    if (command.action === 'marketplace-shared-services') {
      if (!sharedServiceCatalog) return new Response(null, { status: 404 });
      const { serviceId } = command.body;
      return Response.json({ items: sharedServiceCatalog.items.filter(({ id }) => !serviceId || id === serviceId) });
    }
    if (command.action === 'marketplace-managed-status') {
      return Response.json(sharedServiceCatalog ? { state: 'connected', hubTeamId: 'fixture-hub-team' } : { state: 'unconnected' });
    }
    if (command.action === 'marketplace-publish-service') {
      publicationRequests.push(command.body);
      const { serviceId: id, name, version, capability, audience, availability } = command.body.advertisement;
      return Response.json({ id, name: publicationRequests.length === 1 ? 'Mismatched name' : name,
        version, capability, audience, availability, publicationState: 'published' });
    }
    if (command.action === 'marketplace-product-browse') {
      if (!marketplaceOnline) return new Response(null, { status: 503 });
      if (command.body.path === '/system') {
        return Response.json({ id: 'fixture-hub', role: 'hub', name: 'Platfolio', origin: 'https://hub.example.test', capabilities: ['marketplace'] });
      }
      const item = { id: descriptor.platformId, slug: 'fixture-starter', title: 'Fixture Starter', kind: 'starter_template',
        publisher: { displayName: 'Fixture Publisher', handle: 'fixture-publisher', public: true },
        status: 'published', summary: 'A source starter for the release receipt test.', latestReleaseId: releaseId };
      if (command.body.path === '/platforms') {
        return Response.json({ items: [item, { ...item, id: 'private-listing', title: 'Hidden Fixture Starter', status: 'unlisted' }] });
      }
      return command.body.path === '/platforms/' + descriptor.platformId ? Response.json(item) : new Response(null, { status: 404 });
    }
    if (command.action === 'marketplace-product-acquire' && command.body.releaseId === oci.receipt.releaseId) {
      return Response.json(oci);
    }
    if (command.action === 'marketplace-product-acquire' && command.body.releaseId === shared.receipt.releaseId) {
      return Response.json(shared);
    }
    assert.equal(command.action, 'marketplace-product-acquire');
    assert.equal(command.body.releaseId, releaseId);
    marketplaceCalls++;
    if (!marketplaceOnline) return new Response(null, { status: 503 });
    return Response.json({ receipt: productReceipt, acquisition: { ...evidence, variant: 'starter-template',
      release: { ...descriptor, descriptorDigest } } });
  };
  const start = () => boot(config, keys, [productGateway(config, env, keys)]);
  let running: Awaited<ReturnType<typeof start>> | undefined = await start();
  const localOrigin = () => 'http://127.0.0.1:' + running!.address.port;
  const client = () => createProductClient({ baseUrl: localOrigin() + '/api/v2' });
  const auth = (subject: string, azp = 'platfolio-web') => ({
    Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', extra: { azp } }),
  });
  let closeMcp: (() => Promise<void>) | undefined;
  t.after(async () => { await closeMcp?.(); await running?.stop(); await dropSchema(database!, schema); });

  const owner = await running.ctx.store.resolvePerson({ issuer: identity.issuer, subject: 'draft-owner' });
  assert.ok(owner.ok);
  const team = await running.ctx.store.seedInstallationTeam({ id: teamId, personId: owner.value.person.id,
    name: 'draft-workspace', displayName: 'Draft workspace' });
  assert.ok(team.ok);
  const catalogSearch = (subject: string) => client().GET('/search', { headers: auth(subject),
    params: { query: { q: 'fixture starter', scope: 'marketplace' } } });
  const catalogHit = await catalogSearch('draft-owner');
  assert.equal(catalogHit.response.status, 200);
  assert.deepEqual(catalogHit.data?.items.map(({ id }) => id), [descriptor.platformId]);
  assert.equal(catalogHit.data?.items[0]?.link.href, 'https://hub.example.test/marketplace/' + descriptor.platformId);
  assert.equal((await catalogSearch('outside-team')).response.status, 404);
  const text = draftCompose;
  const input = { slug: 'starter-web', displayName: 'Starter Web',
    source: { kind: 'compose_document' as const, filename: 'compose.yaml', text } };
  const requestKey = randomUUID();
  const prepare = (headers = auth('draft-owner'), source = input.source) => client().POST('/teams/{teamId}/apps', { headers,
    params: { path: { teamId }, header: { 'Idempotency-Key': requestKey } }, body: { ...input, source } });
  assert.equal((await prepare(auth('outside-team'))).response.status, 404);
  const inlineCredential = text.replace('${DATABASE_URL}', 'postgres://user:fixture-inline-value@db/name');
  assert.equal((await prepare(auth('draft-owner'), { ...input.source, text: inlineCredential })).response.status, 422);
  const [first, replay] = await Promise.all([prepare(), prepare()]);
  assert.equal(first.response.status, 202, JSON.stringify(first.error));
  assert.ok(first.data?.scope.appId);
  assert.equal(replay.data?.id, first.data.id);
  assert.equal((await prepare(auth('draft-owner'), { ...input.source, text: text + '# altered' })).response.status, 409);
  const appId = first.data.scope.appId;
  const path = { teamId, appId };
  const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
  const receiptKey = randomUUID();
  const acquire = (subject = 'draft-owner', selected = releaseId) => client().POST('/teams/{teamId}/receipts', {
    headers: auth(subject), params: { path: { teamId }, header: { 'Idempotency-Key': receiptKey } },
    body: { releaseId: selected },
  });
  assert.equal((await acquire('outside-team')).response.status, 404);
  assert.equal(marketplaceCalls, 0);
  const acquired = await acquire();
  assert.equal(acquired.response.status, 201, JSON.stringify(acquired.error));
  assert.deepEqual(acquired.data, { ...productReceipt, teamId, platformTitle: 'Fixture Starter', version: descriptor.version });
  assert.equal((await acquire('draft-owner', 'different-release')).response.status, 409);
  assert.equal(marketplaceCalls, 1);
  marketplaceOnline = false;
  assert.equal((await catalogSearch('draft-owner')).response.status, 503);
  await running.stop();
  running = undefined;
  running = await start();

  assert.deepEqual((await acquire()).data, acquired.data);
  const receiptPath = { teamId, receiptId: evidence.id };
  const readReceipt = (subject = 'draft-owner') => client().GET('/teams/{teamId}/receipts/{receiptId}',
    { headers: auth(subject), params: { path: receiptPath } });
  assert.deepEqual((await readReceipt()).data, acquired.data);
  assert.equal((await readReceipt('outside-team')).response.status, 404);
  assert.equal(marketplaceCalls, 1);

  const operation = await client().GET('/operations/{operationId}', { headers: auth('draft-owner'),
    params: { path: { operationId: first.data.id } } });
  assert.equal(operation.response.status, 202);
  assert.equal(operation.response.headers.get('location'), first.data.link.href);
  assert.deepEqual(operation.data, first.data);
  const resolution = await client().GET('/teams/{teamId}/app-addresses/{appSlug}', { headers: auth('draft-owner'),
    params: { path: { teamId, appSlug: input.slug } } });
  assert.equal(resolution.data?.id, appId);
  const definition = await client().GET('/teams/{teamId}/apps/{appId}/deployment-definition', {
    headers: auth('draft-owner'), params: { path } });
  assert.equal(definition.data?.definitionDigest, digest);
  assert.deepEqual(definition.data?.services.map(({ name, containerPorts, inputs, volumes }) => ({ name, containerPorts, inputs, volumes })), [
    { name: 'web', containerPorts: [8080], inputs: ['DATABASE_URL'], volumes: [] },
    { name: 'db', containerPorts: [], inputs: [], volumes: ['data'] },
  ]);
  assert.doesNotMatch(JSON.stringify(definition.data), /Source file is shown unchanged/);

  const raw = (headers: ReturnType<typeof auth>) => client().GET('/teams/{teamId}/apps/{appId}/deployment-definition/compose', {
    headers, params: { path } });
  assert.equal((await raw(auth('outside-team'))).response.status, 404);
  assert.equal((await raw(auth('draft-owner', 'non-browser-client'))).response.status, 403);
  assert.deepEqual((await raw(auth('draft-owner'))).data, { source: { filename: 'compose.yaml', digest }, text });

  const environment = { ...path, environment: 'production' };
  const configurationPath = '/teams/{teamId}/apps/{appId}/environments/{environment}/configuration' as const;
  const readConfiguration = (subject = 'draft-owner') => client().GET(configurationPath, {
    headers: auth(subject), params: { path: environment },
  });
  const readMappings = (target = environment, subject = 'draft-owner') =>
    client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings',
      { headers: auth(subject), params: { path: target } });
  assert.equal((await readMappings()).response.status, 404);
  const createEnvironment = (key: string) => client().POST('/teams/{teamId}/apps/{appId}/environments', {
    headers: auth('draft-owner'), params: { path, header: { 'Idempotency-Key': key } }, body: { name: 'production' },
  });
  const environmentKey = randomUUID();
  const created = await createEnvironment(environmentKey);
  assert.equal(created.response.status, 201);
  assert.deepEqual((await readConfiguration()).data, { nonsecretValues: [], secrets: [] });
  assert.equal((await readConfiguration('outside-team')).response.status, 404);
  assert.equal(created.data?.state, 'unconfigured');
  assert.deepEqual((await createEnvironment(environmentKey)).data, created.data);
  assert.equal((await createEnvironment(randomUUID())).response.status, 409);
  const before = await readMappings();
  assert.equal(before.data?.mappings.definitionDigest, digest);
  assert.equal(before.response.headers.get('etag'), before.data?.revision);
  assert.ok(before.data?.revision);
  const mapping: components['schemas']['HostingMappings'] = { definitionDigest: digest, services: [
    { service: 'web', runtime: 'container' as const, exposure: 'https' as const, containerPort: 8080, volumes: [],
      sharedIdentity: true,
      inputs: [{ input: 'DATABASE_URL', source: 'resource' as const, service: 'db', output: 'connection_url' as const },
        { input: 'OIDC_APP_ACCOUNTS', source: 'variable' as const, name: 'OIDC_APP_ACCOUNTS' }] },
    { service: 'db', runtime: 'managed_postgres' as const, exposure: 'private' as const, inputs: [],
      volumes: [{ volume: 'data', storage: 'new' as const }] },
  ] };
  const saveMappings = (revision: string, key: string, body = mapping, subject = 'draft-owner') =>
    client().PUT('/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings', {
      headers: auth(subject), params: { path: environment, header: { 'Idempotency-Key': key, 'If-Match': revision } }, body,
    });
  const revision = before.data.revision;
  const wrongDefinition = 'sha256:' + '0'.repeat(64);
  assert.equal((await saveMappings(revision, randomUUID(), { ...mapping, definitionDigest: wrongDefinition })).response.status, 412);
  assert.equal((await saveMappings(revision, randomUUID(), { ...mapping, services: [
    { ...mapping.services[0]!, containerPort: 53 },
  ] })).response.status, 422);
  assert.deepEqual((await readMappings()).data, before.data);
  assert.equal((await saveMappings(revision, randomUUID(), mapping, 'outside-team')).response.status, 404);
  assert.equal((await saveMappings(revision, randomUUID(), { ...mapping, connectionId: 'another-team-connection' })).response.status, 422);
  const competingKey = randomUUID();
  const [saved, stale] = await Promise.all([saveMappings(revision, environmentKey), saveMappings(revision, competingKey)]);
  const [success, conflict, winningKey] = saved.response.ok ? [saved, stale, environmentKey] : [stale, saved, competingKey];
  assert.equal(success.response.status, 200);
  assert.equal(conflict.response.status, 412);
  assert.deepEqual(success.data?.mappings, mapping);
  assert.equal(success.response.headers.get('etag'), success.data?.revision);
  await running.stop();
  running = undefined;
  running = await start();
  const reopenedMappings = (await readMappings()).data!;
  assert.deepEqual(reopenedMappings, { ...success.data, managedDatabases: [
    { name: 'db', kind: 'postgres', origin: 'hosting_mapping', consumers: [
      { service: 'web', input: 'DATABASE_URL', output: 'DATABASE_URL' },
    ] },
  ] });
  assert.deepEqual((await saveMappings(revision, winningKey)).data, success.data);
  assert.equal((await saveMappings(revision, winningKey, { ...mapping, services: [] })).response.status, 409);
  assert.equal((await readMappings(environment, 'outside-team')).response.status, 404);
  assert.deepEqual((await raw(auth('draft-owner'))).data?.text, text);

  const ociOrder = await client().POST('/teams/{teamId}/receipts', {
    headers: auth('draft-owner'), params: { path: { teamId }, header: { 'Idempotency-Key': randomUUID() } },
    body: { releaseId: oci.receipt.releaseId },
  });
  assert.equal(ociOrder.response.status, 201);
  const ociKey = randomUUID();
  const prepareOci = (version = oci.receipt.releaseId) => client().POST('/teams/{teamId}/apps', {
    headers: auth('draft-owner'), params: { path: { teamId }, header: { 'Idempotency-Key': ociKey } },
    body: { slug: 'oci-starter-web', displayName: 'OCI Starter Web', source: {
      kind: 'acquisition', receiptId: oci.receipt.id, releaseId: version,
    } },
  });
  assert.equal((await prepareOci('another-release')).response.status, 404);
  assert.equal(imageChecks, 0);
  assert.equal((await prepareOci()).response.status, 503);
  imagesVerified = true;
  const verified = await prepareOci();
  assert.equal(verified.response.status, 202, JSON.stringify(verified.error));
  assert.ok(verified.data?.scope.appId);
  assert.equal(verified.data.state, 'succeeded');
  assert.deepEqual((await prepareOci()).data, verified.data);
  assert.equal(imageChecks, 2);
  const ociPath = { teamId, appId: verified.data.scope.appId };
  const ociDefinition = await client().GET('/teams/{teamId}/apps/{appId}/deployment-definition',
    { headers: auth('draft-owner'), params: { path: ociPath } });
  assert.equal(ociDefinition.data?.sourceKind, 'acquisition');
  assert.equal(ociDefinition.data?.releaseId, oci.receipt.releaseId);
  assert.equal(ociDefinition.data?.definitionDigest, oci.receipt.pin.kind === 'release' ? oci.receipt.pin.recipeDigest : '');
  assert.deepEqual(ociDefinition.data?.services, [{ name: 'web', source: 'release', containerPorts: [8080], volumes: [], inputs: [] }]);
  const ociSource = await client().GET('/teams/{teamId}/apps/{appId}/deployment-definition/compose',
    { headers: auth('draft-owner'), params: { path: ociPath } });
  assert.equal(ociSource.response.status, 404);
  assert.equal(oci.receipt.pin.kind, 'release');
  const recipePath = '/teams/{teamId}/apps/{appId}/deployment-definition/recipe';
  const params = { path: ociPath, query: { definitionDigest: oci.receipt.pin.recipeDigest } };
  const recipe = await client().GET(recipePath, { headers: auth('draft-owner'), params });
  const bundle = oci.acquisition.release.bundle!;
  assert.equal(recipe.response.status, 200, JSON.stringify(recipe.error));
  assert.equal(recipe.response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(recipe.data, { releaseId: oci.receipt.releaseId, version: oci.acquisition.release.version,
    definitionDigest: oci.receipt.pin.recipeDigest, compose: bundle.compose, inventory: bundle.inventory,
    configuration: bundle.deployment!.configuration, images: [{ service: 'web', reference: oci.acquisition.release.images[0] }] });
  assert.equal((await client().GET(recipePath, { headers: auth('draft-owner', 'not-web'), params })).response.status, 403);
  assert.equal((await client().GET(recipePath, { headers: auth('draft-owner'),
    params: { ...params, query: { definitionDigest: 'sha256:' + 'c'.repeat(64) } } })).response.status, 404);
  const ociApp = await client().GET('/teams/{teamId}/apps/{appId}', { headers: auth('draft-owner'), params: { path: ociPath } });
  assert.equal(ociApp.data?.kind, 'hosted_application');
  assert.deepEqual(ociApp.data?.source, oci.receipt.pin);
  const mcp = new Client({ name: 'compose-draft-fixture', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  closeMcp = () => mcp.close();
  const credential = signToken(identity, { subject: 'draft-owner', audience: env.PLATFOLIO_API_ORIGIN + '/mcp',
    scope: 'platfolio.user apps:read apps:write acquisition:read acquisition:write deployment:plan deployment:read plan:read plan:cancel plan:retry signals:read system:read domains:read domains:plan recovery:read bindings:plan discovery:read publisher:plan publisher:read' });
  await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', localOrigin()), {
    requestInit: { headers: { Authorization: 'Bearer ' + credential } },
  }));
  const tools = (await mcp.listTools()).tools;
  await verifyComposePlacement(client(), mcp, teamId, auth('draft-owner'));
  assert.ok(tools.every(({ name }) => name !== 'platfolio_get_app_compose_source' &&
    name !== 'platfolio_get_app_release_recipe' && !name.includes('registry_key')));
  const keyPath = { teamId };
  const issueRequest = { params: { path: keyPath, header: { 'Idempotency-Key': randomUUID() } },
    body: { repository: 'starter-web/ci', access: 'pull' as const, expiresAt: new Date(Date.now() + 60_000).toISOString() } };
  assert.equal((await client().POST('/teams/{teamId}/registry/keys',
    { ...issueRequest, headers: auth('draft-owner', 'automation-client') })).response.status, 403);
  assert.equal((await client().POST('/teams/{teamId}/registry/keys',
    { ...issueRequest, headers: auth('outside-team') })).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_prepare_app_draft', arguments: { teamId, requestKey, input } })).structuredContent,
    { ok: true, result: first.data });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_app_deployment_definition', arguments: path })).structuredContent,
    { ok: true, result: definition.data });
  await verifyComposeMappingMcp(mcp, environment, reopenedMappings);
  await verifyComposeInclude(client(), mcp, teamId, auth('draft-owner'));
  await verifyMaintainerHosting(client(), mcp, teamId, auth('draft-owner'));
  const previewPath = '/teams/{teamId}/apps/{appId}/environments/{environment}/plans' as const;
  const previewKey = randomUUID();
  const intent = { action: 'deploy' as const, hostingConnectionId: 'railway' };
  const preview = (target = environment, subject = 'draft-owner', key = previewKey) => client().POST(previewPath, {
    headers: auth(subject), params: { path: target, header: { 'Idempotency-Key': key } }, body: intent,
  });
  assert.equal((await preview(environment, 'outside-team')).response.status, 404);
  const blocked = await preview();
  assert.equal(blocked.response.status, 201);
  assert.ok(blocked.data?.blockers.some(({ code }) => code === 'artifact_verification_failed'), JSON.stringify(blocked.data));
  const reviewPath = { planId: blocked.data!.id };
  assert.deepEqual((await client().GET('/plans/{planId}', {
    headers: auth('draft-owner'), params: { path: reviewPath },
  })).data, blocked.data);
  assert.equal((await client().GET('/plans/{planId}', {
    headers: auth('outside-team'), params: { path: reviewPath },
  })).response.status, 404);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_deployment', arguments: {
    ...environment, requestKey: previewKey, input: intent,
  } })).structuredContent, { ok: true, result: blocked.data });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_plan', arguments: reviewPath })).structuredContent,
    { ok: true, result: blocked.data });
  assert.equal((await client().POST('/plans/{planId}/approvals', {
    headers: auth('draft-owner'), params: { path: reviewPath, header: { 'Idempotency-Key': randomUUID() } },
    body: { digest: blocked.data!.digest },
  })).response.status, 422);
  assert.equal((await client().POST('/teams/{teamId}/apps/{appId}/environments', {
    headers: auth('draft-owner'), params: { path: ociPath, header: { 'Idempotency-Key': randomUUID() } }, body: { name: 'production' },
  })).response.status, 201);
  const ociEnvironment = { ...ociPath, environment: 'production' };
  const ociMappings = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/hosting-mappings', {
    headers: auth('draft-owner'), params: { path: ociEnvironment },
  });
  assert.deepEqual(ociMappings.data?.managedDatabases, [{ name: 'app-db', kind: 'postgres', origin: 'release', consumers: [] }]);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_hosting_mappings', arguments: ociEnvironment })).structuredContent,
    { ok: true, result: ociMappings.data });
  await verifyConfiguration(client(), mcp, { ...ociPath, environment: 'production' }, auth);
  const ociPreview = await preview({ ...ociPath, environment: 'production' }, 'draft-owner', randomUUID());
  assert.equal(ociPreview.response.status, 201);
  assert.deepEqual(ociPreview.data?.blockers, []);
  assert.deepEqual(ociPreview.data?.proposed, oci.receipt.pin);
  await checkReviewedVariable(running!.ctx.store, ociPreview.data!.id, owner.value.person.id);
  assert.deepEqual(ociPreview.data?.services, [{ service: 'web', kind: 'web', change: 'create', public: true,
    imageDigest: oci.receipt.pin.images?.[0]?.digest }, { service: 'app-db', kind: 'storage', change: 'create' }]);
  const inboxScope = { ...ociPath, environment: 'production' };
  await prepareInboxRules(client(), auth('draft-owner'), inboxScope);
  const reviewer = await running!.ctx.store.resolvePerson({ issuer: identity.issuer, subject: 'deployment-reviewer' });
  assert.ok(reviewer.ok);
  assert.ok((await running!.ctx.store.putTeamMember({ teamId, personId: reviewer.value.person.id, role: 'member' })).ok);
  retention.complete();
  const deployed = await verifyFirstDeployment({ plan: ociPreview.data!, pin: ociPreview.data!.proposed!, receiptId: oci.receipt.id, client, auth, mcp,
    setWorkspace: (target) => { workspace = target; }, deploymentAttempts: delivery.deploymentAttempts, cold, delivery,
    withWorkerHeld: (appId, run) => running!.ctx.store.withAppDeploymentExecution(appId, async () => { await run(); return true; }) });
  await verifyNotificationInbox(running!.ctx.store, client(), auth('draft-owner'), auth('outside-team'), inboxScope);
  await verifyPlacedSecret(client(), mcp, { ...ociPath, environment: 'production' }, auth, secretPlacement.writes);
  await verifyAppDomains(client(), mcp, { ...ociPath, environment: 'production' }, auth, delivery.health);
  await verifyAppHealth(client(), mcp, inboxScope, auth, delivery.health);
  await verifyManagedDatabaseHealth(running!.ctx.store, client(), mcp, auth('draft-owner'), auth('outside-team'), inboxScope);
  await verifyRetainedLifecycle({ client, mcp, path: { ...ociPath, environment: 'staging' }, owner: auth('draft-owner'),
    outside: auth('outside-team'), worker: delivery.lifecycle, store: running!.ctx.store, personId: owner.value.person.id });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_receipt', arguments: receiptPath })).structuredContent,
    { ok: true, result: acquired.data });
  assert.doesNotMatch(JSON.stringify((await readReceipt()).data), /fixture-hub-team|source-fixture/);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_app_deployment_definition', arguments: ociPath })).structuredContent,
    { ok: true, result: ociDefinition.data });
  assert.doesNotMatch(JSON.stringify(ociDefinition.data), /ghcr\.io|x-platfolio/);
  const { deploymentId: reportedDeployment, ...processingScope } = await verifySharedServiceDeployment({
    client, mcp, owner: auth('draft-owner'), outside: auth('outside-team'),
    teamId, release: shared.receipt, worker: sharedWorker });
  await verifyServiceDrafts(client(), processingScope, inboxScope, auth, mcp, (catalog) => { sharedServiceCatalog = catalog; }, publicationRequests);
  const reports = workerProcessing(running!.ctx.store, env.PLATFOLIO_INSTALLATION_ID, teamId, workerKey);
  const otherSpokeReports = workerProcessing(running!.ctx.store, 'different-spoke-fixture', teamId, workerKey);
  const reportWrites = sharedWorker.provider.writtenVariables.filter(({ name }) =>
    name === 'WORKER_REPORT_URL' || name === 'WORKER_REPORT_TOKEN');
  assert.deepEqual(reportWrites.map(({ name }) => name), ['WORKER_REPORT_URL', 'WORKER_REPORT_TOKEN']);
  const [deliveryUrl, deliveryToken] = reportWrites;
  assert.equal(deliveryUrl?.value, env.PLATFOLIO_API_ORIGIN + '/api/v2/worker/processing-report');
  assert.equal(deliveryToken?.serviceId, [...sharedWorker.provider.services.values()]
    .find(({ name }) => name === physicalServiceName('queue', processingScope.environment))?.id);
  assert.ok(reportWrites.every(({ skipDeploys }) => skipDeploys));
  assert.ok(deliveryToken?.value);
  const processingEvidence = await verifyWorkerProcessing({ client: client(), mcp, scope: processingScope,
    owner: auth('draft-owner'), outside: auth('outside-team'), credential: deliveryToken.value,
    wrongSpoke: otherSpokeReports.issue(reportedDeployment, 'queue'), missingService: reports.issue(reportedDeployment, 'unassigned') });
  const toolMapping = await mcp.callTool({ name: 'platfolio_set_hosting_mappings', arguments: {
    ...environment, requestKey: randomUUID(), revision: success.data!.revision,
    input: { ...mapping, services: [] },
  } });
  assert.equal(toolMapping.isError, false);
  const blank = (await readMappings()).data;
  assert.deepEqual(blank?.mappings.services, []);
  assert.equal((await preview()).response.status, 409);
  const toolRestore = await mcp.callTool({ name: 'platfolio_set_hosting_mappings', arguments: {
    ...environment, requestKey: randomUUID(), revision: blank!.revision, input: mapping,
  } });
  assert.equal(toolRestore.isError, false);
  assert.deepEqual((await readMappings()).data?.mappings, mapping);
  const starterKey = randomUUID();
  const starterInput = { slug: 'my-starter-web', displayName: 'My Starter Web',
    source: { kind: 'starter' as const, connectionId: 'github', repository: starterTarget.repository, releaseId } };
  const starter = await mcp.callTool({ name: 'platfolio_prepare_app_draft',
    arguments: { teamId, requestKey: starterKey, input: starterInput } });
  assert.equal(starter.isError, false);
  const waiting = (starter.structuredContent as { result: components['schemas']['Operation'] }).result;
  assert.equal(waiting.state, 'waiting');
  assert.equal(starterInspections, 1);
  assert.equal(starterPushes, 0);
  assert.ok(waiting.planId);
  const planPath = { planId: waiting.planId };
  const plan = await client().GET('/plans/{planId}', { headers: auth('draft-owner'), params: { path: planPath } });
  assert.equal(plan.data?.proposed?.sourceCommit, starterCommit);
  assert.ok(plan.data?.changes.some((change) => change.includes(starterTarget.repository)));
  assert.ok(plan.data?.changes.some((change) => change.includes('.github/workflows/build.yaml')));
  const approveParams = { path: planPath, header: { 'Idempotency-Key': randomUUID() } };
  const approveStarter = (headers = auth('draft-owner')) => client().POST('/plans/{planId}/approvals',
    { headers, params: approveParams, body: { digest: plan.data!.digest } });
  assert.equal((await approveStarter(auth('outside-team'))).response.status, 404);
  assert.equal((await approveStarter(auth('draft-owner', 'automation-client'))).response.status, 403);
  const approved = await approveStarter();
  assert.ok(approved.data, JSON.stringify(approved.error));
  const applyStarter = (headers = auth('draft-owner')) => client().POST('/plans/{planId}/applications', {
    headers, params: approveParams, body: { digest: plan.data!.digest, approvalId: approved.data!.id },
  });
  assert.equal((await applyStarter(auth('draft-owner', 'automation-client'))).response.status, 403);
  assert.equal(starterPushes, 0);
  assert.equal((await applyStarter()).response.status, 503);
  confirmPush = true;
  const [published, replayed] = await Promise.all([applyStarter(), applyStarter()]);
  assert.equal(published.data?.state, 'succeeded', JSON.stringify(published.error));
  assert.deepEqual(replayed.data, published.data);
  assert.equal(starterPushes, 2);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_prepare_app_draft',
    arguments: { teamId, requestKey: starterKey, input: starterInput } })).structuredContent, { ok: true, result: published.data });
  assert.equal(starterInspections, 1);
  assert.ok(published.data?.scope.appId);
  const startedApp = await client().GET('/teams/{teamId}/apps/{appId}', {
    headers: auth('draft-owner'), params: { path: { teamId, appId: published.data.scope.appId } },
  });
  assert.equal(startedApp.data?.kind, 'starter_template');
  assert.equal(startedApp.data?.state, 'ready');
  assert.equal(startedApp.data?.source?.sourceCommit, starterCommit);
  const built = await verifySourceBuild({ client, auth, mcp, teamId, appId: published.data.scope.appId, commit: starterCommit,
    dispatches: () => buildDispatches });
  const replayReport = await proveRegistryReport({ client, mcp, teamId, appId: published.data.scope.appId, buildId: built.id, repo: starterTarget.repository, commit: starterCommit,
    expectedApi: env.PLATFOLIO_API_ORIGIN, slug: starterInput.slug, identity: buildIdentity, operator: () => auth('draft-owner'),
    finishRun: () => { starterBuildCompleted = true; } });
  const readBuild = () => client().GET('/operations/{operationId}', { headers: auth('draft-owner'), params: { path: { operationId: built.id } } });
  const recordedBuild = (await readBuild()).data;
  assert.equal(recordedBuild?.state, 'succeeded');
  assert.equal(buildDispatches, 2);
  productionBuild = true;
  await verifySourcePromotion({ client, mcp, stage: replayReport.stage, headers: auth('draft-owner'), commit: starterCommit,
    repo: starterTarget.repository, api: env.PLATFOLIO_API_ORIGIN, slug: starterInput.slug, identity: buildIdentity, provider: sourceProvider });
  await verifyCheckpoint({ client, mcp, auth, teamId, appId: published.data.scope.appId, worker: checkpoint });
  assert.equal(buildDispatches, 4);
  const changedReview = await client().POST('/teams/{teamId}/apps', {
    headers: auth('draft-owner'), params: { path: { teamId }, header: { 'Idempotency-Key': starterKey } },
    body: { ...starterInput, source: { ...starterInput.source, repository: 'platfolio-fixtures/other-destination' } },
  });
  assert.equal(changedReview.response.status, 409);
  assert.equal(starterInspections, 1);

  retention.offer();
  const recoverRetention = await verifyRetention({ client, auth, mcp, teamId, acquired: oci, worker: retention });
  const verifyRemoved = await withRemovalBindingFixture(database!, schema, ociPath.appId, teamId, (markStale) =>
    verifyAppRemoval({ client, mcp, path: { ...ociPath, environment: 'staging' }, owner: auth('draft-owner'),
      outside: auth('outside-team'), store: () => running!.ctx.store, worker: delivery.removal, markStale }));
  await verifyConfigurationDeployment(client(), mcp, inboxScope, auth, running!.ctx.store, delivery);
  await verifyComposePublication(client(), mcp, teamId, auth('draft-owner'), auth('outside-team'), publicationWorker);
  await mcp.close();
  await running.stop();
  running = await start();
  const reportRead = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}', {
    headers: auth('draft-owner'), params: { path: processingScope },
  });
  assert.deepEqual(reportRead.data?.workerProcessing, processingEvidence);
  const replacement = await redeployReportingWorker(client(), processingScope, auth('draft-owner'), reportRead.data!.applied!);
  const replacementTokens = sharedWorker.provider.writtenVariables.filter(({ name }) => name === 'WORKER_REPORT_TOKEN');
  assert.equal(replacementTokens.length, 2);
  const replacementToken = replacementTokens[1]!;
  assert.equal(replacementToken.serviceId, deliveryToken.serviceId);
  assert.deepEqual(reports.authenticate(replacementToken.value), [replacement, 'queue']);
  assert.equal(sharedWorker.provider.deploys, 3, 'Only the queue receives a replacement deployment');
  const sample = { ready: true, completedJobs: 5, observedAt: new Date().toISOString() };
  const send = (credential: string) => client().PUT('/worker/processing-report', {
    headers: { Authorization: 'Bearer ' + credential }, body: sample,
  });
  assert.equal((await send(deliveryToken.value)).response.status, 404);
  assert.equal((await send(replacementToken.value)).response.status, 200);
  const rotated = await client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}', {
    headers: auth('draft-owner'), params: { path: processingScope },
  });
  assert.deepEqual(rotated.data?.workerProcessing, [{ service: 'queue', freshness: 'current', report: sample }]);
  assert.deepEqual(rotated.data?.applied, reportRead.data?.applied);
  await replayReport.replay();
  assert.deepEqual((await readBuild()).data, recordedBuild);
  assert.deepEqual((await client().GET('/operations/{operationId}', { headers: auth('draft-owner'),
    params: { path: { operationId: deployed.id } } })).data, deployed);
  await recoverRetention();
  await verifyRemoved();
});
