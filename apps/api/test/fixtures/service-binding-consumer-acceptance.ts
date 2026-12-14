import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { components } from '@platfolio/api-contract/product-types';
import type { createIdentityFixture, Store } from '@platfolio/contracts';
import { signToken } from '@platfolio/contracts';
import type { createProductClient } from '@platfolio/ui/sdk';
import type { AppDomainTarget } from '../../../../packages/contracts/src/customer-hosting-commands.ts';
import type { customerMarketplaceConnection } from '../../../../packages/deployments/src/hosting/customer-marketplace-connection.ts';
import type { customerOpenBao } from '../../../../packages/deployments/src/hosting/customer-openbao.ts';
import { customerServiceBindingConsumer } from '../../../../packages/deployments/src/hosting/customer-service-binding-consumer.ts';
import { fixtureCallback, issuer } from './service-binding-provider-acceptance.ts';

type Plan = components['schemas']['Plan'];
type Vault = ReturnType<typeof customerOpenBao>['identity'];

export function fixtureConsumerDelivery(teamId: string, marketplace: ReturnType<typeof customerMarketplaceConnection>, providerApi: string,
  providerLoopback: () => string) {
  const entries = new Map<string, { version: number; grant: unknown }>();
  const key = (kind: string, id: string, environment: string) => JSON.stringify([kind, id, environment]);
  const vault: Vault = {
    async read<T>(kind: Parameters<Vault['read']>[0], id: string, environment: string) {
      const saved = entries.get(key(kind, id, environment));
      return { version: saved?.version ?? 0, grant: saved?.grant as T | undefined };
    },
    async write(kind, id, environment, grant, version) {
      const path = key(kind, id, environment);
      assert.equal(entries.get(path)?.version ?? 0, version);
      entries.set(path, { version: version + 1, grant });
    },
    async deleteClient(id, environment) { entries.delete(key('clients', id, environment)); },
  };
  const counts = { place: 0, revoke: 0 };
  const placeKeys: string[] = [];
  let providerDeployment = 'fixture-web';
  let showApp = true;
  let values: Readonly<Record<string, string>> | undefined;
  const protocol = issuer + '/protocol/openid-connect';
  const execute = customerServiceBindingConsumer(teamId, marketplace, vault, async (target, environment, callback, delivery) => {
    assert.equal(target.teamId, teamId);
    assert.equal(target.projectId, 'consumer-project');
    assert.equal(target.workspaceId, 'fixture-workspace');
    assert.equal(environment, 'production');
    assert.equal(callback, fixtureCallback);
    assert.equal(target.image, 'registry.fixture.test/consumer/starter-web:sha-' + 'c'.repeat(64) + '@sha256:' + 'c'.repeat(64));
    if (delivery === 'check') return providerDeployment;
    if (delivery === 'verify') { assert.ok(values?.OIDC_CLIENT_SECRET); return providerDeployment; }
    if (delivery) counts.place++;
    else counts.revoke++;
    values = delivery;
    providerDeployment = 'fixture-web-' + (delivery ? 'bound' : 'revoked');
    return providerDeployment;
  }, async (input, init) => {
    const url = new URL(String(input));
    if (url.origin === providerApi) {
      const body = JSON.parse(String(init?.body)) as { action: string };
      const peer = await fetch(providerLoopback() + url.pathname, init);
      if (body.action === 'place') {
        placeKeys.push(new Headers(init?.headers).get('Idempotency-Key')!);
        if (placeKeys.length === 1) {
          assert.equal(peer.status, 200);
          await peer.body?.cancel();
          return new Response(null, { status: 503 });
        }
      }
      return peer;
    }
    if (url.href === issuer + '/.well-known/openid-configuration') {
      return Response.json({ issuer, jwks_uri: protocol + '/certs', token_endpoint: protocol + '/token', authorization_endpoint: protocol + '/auth' });
    }
    assert.equal(url.href, new URL('/login', fixtureCallback).href);
    if (!showApp) return new Response(null, { status: 503 });
    assert.ok(values?.OIDC_CLIENT_ID && values.OIDC_CLIENT_SECRET && values.OIDC_REDIRECT_URI === fixtureCallback);
    const params = new URLSearchParams({ client_id: values.OIDC_CLIENT_ID, redirect_uri: fixtureCallback, code_challenge_method: 'S256',
      code_challenge: 'a'.repeat(43), state: 'fixture-application-state', scope: 'openid', response_type: 'code' });
    return Response.redirect(protocol + '/auth?' + params, 302);
  });
  return { execute, vault, counts, placeKeys, visible(value: boolean) { showApp = value; }, values: () => values,
    observeDeployment(id: string) { providerDeployment = id; },
    health(input: AppDomainTarget) {
      assert.equal(input.projectId, 'consumer-project');
      assert.equal(input.environment, 'production');
      assert.equal(input.service.service, 'frontend');
      assert.equal(input.service.digest, 'sha256:' + 'c'.repeat(64));
      assert.deepEqual(input.command, { action: 'health', path: '/healthz' });
      const evidence = { domains: [], observedAt: new Date().toISOString() };
      return Response.json(input.service.deploymentId === providerDeployment
        ? { ...evidence, outcome: 'observed', endpoint: 'verified' }
        : { ...evidence, outcome: 'changed' });
    },
  };
}

