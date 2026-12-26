import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import { CustomerHostingCommandSchema, createIdentityFixture, dropSchema, signToken, type Store } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { encryptRealmManager } from '../../../../packages/workspaces/src/recovery-crypto.ts';
import type { customerMarketplaceConnection } from '../../../../packages/deployments/src/hosting/customer-marketplace-connection.ts';
import { customerServiceRelay, type ServiceRelayCommand } from '../../../../packages/deployments/src/hosting/customer-service-relay.ts';
import { productGateway } from '../../src/product.ts';
import { adminSecret, fixtureBindingProvider, fixtureCallback, issuer, providerOrigin, verifyBindingPeer } from './service-binding-provider-acceptance.ts';
import { fixtureConsumerDelivery, verifyConsumerDelivery } from './service-binding-consumer-acceptance.ts';
import { consumerSource, seedConsumerDeployment } from './service-consumer-deployment.ts';
import { fixtureSuccessorDelivery, verifySuccessorReview } from './service-successor-acceptance.ts';
import { fixtureAppAccessGrants } from './app-access-grants.ts';

type Enrollment = {
  placement: { spokeId: string; hubTeamId: string };
  worker: ReturnType<typeof customerMarketplaceConnection>;
};
type Scope = { installationId: string; teamId: string; appId: string; environment: string };
const digest = 'sha256:' + 'c'.repeat(64);

