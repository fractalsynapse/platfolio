import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { components } from '@platfolio/api-contract/product-types';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';

test('personal settings enforce revisions, source membership, verified recipients and public listing access through HTTP', async (t) => {
  const identity = createIdentityFixture();
  const env = { PLATFOLIO_API_ORIGIN: 'https://api.fixture.test', PLATFOLIO_SITE_ORIGIN: 'https://fixture.test',
    PLATFOLIO_INSTALLATION_ID: 'notification-fixture', PLATFOLIO_INSTALLATION_ROLE: 'hub',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', HOST: '127.0.0.1', PORT: '0' };
  const database = process.env.PLATFOLIO_DB_URL;
  const schema = 'notification_settings_' + randomUUID().replaceAll('-', '');
  if (database) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  const owner = signToken(identity, { scope: 'platfolio.user', subject: 'fixture-owner', extra: { azp: 'platfolio-web' } });
  const outsider = signToken(identity, { scope: 'platfolio.user', subject: 'fixture-visitor', extra: { azp: 'platfolio-web' } });
  let verified = true;
  const keys: typeof fetch = async (url, options) => {
    if (!String(url).endsWith('/platfolio-account-email/addresses')) return Response.json({ keys: [identity.jwk] });
    const bearer = new Headers(options?.headers).get('authorization');
    return Response.json({ addresses: [{ email: 'primary@example.test', primary: true, verified: true },
      ...(bearer === 'Bearer ' + owner ? [{ email: 'operations@example.test', primary: false, verified }] : [])] });
  };
  const config = configFromEnv(env);
  const running = await boot(config, keys, [productGateway(config, env, keys)]);
  t.after(async () => {
    await running.stop();
    if (database) await dropSchema(database, schema);
  });
  const endpoint = 'http://127.0.0.1:' + running.address.port + '/api/v2';
  const api = (token: string) => createProductClient({ baseUrl: endpoint, fetch: (request) => {
    request.headers.set('Authorization', 'Bearer ' + token);
    return fetch(request);
  } });
  const client = api(owner);
  const other = api(outsider);
  const key = (suffix: string = randomUUID()) => ({ 'Idempotency-Key': 'notification-test-' + suffix });

  const team = await client.POST('/teams', { body: { slug: 'notification-studio', displayName: 'Notification Studio' }, params: { header: key() } });
  assert.ok(team.data);
  const teamId = team.data.id;
  const preference = await client.GET('/account/notification-preferences');
  assert.deepEqual(preference.data, { email: false });
  const initial = preference.response.headers.get('ETag');
  assert.ok(initial);
  const preferenceHeader = { ...key('preference'), 'If-Match': initial };
  const enable = () => client.PUT('/account/notification-preferences', { params: { header: preferenceHeader }, body: { email: true } });
  assert.deepEqual((await enable()).data, { email: true });
  assert.deepEqual((await enable()).data, { email: true });
  assert.equal((await client.PUT('/account/notification-preferences', {
    params: { header: { ...key(), 'If-Match': initial } }, body: { email: false },
  })).response.status, 412);
  assert.deepEqual((await other.GET('/account/notification-preferences')).data, { email: false });

  const session = await client.GET('/account/session');
  assert.ok(session.data?.subjectId);
  const emailId = 'email-' + createHash('sha256')
    .update(session.data.subjectId + '\0operations@example.test').digest('hex');
  const input: components['schemas']['NotificationRuleWrite'] = {
    source: { kind: 'managed', teamId }, event: 'incident_opened', recipient: { kind: 'selected', emailId },
    frequency: 'daily', paused: false,
  };
  const create = (requestKey: ReturnType<typeof key>) => client.POST('/account/notification-rules', { params: { header: requestKey }, body: input });
  assert.equal((await other.POST('/account/notification-rules', { params: { header: key() }, body: input })).response.status, 404);
  const header = key('rule');
  const created = await Promise.all([create(header), create(header)]);
  assert.deepEqual(created.map(({ response }) => response.status), [201, 201], JSON.stringify(created.map(({ error }) => error)));
  const rule = created[0]?.data;
  assert.ok(rule);
  assert.equal(created[1]?.data?.id, rule.id);
  assert.equal(rule.emailStatus, 'ready');
  assert.ok(rule.nextDigestAt && Date.parse(rule.nextDigestAt) > Date.now());
  assert.equal((await create(key())).response.status, 409);
  assert.equal((await client.POST('/account/notification-rules', {
    params: { header }, body: { ...input, paused: true },
  })).response.status, 409);

  const path = { ruleId: rule.id };
  const read = () => client.GET('/account/notification-rules/{ruleId}', { params: { path } });
  assert.equal((await other.GET('/account/notification-rules/{ruleId}', { params: { path } })).response.status, 404);
  verified = false;
  assert.equal((await create(key())).response.status, 422);
  const suspended = await read();
  assert.equal(suspended.data?.emailStatus, 'recipient_unverified');
  assert.equal(suspended.data?.nextDigestAt, undefined);
  const revision = suspended.response.headers.get('ETag')!;
  const repaired = await client.PUT('/account/notification-rules/{ruleId}', { params: { path, header: { ...key(), 'If-Match': revision } },
    body: { ...input, recipient: { kind: 'primary' }, frequency: 'weekly' } });
  assert.equal(repaired.data?.emailStatus, 'ready');
  assert.equal((await client.PUT('/account/notification-rules/{ruleId}', { params: { path, header: { ...key(), 'If-Match': revision } },
    body: { ...input, recipient: { kind: 'primary' }, paused: true } })).response.status, 412);
  assert.equal((await client.DELETE('/account/notification-rules/{ruleId}', { params: { path, header: key() } })).response.status, 204);
  assert.deepEqual((await client.GET('/account/notification-rules')).data, { items: [] });

  const platform = await running.ctx.store.createMarketplacePlatform(teamId, { slug: 'fixture-starter', title: 'Starter Web', variant: 'starter-template' });
  assert.ok(platform.ok);
  const descriptor = { platformId: platform.value.id, version: '0.1.0', source: { repo: 'platfolio-fixtures/source-fixture', revision: 'a'.repeat(40) },
    installer: 'compose-source@1' as const, images: [] };
  let visibility: 'published' | 'unlisted' = 'published';
  const publishedAt = new Date().toISOString();
  t.mock.method(running.ctx.store, 'readMarketplaceCatalogPublications', async () => [{ platform: platform.value, descriptor, visibility,
    releaseId: 'fixture-starter-release', firstPublishedAt: publishedAt, publishedAt, delivery: 'source',
    composeDigest: 'sha256:' + 'b'.repeat(64), acquisitions: 0, publisher: 'fixture-publisher', summary: 'Starter Web' }]);
  const followPath = { listingId: platform.value.id };
  assert.equal((await client.PUT('/account/platform-follows/{listingId}', { params: { path: followPath, header: key() } })).response.status, 204);
  assert.deepEqual((await client.GET('/account/platform-follows')).data?.items.map(({ id }) => id), [platform.value.id]);
  assert.deepEqual((await other.GET('/account/platform-follows')).data, { items: [] });
  visibility = 'unlisted';
  assert.deepEqual((await client.GET('/account/platform-follows')).data, { items: [] });
  assert.equal((await other.PUT('/account/platform-follows/{listingId}', { params: { path: followPath, header: key() } })).response.status, 404);
  assert.equal((await client.DELETE('/account/platform-follows/{listingId}', { params: { path: followPath, header: key() } })).response.status, 204);
  visibility = 'published';
  assert.deepEqual((await client.GET('/account/platform-follows')).data, { items: [] });
});