type Consumer = {
  path: { teamId: string; appId: string; environment: string };
  scope: { installationId: string; teamId: string; appId: string; environment: string };
  api: string;
  identity: ReturnType<typeof createIdentityFixture>;
  auth: (subject?: string, azp?: string) => { Authorization: string };
  client: () => ReturnType<typeof createProductClient>;
  localOrigin: () => string;
  store: () => Pick<Store, 'hasAppRemovalDependants' | 'latestAppDeployment' | 'writeAppDeployment'>;
};

export async function verifyConsumerDelivery(t: TestContext, { buyer, bindingId, otherBindingId, serviceId, deployment, delivery, until,
  disconnect, restart }: {
  buyer: Consumer; bindingId: string; otherBindingId: string; serviceId: string; deployment: { id: string; pin: Plan['expected'] };
  delivery: ReturnType<typeof fixtureConsumerDelivery>;
  until: <T>(read: () => Promise<T | undefined>, description: string) => Promise<T>;
  disconnect: () => Promise<void>;
  restart?: () => Promise<void>;
}) {
  const headers = buyer.auth();
  const header = (key = randomUUID()) => ({ 'Idempotency-Key': key });
  const plan = (action: 'bind' | 'revoke', key = randomUUID(), environment = buyer.path.environment, auth = headers, id = bindingId) =>
    buyer.client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/binding-plans', {
      headers: auth, params: { path: { ...buyer.path, environment }, header: header(key) }, body: { action, bindingId: id, serviceId },
    });
  const approve = (review: Plan, auth = headers) => buyer.client().POST('/plans/{planId}/approvals', {
    headers: auth, params: { path: { planId: review.id }, header: header() }, body: { digest: review.digest },
  });
  const apply = (review: Plan, approvalId: string) => buyer.client().POST('/plans/{planId}/applications', {
    headers, params: { path: { planId: review.id }, header: header() }, body: { digest: review.digest, approvalId },
  });
  const read = (operationId: string) => buyer.client().GET('/operations/{operationId}', { headers, params: { path: { operationId } } });
  const bindings = () => buyer.client().GET('/teams/{teamId}/apps/{appId}/environments/{environment}/bindings', { headers, params: { path: buyer.path } });
  const wait = (id: string, state: 'uncertain' | 'succeeded') => until(async () => {
    const { data } = await read(id);
    return data?.state === state ? data : undefined;
  }, `Consumer operation ${id} did not report ${state}`);
  const retry = (operationId: string) => buyer.client().POST('/operations/{operationId}/retries', { headers,
    params: { path: { operationId }, header: header() } });

  const mcp = new Client({ name: 'consumer-delivery-acceptance', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(() => mcp.close());
  const token = signToken(buyer.identity, { subject: 'owner', audience: buyer.api + '/mcp',
    scope: 'platfolio.user bindings:plan bindings:read plan:read' });
  const connect = () => mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', buyer.localOrigin()), {
    requestInit: { headers: { Authorization: 'Bearer ' + token } },
  }));
  await connect();
  const health = () => buyer.client().POST('/teams/{teamId}/apps/{appId}/environments/{environment}/checks', {
    headers, params: { path: buyer.path, header: header() }, body: { kind: 'health' },
  });
  const requestKey = randomUUID();
  const preview = await plan('bind', requestKey);
  assert.equal(preview.response.status, 201, JSON.stringify(preview.error));
  const review = preview.data!;
  assert.deepEqual(review.blockers, []);
  assert.deepEqual(review.proposed, deployment.pin);
  assert.deepEqual(review.expected, deployment.pin);
  assert.equal((await plan('bind', randomUUID(), 'staging')).response.status, 404);
  assert.equal((await plan('bind', randomUUID(), 'production', buyer.auth('member'))).response.status, 403);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_binding', arguments: { ...buyer.path, requestKey,
    input: { action: 'bind', bindingId, serviceId } } })).structuredContent, { ok: true, result: review });
  assert.equal((await approve(review, buyer.auth('owner', 'automation-client'))).response.status, 403);
  const approval = await approve(review);
  assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
  const applied = await apply(review, approval.data!.id);
  assert.equal(applied.response.status, 202, JSON.stringify(applied.error));
  assert.equal(applied.data?.id, review.id);
  await wait(review.id, 'uncertain');
  assert.equal(delivery.counts.place, 0);
  assert.equal(await buyer.store().hasAppRemovalDependants(buyer.scope.appId, buyer.scope.environment), true);
  assert.equal((await plan('bind', randomUUID(), 'production', headers, otherBindingId)).response.status, 409);
  if (restart) {
    await mcp.close();
    await restart();
    await wait(review.id, 'uncertain');
    await connect();
  }
  delivery.visible(false);
  assert.equal((await retry(review.id)).response.status, 202);
  await wait(review.id, 'uncertain');
  assert.equal(delivery.counts.place, 1);
  delivery.visible(true);
  const store = buyer.store();
  const writeAppDeployment = store.writeAppDeployment.bind(store);
  store.writeAppDeployment = async (next) => {
    const saved = await writeAppDeployment(next);
    if (next.bindingOperationId !== review.id) return saved;
    assert.ok(saved);
    store.writeAppDeployment = writeAppDeployment;
    return undefined;
  };
  assert.equal((await retry(review.id)).response.status, 202);
  await wait(review.id, 'uncertain');
  assert.equal((await buyer.store().latestAppDeployment(buyer.scope))?.observed?.[0]?.deploymentId, 'fixture-web-bound');
  if (restart) {
    await mcp.close();
    await restart();
    await connect();
  }
  assert.equal((await retry(review.id)).response.status, 202);
  const verified = await wait(review.id, 'succeeded');
  assert.deepEqual(verified.observed, deployment.pin);
  assert.equal((await buyer.store().latestAppDeployment(buyer.scope))?.observed?.[0]?.deploymentId, 'fixture-web-bound');
  const checked = await health();
  assert.equal(checked.response.status, 202, JSON.stringify(checked.error));
  assert.equal(checked.data?.state, 'succeeded');
  assert.deepEqual(checked.data?.before, deployment.pin);
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation',
    arguments: { operationId: checked.data!.id } })).structuredContent, { ok: true, result: checked.data });
  assert.equal(delivery.counts.place, 1);
  assert.equal(delivery.placeKeys.length, 2);
  assert.equal(delivery.placeKeys[0], delivery.placeKeys[1]);
  const saved = (await bindings()).data!;
  const connected = saved.items.find(({ id }) => id === bindingId);
  assert.equal(connected?.state, 'ready');
  assert.equal(connected.credentialPresence?.status, 'set');
  assert.ok(!JSON.stringify([verified, saved]).includes(delivery.values()!.OIDC_CLIENT_SECRET!));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_list_service_bindings', arguments: buyer.path })).structuredContent,
    { ok: true, result: saved });

  await disconnect();
  const revoke = await plan('revoke');
  assert.equal(revoke.response.status, 201, JSON.stringify(revoke.error));
  const revocation = await approve(revoke.data!);
  assert.equal(revocation.response.status, 200, JSON.stringify(revocation.error));
  assert.equal((await apply(revoke.data!, revocation.data!.id)).response.status, 202);
  const removed = await wait(revoke.data!.id, 'succeeded');
  assert.deepEqual(removed.observed, deployment.pin);
  assert.deepEqual(delivery.counts, { place: 1, revoke: 1 });
  assert.equal(delivery.values(), undefined);
  assert.equal((await delivery.vault.read('clients', bindingId, buyer.path.environment)).grant, undefined);
  assert.equal((await bindings()).data?.items.find(({ id }) => id === bindingId)?.state, 'revoked');
  assert.equal(await buyer.store().hasAppRemovalDependants(buyer.scope.appId, buyer.scope.environment), false);
  const current = await buyer.store().latestAppDeployment(buyer.scope);
  assert.equal(current?.id, deployment.id);
  assert.equal(current?.observed?.[0]?.deploymentId, 'fixture-web-revoked');
  assert.equal(await buyer.store().latestAppDeployment({ ...buyer.scope, environment: 'staging' }), undefined);
  assert.equal((await health()).data?.state, 'succeeded');
  delivery.observeDeployment('fixture-web-unreviewed');
  const changed = await health();
  assert.equal(changed.data?.state, 'uncertain');
  assert.match(changed.data?.blockers[0]?.message ?? '', /applied deployment changed/i);
}