async function startSpoke(t: TestContext, type: 'provider' | 'consumer', enrollment: Enrollment, database?: string,
  delivery?: ReturnType<typeof fixtureConsumerDelivery>, successor?: ReturnType<typeof fixtureSuccessorDelivery>) {
  const identity = createIdentityFixture();
  const { spokeId: installationId } = enrollment.placement;
  const schema = 'service_request_' + installationId.replaceAll('-', '');
  const teamId = 'team-local-' + type;
  const api = 'https://' + type + '-api.fixture.test';
  const site = 'https://' + type + '.fixture.test';
  const workerUrl = 'http://127.0.0.1:6018';
  const workerKey = 'fixture-service-requests-worker-rpc-only';
  const env = { PLATFOLIO_INSTALLATION_ID: installationId, PLATFOLIO_DEPLOY_PROFILE: 'spoke', PLATFOLIO_CROSS_SPOKE_SERVICES: 'on',
    PLATFOLIO_API_ORIGIN: api, PLATFOLIO_SITE_ORIGIN: site, PLATFOLIO_ALLOWED_ORIGINS: site,
    PLATFOLIO_LAUNCH_TEAM: teamId, PLATFOLIO_LAUNCH_WORKER_URL: workerUrl, PLATFOLIO_LAUNCH_WORKER_KEY: workerKey,
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', PLATFOLIO_EMAIL_DRIVER: 'memory', HOST: '127.0.0.1', PORT: '0' };
  const config = configFromEnv(env);
  const relay = customerServiceRelay(enrollment.worker);
  const provider = fixtureBindingProvider(teamId);
  const sends: string[] = [];
  const acks: string[] = [];
  const withdrawals: string[] = [];
  let dropSend = type === 'consumer';
  let dropAck = type === 'provider';
  const grants = fixtureAppAccessGrants();
  const recoveryDispatches: string[] = [];
  let checkingAppAccess = false;
  const worker: typeof fetch = async (url, init) => {
    if (String(url) === env.PLATFOLIO_IDENTITY_JWKS_URI) return Response.json({ keys: [identity.jwk] });
    assert.equal(String(url), workerUrl + '/launch');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer ' + workerKey);
    const command = CustomerHostingCommandSchema.parse(JSON.parse(String(init?.body)));
    if (command.action === 'app-access-grants' || command.action === 'app-sign-in-recovery') {
      // The Railway worker excludes concurrent hosting observations of this consumer.
      if (checkingAppAccess) return new Response(null, { status: 503 });
      checkingAppAccess = true;
      await delay(5);
      checkingAppAccess = false;
    }
    if (command.action === 'setup') return Response.json({ railway: 'connected', railwayTarget: 'fixture-workspace' });
    if (command.action === 'hosting-app-domains') {
      assert.ok(delivery);
      return delivery.health(command.body);
    }
    if (command.action === 'service-binding-provider') {
      const result = await provider.reconcile(command.body);
      return result ? Response.json(result) : new Response(null, { status: 409 });
    }
    if (command.action === 'service-binding-consumer') {
      assert.ok(delivery);
      assert.equal(command.body.target.service, 'frontend');
      const result = await delivery.execute(command.body);
      return result.body ? Response.json(result.body, { status: result.status }) : new Response(null, { status: result.status });
    }
    if (command.action === 'service-binding-successor') {
      assert.ok(successor);
      assert.equal(command.body.target.service, 'frontend');
      const result = successor.command(command.body);
      return result ? Response.json(result) : new Response(null, { status: 503 });
    }
    if (command.action === 'read-app-access-authority') {
      assert.equal(type, 'consumer');
      assert.equal(command.body.target.teamId, teamId);
      assert.equal(command.body.callback, fixtureCallback);
      assert.equal(command.body.environment, 'production');
      return Response.json({ state: 'observed', issuer: 'https://identity.fixture.test/realms/apps',
        policy: grants.policy() });
    }
    if (command.action === 'app-sign-in-recovery') {
      const input = command.body;
      assert.equal(input.binding.target.teamId, teamId);
      assert.equal(input.binding.environment, 'production');
      if (input.mode === 'read') return Response.json({ state: 'ready', issuer: 'https://identity.fixture.test/realms/apps',
        deploymentId: input.deploymentId, revision: 1, workerPublicKey: 'fixture-worker-public-key' });
      assert.equal(input.mode, 'send');
      const observation = grants({ action: 'inspect_grant', id: input.grantId });
      assert.ok(observation && 'grant' in observation && observation.grant && 'subject' in observation && observation.subject);
      assert.equal(input.grantRevision, observation.revision);
      assert.equal(input.accountDigest, createHash('sha256').update(JSON.stringify([observation.subject, observation.grant.address])).digest('hex'));
      recoveryDispatches.push(input.operationId);
      return Response.json({ outcome: 'sent' });
    }
    if (command.action === 'app-access-grants') {
      assert.equal(type, 'consumer');
      assert.equal(command.body.target.teamId, teamId);
      assert.equal(command.body.callback, fixtureCallback);
      assert.equal(command.body.environment, 'production');
      const result = grants(command.body.intent);
      return result ? Response.json(result) : new Response(null, { status: 503 });
    }
    if (command.action === 'service-identity-provider') {
      const result = await provider.setup(command.body);
      return result.body ? Response.json(result.body, { status: result.status }) : new Response(null, { status: result.status });
    }
    if (command.action === 'marketplace-withdraw-service') {
      withdrawals.push(command.body.requestKey);
      if (withdrawals.length === 1) return new Response(null, { status: 503 });
      const result = await enrollment.worker.withdrawService(command.body.serviceId, command.body.requestKey);
      return result.body ? Response.json(result.body, { status: result.status }) : new Response(null, { status: result.status });
    }
    assert.ok(command.action.startsWith('marketplace-'));
    if (command.action === 'marketplace-send-service-message') sends.push(command.body.id);
    if (command.action === 'marketplace-acknowledge-service-message') {
      acks.push(command.body.id);
      if (dropAck) { dropAck = false; return new Response(null, { status: 503 }); }
    }
    const result = await relay(command as ServiceRelayCommand);
    if (command.action === 'marketplace-send-service-message' && dropSend && result.status === 200) {
      dropSend = false;
      return new Response(null, { status: 503 });
    }
    return result.body === undefined ? new Response(null, { status: result.status }) : Response.json(result.body, { status: result.status });
  };
  const start = async () => {
    const before = process.env.PLATFOLIO_DB_SCHEMA;
    if (database) process.env.PLATFOLIO_DB_SCHEMA = schema;
    try { return await boot(config, worker, [productGateway(config, env, worker)]); }
    finally {
      if (before === undefined) delete process.env.PLATFOLIO_DB_SCHEMA;
      else process.env.PLATFOLIO_DB_SCHEMA = before;
    }
  };
  let running = await start();
  t.after(async () => { await running.stop(); if (database) await dropSchema(database, schema); });
  const store = () => running.ctx.store;
  const resolve = async (subject: string) => {
    const found = await store().resolvePerson({ issuer: identity.issuer, subject });
    assert.ok(found.ok);
    return found.value.person.id;
  };
  const owner = await resolve('owner');
  assert.ok((await store().seedInstallationTeam({ id: teamId, personId: owner, name: type, displayName: type + ' fixture team' })).ok);
  assert.ok((await store().putTeamMember({ teamId, personId: await resolve('member'), role: 'member' })).ok);
  const appId = randomUUID();
  const slug = type === 'provider' ? 'shared-identity' : 'starter-web';
  assert.ok(await store().reserveAppDraft({ id: appId, operationId: randomUUID(), teamId, authorId: owner,
    slug, displayName: type === 'provider' ? 'Shared Identity' : 'Starter Web', kind: type === 'provider' ? 'shared_service' : 'hosted_application',
    requestDigest: digest, inputDigest: digest, createdAt: new Date().toISOString(),
    compose: { filename: 'compose.yaml', digest, text: 'services:\n  web:\n    image: example\n',
      ...(type === 'consumer' ? { repositorySource: consumerSource } : {}) } }));
  for (const name of ['production', 'staging']) {
    const envResult = await store().createAppEnvironment({ actorId: owner, key: randomUUID(), requestHash: digest,
      draft: { teamId, appId, name, revision: 'initial', mappings: { definitionDigest: digest, services: [] } } });
    assert.equal(envResult.status, 'saved');
  }
  const localOrigin = () => 'http://127.0.0.1:' + running.address.port;
  const scope = { installationId, teamId, appId, environment: 'production' };
  return { scope, site, slug, api, identity, owner, sends, acks, withdrawals, store, localOrigin, provider, grants, recoveryDispatches,
    mail: (address: string) => running.ctx.email.listMessages(address),
    path: { teamId, appId, environment: 'production' },
    client: () => createProductClient({ baseUrl: localOrigin() + '/api/v2' }),
    auth: (subject = 'owner', azp = 'platfolio-web') => ({
      Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', extra: { azp } }),
    }),
    async restart() { await running.stop(); running = await start(); },
  };
}

async function publishLiveProvider(store: Pick<Store, 'serviceDrafts' | 'reserveWorkspaceReview' | 'approveWorkspaceReview' |
  'reserveAppDeployment' | 'writeAppDeployment'>, scope: Scope, owner: string, provider: Enrollment, consumer: Enrollment) {
  const address = { ...scope, personId: owner };
  const advertisement = { name: 'Shared Identity', capability: 'oidc', version: '1.0', audience: 'allowed_teams' as const,
    availability: 'connect_running' as const, allowedHubTeamIds: [consumer.placement.hubTeamId] };
  const draft = await store.serviceDrafts.save({ ...address, id: randomUUID(), requestKey: digest, input: advertisement });
  assert.equal(draft.status, 'saved');
  const serviceId = draft.draft.id;
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(createdAt) + 60_000).toISOString();
  async function approve(document: object) {
    const id = randomUUID();
    const approvalId = randomUUID();
    assert.ok(await store.reserveWorkspaceReview({ id, teamId: scope.teamId, actorId: owner, digest, requestKey: id,
      intentDigest: digest, expiresAt, document }));
    assert.ok(await store.approveWorkspaceReview(id, owner, digest, approvalId, createdAt));
    return { id, approvalId };
  }
  const providerPlan = { provider: 'railway', teamId: scope.teamId, instanceId: scope.appId, environments: [{ name: scope.environment,
    services: [{ name: 'keycloak', digest }], domains: [{ service: 'keycloak' }] }] };
  const deployment = await approve({ kind: 'deployment', mappingRevision: 'initial', providerPlan,
    plan: { scope, action: 'deploy', proposed: { kind: 'release', digest, releaseId: 'shared-identity-0-1-1', recipeDigest: digest } } });
  const reserved = await store.reserveAppDeployment({ ...scope, ...deployment, actorId: owner, mappingRevision: 'initial', action: 'deploy', createdAt });
  assert.ok(reserved);
  const active = await store.writeAppDeployment({ ...reserved, revision: 1, state: 'succeeded', projectId: 'provider-project',
    providerHostname: new URL(providerOrigin).hostname, observed: [{ service: 'keycloak', digest, deploymentId: 'fixture-keycloak' }] });
  assert.ok(active);
  const selection = { kind: 'service-publication', serviceId, deploymentId: active.id, deploymentRevision: active.revision,
    hubTeamId: provider.placement.hubTeamId, plan: { scope } };
  const approval = await approve(selection);
  const input = { ...address, ...selection, planId: approval.id, approvalId: approval.approvalId, digest };
  assert.ok((await store.serviceDrafts.publish(input, 'start_hub'))?.publicationAttempt);
  assert.equal((await provider.worker.publishService(selection.hubTeamId, randomUUID(), { ...advertisement, serviceId, description: 'Private identity' })).status, 200);
  assert.ok((await store.serviceDrafts.publish(input, 'verify_hub'))?.publication);
  return { contract: { serviceId, contractVersion: advertisement.version }, deploymentId: active.id };
}

