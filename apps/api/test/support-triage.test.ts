import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;
test('the publisher gateway returns the severity-first queue and owner-only idempotent replies', { skip: !database }, async (t) => {
  const issuer = createIdentityFixture();
  const schema = 'triage_gateway_' + randomUUID().replaceAll('-', '');
  const projectId = 'platfolio';
  const site = 'https://spoke.example.test';
  const hub = 'https://hub.example.test';
  const env = {
    PLATFOLIO_DEPLOY_PROFILE: 'spoke',
    PLATFOLIO_INSTALLATION_ID: 'publisher-fixture',
    PLATFOLIO_SITE_ORIGIN: site,
    PLATFOLIO_API_ORIGIN: 'https://api.spoke.example.test',
    PLATFOLIO_IDENTITY_ISSUER: issuer.issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: issuer.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: issuer.issuer + '/certs',
    PLATFOLIO_SUPPORT_PROJECT: JSON.stringify({ id: projectId, title: 'Platfolio', team: 'publisher-fixture',
      intakeOrigin: site, hubOrigin: hub, hubApiOrigin: hub, allowedOrigins: [site, hub] }),
    PLATFOLIO_SUPPORT_PUBLISHER: randomBytes(32).toString('base64url'),
    PLATFOLIO_DB_URL: database,
    PLATFOLIO_DB_SCHEMA: schema,
    PLATFOLIO_DB_MIGRATE: 'true',
    HOST: '127.0.0.1',
    PORT: '0',
  };
  const previousSchema = process.env.PLATFOLIO_DB_SCHEMA;
  const previousMigrate = process.env.PLATFOLIO_DB_MIGRATE;
  process.env.PLATFOLIO_DB_SCHEMA = schema;
  process.env.PLATFOLIO_DB_MIGRATE = 'true';
  let app: Awaited<ReturnType<typeof boot>> | undefined;
  t.after(async () => {
    await app?.stop();
    if (previousSchema === undefined) delete process.env.PLATFOLIO_DB_SCHEMA;
    else process.env.PLATFOLIO_DB_SCHEMA = previousSchema;
    if (previousMigrate === undefined) delete process.env.PLATFOLIO_DB_MIGRATE;
    else process.env.PLATFOLIO_DB_MIGRATE = previousMigrate;
    await dropSchema(database!, schema);
  });
  const config = configFromEnv(env);
  const keys: typeof fetch = async () => Response.json({ keys: [issuer.jwk] });
  app = await boot(config, keys, [productGateway(config, env, keys)]);
  const store = app.ctx.store;
  const publisher = await store.createTeam({ name: 'publisher-fixture' });
  const unrelated = await store.createTeam({ name: 'unrelated-fixture' });
  assert.ok(publisher.ok && unrelated.ok);
  const teamId = publisher.value.id;
  for (const [subject, target, role] of [
    ['owner', teamId, 'owner'], ['member', teamId, 'member'], ['unrelated', unrelated.value.id, 'owner'],
  ] as const) {
    const actor = await store.resolvePerson({ issuer: issuer.issuer, subject });
    assert.ok(actor.ok);
    assert.ok((await store.putTeamMember({ teamId: target, personId: actor.value.person.id, role })).ok);
  }
  const now = Date.now();
  const [high, boosted, ordinary, waiting] = await Promise.all([
    ['high', 'received', 3, false], ['normal', 'received', 2, true],
    ['normal', 'received', 4, false], ['critical', 'needs-clarification', 5, false],
  ].map(async ([severity, status, age, funded]) => {
    const id = randomUUID();
    const submittedAt = new Date(now - Number(age) * 60_000).toISOString();
    assert.ok(await store.saveSupportReport({
      id, projectId, severity: severity as 'high' | 'critical' | 'normal', type: 'issue',
      status: status as 'received' | 'needs-clarification', submittedAt, site, path: '/dashboard',
      reporter: 'opaque-reporter-not-for-clients', message: 'Feedback from the private spoke', attachments: [],
      history: [{ id: randomUUID(), by: 'submitter', at: submittedAt, status: 'received' }],
      proposalRef: randomUUID(), revision: 0,
      ...(funded ? { verifiedPriority: { credits: 50, validUntil: new Date(now + 60_000).toISOString() } } : {}),
    }, null));
    return id;
  }));
  const api = createProductClient({ baseUrl: 'http://127.0.0.1:' + app.address.port + '/api/v2' });
  const token = (subject: string) => ({ Authorization: 'Bearer ' + signToken(issuer, { subject, scope: 'platfolio.user' }) });
  const path = { teamId, projectId };
  const read = (subject: string) => api.GET('/teams/{teamId}/support/projects/{projectId}/reports', {
    headers: token(subject), params: { path },
  });
  const owner = await read('owner');
  assert.equal(owner.response.status, 200, JSON.stringify(owner.error));
  assert.deepEqual(owner.data?.items.map(item => item.report.id), [high, boosted, ordinary, waiting]);
  assert.equal(owner.data?.items[1]?.priority?.reason, 'team_boost');
  assert.equal(owner.data?.items[3]?.priority, undefined);
  assert.equal(JSON.stringify(owner.data).includes('opaque-reporter'), false);
  assert.equal((await read('member')).response.status, 404);
  assert.equal((await read('unrelated')).response.status, 404);
  const send = (message: string) => api.POST('/teams/{teamId}/support/projects/{projectId}/reports/{reportId}/messages', {
    headers: token('owner'), params: { path: { ...path, reportId: boosted! }, header: { 'Idempotency-Key': 'reviewed-message-fixture' } },
    body: { kind: 'clarification', message },
  });
  const response = await send('Which view was open?');
  assert.equal(response.response.status, 201, JSON.stringify(response.error));
  assert.deepEqual((await send('Which view was open?')).data, response.data);
  assert.equal((await send('Another message')).response.status, 409);
  assert.equal((await read('owner')).data?.items.find(item => item.report.id === boosted)?.report.status, 'clarification_needed');
});
