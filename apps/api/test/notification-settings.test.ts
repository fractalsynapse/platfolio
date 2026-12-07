import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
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
  const firstPublishedAt = new Date().toISOString();
  let newPublication: string | undefined;
  t.mock.method(running.ctx.store, 'readMarketplaceCatalogPublications', async () => {
    const common = { platform: platform.value, descriptor, visibility, firstPublishedAt, delivery: 'source' as const,
      composeDigest: 'sha256:' + 'b'.repeat(64), acquisitions: 0, publisher: 'fixture-publisher', summary: 'Starter Web' };
    return [{ ...common, releaseId: 'fixture-starter-release', publishedAt: firstPublishedAt }, ...(newPublication
      ? [{ ...common, descriptor: { ...descriptor, version: '0.1.1' }, releaseId: 'fixture-starter-next', publishedAt: newPublication }] : [])];
  });
  const followPath = { listingId: platform.value.id };
  assert.equal((await client.PUT('/account/platform-follows/{listingId}', { params: { path: followPath, header: key() } })).response.status, 204);
  assert.deepEqual((await client.GET('/account/platform-follows')).data?.items.map(({ id }) => id), [platform.value.id]);
  assert.deepEqual((await other.GET('/account/platform-follows')).data, { items: [] });
  const publicApi = createProductClient({ baseUrl: endpoint });
  const publicPath = { handle: 'notification-reader' };
  const publicProfile = () => publicApi.GET('/profiles/people/{handle}', { params: { path: publicPath } });
  const saveSharing = async (target: typeof client, sharedFollowIds: string[], visible = true) => {
    const profile = await target.GET('/account/profile');
    return target.PUT('/account/profile', { params: { header: { ...key(), 'If-Match': profile.response.headers.get('ETag')! } },
      body: { displayName: 'Notification reader', handle: publicPath.handle, public: visible, sharedFollowIds } });
  };
  assert.equal((await saveSharing(other, [followPath.listingId])).response.status, 422);
  assert.equal((await saveSharing(client, [], true)).response.status, 200);
  assert.deepEqual((await publicProfile()).data?.following ?? [], []);
  assert.equal((await saveSharing(client, [followPath.listingId])).response.status, 200);
  const following = (await publicProfile()).data?.following;
  assert.equal(following?.length, 1);
  assert.equal(following[0]?.listingId, followPath.listingId);
  assert.equal(following[0]?.publisher.handle, 'fixture-publisher');
  assert.equal(following[0]?.link.href, 'https://fixture.test/marketplace/' + followPath.listingId);
  assert.equal((await saveSharing(client, [followPath.listingId], false)).response.status, 200);
  assert.equal((await publicProfile()).response.status, 404);
  assert.equal((await saveSharing(client, [followPath.listingId])).response.status, 200);
  const subscribed = await client.POST('/account/notification-rules', { params: { header: key() }, body: {
    source: { kind: 'marketplace_follow', ...followPath }, event: 'release_published', frequency: 'weekly', recipient: { kind: 'primary' }, paused: false,
  } });
  assert.ok(subscribed.data);
  assert.deepEqual((await client.GET('/account/notifications')).data, { items: [], totalUnread: 0 });
  await delay(5);
  newPublication = new Date().toISOString();
  const until = Date.now() + 19000;
  let result = await client.GET('/account/notifications');
  while (!result.data?.items.length && Date.now() < until) {
    await delay(200);
    result = await client.GET('/account/notifications');
  }
  assert.equal(result.data?.totalUnread, 1);
  const notice = result.data?.items[0];
  assert.ok(notice);
  assert.ok(notice.event.link?.href.endsWith('/releases/fixture-starter-next'));
  assert.equal(notice.event.summary, 'Starter Web 0.1.1 published');
  assert.deepEqual((await other.GET('/account/notifications')).data, { items: [], totalUnread: 0 });
  visibility = 'unlisted';
  assert.deepEqual((await publicProfile()).data?.following ?? [], []);
  assert.equal((await saveSharing(client, [followPath.listingId])).response.status, 422);
  assert.deepEqual((await client.GET('/account/platform-follows')).data, { items: [] });
  assert.deepEqual((await client.GET('/account/notifications')).data, { items: [], totalUnread: 0 });
  assert.equal((await client.PUT('/account/notifications/{notificationId}', {
    params: { path: { notificationId: notice.id }, header: key() }, body: { read: true },
  })).response.status, 404);
  assert.equal((await other.PUT('/account/platform-follows/{listingId}', { params: { path: followPath, header: key() } })).response.status, 404);
  assert.equal((await client.DELETE('/account/platform-follows/{listingId}', { params: { path: followPath, header: key() } })).response.status, 204);
  visibility = 'published';
  assert.equal((await client.GET('/account/notifications')).data?.items[0]?.read, false);
  assert.deepEqual((await client.GET('/account/platform-follows')).data, { items: [] });
  assert.deepEqual((await publicProfile()).data?.following ?? [], []);
  assert.equal((await client.PUT('/account/platform-follows/{listingId}', { params: { path: followPath, header: key() } })).response.status, 204);
  assert.deepEqual((await publicProfile()).data?.following ?? [], []);
  assert.deepEqual((await client.GET('/account/profile')).data?.sharedFollowIds ?? [], []);

});