async function verifyProviderSetup(publisher: Awaited<ReturnType<typeof startSpoke>>, deploymentId: string) {
  const endpoint = '/teams/{teamId}/apps/{appId}/environments/{environment}/identity-provider';
  const path = publisher.path;
  const environments = await publisher.client().GET('/teams/{teamId}/apps/{appId}/environments', { headers: publisher.auth(),
    params: { path: { teamId: path.teamId, appId: path.appId } } });
  assert.equal(environments.response.status, 200, JSON.stringify(environments.error));
  const view = (actor = 'owner', environment = path.environment, client = 'platfolio-web') => publisher.client().GET(endpoint, {
    headers: publisher.auth(actor, client), params: { path: { ...path, environment } },
  });
  assert.equal((await view('outsider')).response.status, 404);
  assert.equal((await view('member')).response.status, 403);
  assert.equal((await view('owner', path.environment, 'automation-client')).response.status, 403);
  assert.deepEqual((await view('owner', 'staging')).data, { state: 'needs_deployment' });
  const pending = (await view()).data;
  assert.ok(pending?.workerPublicKey);
  assert.equal(pending.state, 'unconfigured');
  assert.equal(pending.deploymentId, deploymentId);
  assert.equal(pending.origin, providerOrigin);
  const configure = async (requestKey: string, credential: string, { realm = 'shared', pin = deploymentId, client = 'platfolio-web',
    sealFor = pin }: { realm?: string; pin?: string; client?: string; sealFor?: string } = {}) => {
    const encryptedHandoff = await encryptRealmManager(pending.workerPublicKey!, { ...path, deploymentId: sealFor, realm, requestKey },
      { clientId: 'manager', clientSecret: credential });
    const submit = () => publisher.client().PUT(endpoint, { headers: publisher.auth('owner', client),
      params: { path, header: { 'Idempotency-Key': requestKey } }, body: { deploymentId: pin, realm, encryptedHandoff } });
    return { submit, result: await submit() };
  };
  assert.equal((await configure(randomUUID(), adminSecret, { client: 'automation-client' })).result.response.status, 403);
  assert.equal((await configure(randomUUID(), adminSecret, { pin: randomUUID() })).result.response.status, 409);
  assert.equal((await configure(randomUUID(), adminSecret, { sealFor: randomUUID() })).result.response.status, 422);
  assert.equal((await configure(randomUUID(), adminSecret, { realm: 'master' })).result.response.status, 422);
  assert.equal((await configure(randomUUID(), 'wrong-fixture-manager-credential')).result.response.status, 422);
  publisher.provider.grant(['manage-clients', 'manage-users']);
  assert.equal((await configure(randomUUID(), adminSecret)).result.response.status, 422);
  publisher.provider.grant(['manage-clients']);
  assert.equal((await view()).data?.state, 'unconfigured');
  const key = randomUUID();
  const { submit, result } = await configure(key, adminSecret);
  assert.equal(result.response.status, 200, JSON.stringify(result.error));
  assert.equal(result.data?.state, 'ready');
  assert.equal(result.data?.issuer, issuer);
  assert.deepEqual((await submit()).data, result.data);
  assert.equal((await configure(key, adminSecret)).result.response.status, 409);
  assert.equal((await configure(randomUUID(), 'wrong-fixture-manager-credential')).result.response.status, 422);
  assert.equal((await configure(randomUUID(), adminSecret)).result.response.status, 200);
  assert.equal((await submit()).response.status, 409);
  const saved = (await view()).data;
  assert.equal(saved?.state, 'ready');
  assert.ok(!JSON.stringify([result.data, saved]).includes(adminSecret));
}

