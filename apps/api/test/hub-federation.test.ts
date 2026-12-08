import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import type { components } from '@platfolio/api-contract/product-types';
import { managedSignInRegistration } from '../../control-plane/src/hub-sign-in-registration.ts';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;
test('the spoke gateway registers, links, signs in, disables and unlinks with the hub offline', { skip: !database }, async (t) => {
  const local = createIdentityFixture({ kid: 'spoke-federation' });
  const hub = createIdentityFixture({ kid: 'hub-federation' });
  const issuer = 'https://hub-identity.fixture.test/realms/platfolio';
  const hubApi = 'https://hub-api.fixture.test';
  const site = 'https://workspace.fixture.test';
  const teamId = 'private-workspace';
  const installationId = randomUUID();
  const environment = {
    PLATFOLIO_INSTALLATION_ID: installationId, PLATFOLIO_INSTALLATION_ROLE: 'private', PLATFOLIO_SITE_ORIGIN: site,
    PLATFOLIO_API_ORIGIN: 'https://workspace-api.fixture.test', PLATFOLIO_IDENTITY_ISSUER: local.issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: local.audience, PLATFOLIO_IDENTITY_JWKS_URI: local.issuer + '/certs',
    HOST: '127.0.0.1', PORT: '0',
  };
  const schema = 'federation_' + randomUUID().replaceAll('-', '');
  t.after(() => dropSchema(database!, schema));
  process.env.PLATFOLIO_DB_SCHEMA = schema;
  process.env.PLATFOLIO_DB_MIGRATE = 'true';
  const registration = managedSignInRegistration(randomBytes(32).toString('base64url'), issuer, hubApi, fetch);
  const placement = { id: installationId, teamId: 'hub-team', personId: 'hub-owner' };
  const clientId = 'platfolio-spoke-' + installationId + '-production';
  const config = { ...configFromEnv(environment), customerLaunch: { teamId, siteOrigin: site, workerUrl: 'http://127.0.0.1:1',
    workerKey: 'fixture-worker-key-only-for-test-1234' }, spokeSignInRegistration: registration.enrollment(placement, 'production') };
  let registerCount = 0;
  let exchangeCount = 0;
  let offline = true;
  let authorization: URL | undefined;
  const subject = 'hub-owner-subject';
  const hubToken = signToken(hub, { issuer, subject, audience: clientId, scope: 'openid platfolio.hub-sign-in', extra: { azp: clientId } });
  const transport: typeof fetch = async (input, options) => {
    const url = String(input);
    if (url === local.issuer + '/certs') return Response.json({ keys: [local.jwk] });
    if (url === hubApi + '/api/v1/marketplace/installation-sign-in-client') {
      registerCount++;
      assert.deepEqual(registration.verify(new Headers(options?.headers).get('authorization')?.slice(7)), { ...placement, environment: 'production' });
      return new Response(null, { status: offline ? 503 : 204 });
    }
    assert.equal(offline, false, 'Local access and disabling need no hub calls');
    if (url === issuer + '/protocol/openid-connect/certs') return Response.json({ keys: [hub.jwk] });
    assert.equal(url, issuer + '/protocol/openid-connect/token');
    const body = new URLSearchParams(String(options?.body));
    assert.equal(body.get('client_id'), clientId);
    assert.equal(body.get('redirect_uri'), site + '/callback');
    assert.equal(body.get('code'), 'fixture-code');
    assert.equal(createHash('sha256').update(body.get('code_verifier')!).digest('base64url'), authorization?.searchParams.get('code_challenge'));
    assert.equal(options?.redirect, 'error');
    exchangeCount++;
    return Response.json({ access_token: hubToken, token_type: 'Bearer' });
  };
  const start = () => boot(config, transport, [productGateway(config, environment, transport)]);
  let app = await start();
  t.after(() => app.stop());
  const owner = await app.ctx.store.resolvePerson({ issuer: local.issuer, subject: 'owner' });
  const member = await app.ctx.store.resolvePerson({ issuer: local.issuer, subject: 'member' });
  assert.ok(owner.ok && member.ok);
  assert.ok((await app.ctx.store.seedInstallationTeam({ id: teamId, name: 'workspace', personId: owner.value.person.id })).ok);
  assert.ok((await app.ctx.store.putTeamMember({ teamId, personId: member.value.person.id, role: 'member' })).ok);
  const identity = (subject: string) => signToken(local, { subject, scope: 'platfolio.user', extra: { azp: 'platfolio-web' } });
  const call = (path: string, method = 'GET', body?: object, token = identity('owner'), key: string = randomUUID()) =>
    fetch('http://127.0.0.1:' + app.address.port + '/api/v2' + path, { method,
      headers: { authorization: 'Bearer ' + token, 'Idempotency-Key': key, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
  const toggle = (enabled: boolean, token?: string, key?: string) => call('/identity/federation', 'PUT', { enabled }, token, key);
  const read = async () => (await call('/identity/federation')).json() as Promise<components['schemas']['Federation']>;
  async function finish(response: Response, state: string) {
    assert.equal(response.status, 202);
    const { id } = await response.json() as { id: string };
    for (let count = 0; count < 40; count++) {
      const operation = await (await call('/operations/' + id)).json() as { state?: string };
      if (operation.state === state) return id;
      await delay(50);
    }
    assert.fail('The federation operation did not reach ' + state);
  }
  assert.equal((await toggle(true, identity('member'))).status, 403);
  assert.equal((await call('/identity/federation', 'GET', undefined, identity('outside'))).status, 404);
  assert.deepEqual(await read(), { status: 'disabled', enabled: false, hubAccountLinked: false });
  await finish(await toggle(true), 'failed');
  assert.equal((await read()).status, 'failed');
  offline = false;
  const key = randomUUID();
  const enabled = await finish(await toggle(true, undefined, key), 'succeeded');
  assert.equal(await finish(await toggle(true, undefined, key), 'succeeded'), enabled);
  assert.equal(registerCount, 2);
  assert.equal((await call('/account/session', 'GET', undefined, hubToken)).status, 401);
  assert.equal((await call('/account/continuations', 'POST', { routeId: 'workspace' })).status, 422);
  const continuation = await call('/account/continuations', 'POST', { routeId: 'account-sign-in' });
  assert.equal(continuation.status, 200);
  const { id } = await continuation.json() as { id: string };
  assert.equal((await call('/account/hub-link', 'POST', { continuation: id }, identity('member'))).status, 409);
  const flow = await call('/account/hub-link', 'POST', { continuation: id });
  assert.equal(flow.status, 200);
  const handoff = await flow.json() as { href: string };
  authorization = new URL(handoff.href);
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authorization.searchParams.has('code_verifier'), false);
  const confirmation = { state: authorization.searchParams.get('state'), issuer, code: 'fixture-code' };
  await app.stop();
  app = await start();
  assert.equal((await call('/account/hub-link/confirmation', 'POST', { ...confirmation, issuer: site })).status, 409);
  assert.equal((await call('/account/hub-link/confirmation', 'POST', confirmation, identity('member'))).status, 409);
  assert.equal((await call('/account/hub-link/confirmation', 'POST', confirmation)).status, 204);
  assert.equal((await call('/account/hub-link/confirmation', 'POST', confirmation)).status, 409);
  assert.equal(exchangeCount, 1);
  const session = await call('/account/session', 'GET', undefined, hubToken);
  assert.equal(session.status, 200);
  assert.equal((await session.json() as { subjectId: string }).subjectId, owner.value.person.id);
  const agent = await fetch('http://127.0.0.1:' + app.address.port + '/mcp', {
    method: 'POST', headers: { authorization: 'Bearer ' + hubToken,
      'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(agent.status, 401);
  assert.equal((await read()).hubAccountLinked, true);
  offline = true;
  assert.equal((await call('/account/session')).status, 200);
  await finish(await toggle(false), 'succeeded');
  assert.equal((await read()).hubAccountLinked, true);
  assert.equal((await call('/account/session', 'GET', undefined, hubToken)).status, 401);
  assert.equal((await call('/account/hub-link', 'DELETE')).status, 204);
  assert.equal((await read()).hubAccountLinked, false);
  assert.equal((await call('/account/session')).status, 200);
  assert.equal(registerCount, 2);
});