async function until<T>(read: () => Promise<T | undefined>, description: string) {
  for (let i = 0; i < 100; i++) {
    const found = await read();
    if (found !== undefined) return found;
    await delay(250);
  }
  assert.fail(description);
}

function providerRetirement(spoke: Awaited<ReturnType<typeof startSpoke>>) {
  const plan = '/teams/{teamId}/apps/{appId}/environments/{environment}/binding-plans';
  const preview = (serviceId: string, key = randomUUID(), subject = 'owner', environment = 'production') => spoke.client().POST(plan, {
    headers: spoke.auth(subject), params: { path: { ...spoke.path, environment }, header: { 'Idempotency-Key': key } },
    body: { action: 'retire_service', serviceId },
  });
  const approve = (review: components['schemas']['Plan']) => spoke.client().POST('/plans/{planId}/approvals', {
    headers: spoke.auth('owner'), params: { path: { planId: review.id }, header: { 'Idempotency-Key': randomUUID() } },
    body: { digest: review.digest },
  });
  const apply = (review: components['schemas']['Plan'], approvalId: string) => spoke.client().POST('/plans/{planId}/applications', {
    headers: spoke.auth('owner'), params: { path: { planId: review.id }, header: { 'Idempotency-Key': randomUUID() } },
    body: { digest: review.digest, approvalId },
  });
  return { preview, approve, apply };
}

async function verifyWorkspaceRetirement(t: TestContext, spoke: Awaited<ReturnType<typeof startSpoke>>, deploymentId: string) {
  const store = spoke.store();
  const address = { ...spoke.scope, personId: spoke.owner };
  const draft = await spoke.client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/services', {
    headers: spoke.auth('owner'), params: { path: spoke.path, header: { 'Idempotency-Key': randomUUID() } },
    body: { name: 'Workspace Identity', version: '1.0', audience: 'workspace', availability: 'connect_running', capability: 'oidc' },
  });
  assert.equal(draft.response.status, 201);
  const serviceId = draft.data!.id;
  const publication = { serviceId, deploymentId, deploymentRevision: 1 };
  const draftReview = randomUUID();
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(createdAt) + 60_000).toISOString();
  assert.ok(await store.reserveWorkspaceReview({ id: draftReview, teamId: address.teamId, actorId: address.personId, digest,
    requestKey: draftReview, intentDigest: digest, expiresAt, document: { kind: 'service-publication', ...publication, plan: { scope: spoke.scope } } }));
  const draftApproval = randomUUID();
  assert.ok(await store.approveWorkspaceReview(draftReview, address.personId, digest, draftApproval, createdAt));
  assert.ok(await store.serviceDrafts.publish({ ...address, ...publication, planId: draftReview, approvalId: draftApproval, digest }));
  assert.ok((await store.serviceDrafts.discover(address.installationId)).some(({ id }) => id === serviceId));
  const retirement = providerRetirement(spoke);
  const key = randomUUID();
  assert.equal((await retirement.preview(serviceId, key, 'member')).response.status, 403);
  assert.equal((await retirement.preview(serviceId, key, 'outsider')).response.status, 404);
  assert.equal((await retirement.preview(serviceId, key, 'owner', 'staging')).response.status, 404);
  const client = new Client({ name: 'provider-retirement', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(() => client.close());
  const token = signToken(spoke.identity, { subject: 'owner', audience: spoke.api + '/mcp', scope: 'platfolio.user bindings:plan' });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', spoke.localOrigin()), { requestInit: { headers: { Authorization: 'Bearer ' + token } } }));
  const response = await retirement.preview(serviceId, key);
  assert.equal(response.response.status, 201, JSON.stringify(response.error));
  const plan = response.data!;
  assert.deepEqual(plan.blockers, []);
  assert.deepEqual((await client.callTool({ name: 'platfolio_plan_binding', arguments: { ...spoke.path, requestKey: key,
    input: { action: 'retire_service', serviceId } } })).structuredContent, { ok: true, result: plan });
  const approval = await retirement.approve(plan);
  assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
  const arrival = randomUUID();
  assert.ok(await store.serviceRequests.reserve({ id: arrival, requestId: arrival, key: arrival, direction: 'incoming', scope: spoke.scope,
    consumer: { ...spoke.scope, appId: randomUUID(), environment: 'staging' }, serviceId, contractVersion: '1.0', peerId: address.installationId,
    appName: 'Starter Web', teamName: 'Workspace', startedAt: createdAt, placement: 'placing' }));
  assert.equal((await retirement.apply(plan, approval.data!.id)).response.status, 409);
  assert.equal((await store.serviceDrafts.publishedService(address.installationId, serviceId))?.retirement, undefined);
  assert.ok(await store.serviceRequests.update({ installationId: address.installationId, id: arrival }, undefined, (row) => ({ ...row, placement: 'revoked' })));
  const result = await retirement.apply(plan, approval.data!.id);
  assert.equal(result.response.status, 202, JSON.stringify(result.error));
  assert.equal(result.data?.state, 'succeeded');
  assert.deepEqual((await retirement.apply(plan, approval.data!.id)).data, result.data);
  assert.ok(!(await store.serviceDrafts.discover(address.installationId)).some(({ id }) => id === serviceId));
  const listed = await spoke.client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/services', {
    headers: spoke.auth('owner'), params: { path: spoke.path },
  });
  assert.equal(listed.data?.items.find(({ id }) => id === serviceId)?.publicationState, 'retired');
  assert.equal((await store.latestAppDeployment(spoke.scope))?.id, deploymentId);
  assert.equal((await store.serviceRequests.get({ installationId: address.installationId, id: arrival }))?.placement, 'revoked');
}

export async function verifySpokeServiceRequests(t: TestContext, provider: Enrollment, consumer: Enrollment, database?: string) {
  const publisher = await startSpoke(t, 'provider', provider, database);
  const delivery = fixtureConsumerDelivery('team-local-consumer', consumer.worker, publisher.api, publisher.localOrigin);
  const successor = fixtureSuccessorDelivery(delivery.observeDeployment);
  const buyer = await startSpoke(t, 'consumer', consumer, database, delivery, successor);
  const deployment = await seedConsumerDeployment(buyer.store(), buyer.scope, buyer.owner, 'frontend');
  const { contract: input, deploymentId } = await publishLiveProvider(publisher.store(), publisher.scope, publisher.owner, provider, consumer);
  await verifyProviderSetup(publisher, deploymentId);
  await verifyWorkspaceRetirement(t, publisher, deploymentId);
  const requestKey = randomUUID();
  const request = (subject = 'owner', body = input, key = requestKey, environment = 'production') => buyer.client().POST(
    '/teams/{teamId}/apps/{appId}/environments/{environment}/binding-requests', {
      headers: buyer.auth(subject), params: { path: { ...buyer.path, environment }, header: { 'Idempotency-Key': key } }, body,
  });
  assert.equal((await request('outsider')).response.status, 404);
  assert.equal((await request('member')).response.status, 403);
  const first = await request();
  assert.equal(first.response.status, 201, JSON.stringify(first.error));
  assert.equal(first.data?.state, 'requested');
  assert.equal(first.data?.evidence?.[0]?.result, 'pending');
  const bindingId = first.data!.id;
  const record = { installationId: buyer.scope.installationId, id: bindingId };
  assert.equal(first.response.headers.get('location'), buyer.site + '/dashboard/teams/consumer/apps/' + buyer.slug +
    '/environments/production/dependencies?binding=' + bindingId);
  assert.ok((await buyer.store().serviceRequests.get(record))?.outbox);
  if (database) {
    await buyer.restart();
    assert.ok((await buyer.store().serviceRequests.get(record))?.outbox);
    await until(async () => (await buyer.store().serviceRequests.get(record))?.receipt, 'Consumer did not deliver the saved request after restart');
  }
  const [replay, same] = await Promise.all([request(), request()]);
  assert.equal(replay.data?.id, bindingId);
  assert.deepEqual(same.data, replay.data);
  assert.ok(buyer.sends.length > 1 && buyer.sends.every((id) => id === bindingId));
  assert.equal((await request('owner', { ...input, contractVersion: '2.0' })).response.status, 409);
  assert.equal((await buyer.store().serviceRequests.get(record))?.outbox, undefined);
  const providerPath = { ...publisher.path, serviceId: input.serviceId };
  const list = (subject = 'owner', environment = 'production') =>
    publisher.client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/services/{serviceId}/requests', {
      headers: publisher.auth(subject), params: { path: { ...providerPath, environment } },
    });
  assert.equal((await list('member')).response.status, 403);
  assert.equal((await list('owner', 'staging')).response.status, 404);
  const incoming = await until(async () => (await list()).data?.items[0], 'Provider did not receive the durable request');
  assert.deepEqual(incoming.consumer, buyer.scope);
  assert.equal(incoming.contractVersion, input.contractVersion);
  assert.deepEqual(incoming.consumerDisplay, { appName: 'Starter Web', teamName: 'consumer fixture team', workspaceName: 'Private Platfolio' });
  assert.equal(incoming.state, 'requested');
  await until(async () => publisher.acks.length >= 2 ? publisher.acks.length : undefined, 'Provider did not retry the unacknowledged request');
  assert.deepEqual(publisher.acks, [bindingId, bindingId]);
  assert.equal((await list()).data?.items.length, 1);

  const decision = (choice: 'approve' | 'deny', azp = 'platfolio-web', requestId = incoming.id, environment = 'production') =>
    publisher.client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/services/{serviceId}/requests/{requestId}/decision', {
      headers: publisher.auth('owner', azp), params: { path: { ...providerPath, requestId, environment }, header: { 'Idempotency-Key': randomUUID() } },
      body: { decision: choice, note: 'fixture private decision note' },
    });
  assert.equal((await decision('approve', 'automation-client')).response.status, 403);
  assert.equal((await decision('approve', 'platfolio-web', incoming.id, 'staging')).response.status, 404);
  publisher.provider.authorize(false);
  assert.equal((await decision('approve')).response.status, 409);
  publisher.provider.authorize(true);
  const approved = await decision('approve');
  assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
  assert.equal(approved.data?.state, 'approved');
  assert.deepEqual((await decision('approve')).data, approved.data);
  assert.equal((await decision('deny')).response.status, 409);
  const bindings = async (subject = 'owner', environment = 'production') =>
    buyer.client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/bindings', {
      headers: buyer.auth(subject), params: { path: { ...buyer.path, environment } },
    });
  const result: components['schemas']['BindingPage'] = await until(async () => {
    const response = await bindings('member');
    return response.data?.items[0]?.state === 'approved' ? response.data : undefined;
  }, 'Consumer did not receive the exact approval');
  assert.equal(result.items[0]?.id, bindingId);
  assert.ok(!JSON.stringify(result).includes('fixture private decision note'));
  assert.equal((await bindings('outsider')).response.status, 404);
  assert.deepEqual((await bindings('owner', 'staging')).data, { items: [] });

  const mcp = new Client({ name: 'cross-spoke-acceptance', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(() => mcp.close());
  const credential = signToken(buyer.identity, { subject: 'member', audience: buyer.api + '/mcp', scope: 'platfolio.user bindings:read' });
  await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', buyer.localOrigin()), {
    requestInit: { headers: { Authorization: 'Bearer ' + credential } },
  }));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_service_bindings', arguments: buyer.path })).structuredContent,
    { ok: true, result });

  const second = await request('owner', input, randomUUID(), 'staging');
  assert.equal(second.response.status, 201, JSON.stringify(second.error));
  const staging = await until(async () => (await list()).data?.items.find(({ consumer }) => consumer.environment === 'staging'),
    'Provider did not receive the staging request');
  assert.equal((await decision('deny', 'platfolio-web', staging.id)).data?.state, 'denied');
  const declined = await until(async () => {
    const item = (await bindings('owner', 'staging')).data?.items[0];
    return item?.state === 'failed' ? item : undefined;
  }, 'Consumer did not receive the denial in staging');
  assert.equal(declined.id, second.data?.id);
  assert.deepEqual((await bindings()).data, result);
  const signed = await consumer.worker.serviceRelayIdentity();
  const saved = await publisher.store().serviceRequests.get({ installationId: publisher.scope.installationId, id: incoming.id });
  assert.ok(saved?.decision && signed);
  const signingKey = (await consumer.worker.serviceBindingSigningKey(signed.credential))?.privateKey;
  assert.ok(signingKey && saved.bindingAccess?.callback === fixtureCallback);
  await verifyBindingPeer({ localOrigin: publisher.localOrigin, api: publisher.api, requestId: bindingId,
    approvalId: saved.decision.messageId, consumerInstallationId: buyer.scope.installationId, signingKey,
    keys: signed.keys, provider: publisher.provider,
    protectedProvider: () => publisher.store().hasAppRemovalDependants(publisher.scope.appId, publisher.scope.environment),
    async verifyRetirementBlocked() {
      const retirement = providerRetirement(publisher);
      const response = await retirement.preview(input.serviceId);
      assert.equal(response.response.status, 201);
      assert.ok(response.data?.blockers.some(({ code }) => code === 'precondition_failed'));
      assert.ok(response.data?.changes.includes('Consumer · Starter Web · production'));
      assert.equal((await retirement.approve(response.data!)).response.status, 422);
    },
    ...(database ? { restart: publisher.restart } : {}) });
  const next = await request('owner', input, randomUUID());
  assert.equal(next.response.status, 201, JSON.stringify(next.error));
  const nextId = next.data!.id;
  const nextIncoming = await until(async () => (await list()).data?.items.find(({ id, consumer }) =>
    id !== incoming.id && consumer.environment === 'production'), 'Provider did not receive the new access request');
  assert.equal((await decision('approve', 'platfolio-web', nextIncoming.id)).data?.state, 'approved');
  await until(async () => (await bindings()).data?.items.find(({ id, state }) => id === nextId && state === 'approved'), 'Consumer did not receive the new approval');
  await verifyConsumerDelivery(t, { buyer, bindingId: nextId, otherBindingId: bindingId, serviceId: input.serviceId, deployment, delivery, until,
    async disconnect() {
      const target = await consumer.worker.disconnectTarget();
      assert.ok(target);
      assert.equal(await consumer.worker.disconnectManaged(target.revision, randomUUID()), 'revoked');
      assert.equal(await consumer.worker.serviceRelayIdentity(), undefined);
      assert.equal((await consumer.worker.sharedServices({ serviceId: input.serviceId })).status, 404);
    },
    ...(database ? { restart: buyer.restart } : {}) });
  assert.deepEqual(publisher.provider.writes, { create: 2, issue: 2, revoke: 2 });
  await verifySuccessorReview(t, buyer, deployment, successor, until, database ? buyer.restart : undefined);
  const retirement = providerRetirement(publisher);
  const review = (await retirement.preview(input.serviceId)).data;
  assert.ok(review);
  assert.deepEqual(review.blockers, []);
  const approval = (await retirement.approve(review)).data;
  assert.ok(approval);
  const firstWithdrawal = await retirement.apply(review, approval.id);
  assert.equal(firstWithdrawal.response.status, 202);
  assert.equal(firstWithdrawal.data?.state, 'uncertain');
  assert.equal(firstWithdrawal.data?.retryable, true);
  const retirementRecord = () => publisher.store().serviceDrafts.publishedService(publisher.scope.installationId, input.serviceId);
  assert.equal((await retirementRecord())?.retirement?.planId, review.id);
  assert.equal((await retirementRecord())?.retirement?.retiredAt, undefined);
  if (database) await publisher.restart();
  const resumed = await publisher.client().POST('/operations/{operationId}/retries', {
    headers: publisher.auth('owner'), params: { path: { operationId: review.id }, header: { 'Idempotency-Key': randomUUID() } },
  });
  assert.equal(resumed.response.status, 202);
  assert.equal(resumed.data?.state, 'succeeded');
  assert.deepEqual(publisher.withdrawals, [review.id, review.id]);
  assert.ok((await retirementRecord())?.retirement?.retiredAt);
  assert.deepEqual((await provider.worker.sharedServices({ serviceId: input.serviceId })).body, { items: [] });
  assert.equal((await publisher.store().latestAppDeployment(publisher.scope))?.id, deploymentId);
  assert.ok((await list()).data?.items.some(({ id }) => id === incoming.id));
}
