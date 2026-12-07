import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { captureSpokeRecovery } from '../../../packages/workspaces/src/recovery-bundle.ts';
import { publishRecoveryInventory } from '@platfolio/workspaces/recovery-inventory';
import { productGateway } from '../src/product.ts';
import { prepareRecoveryInventory } from './fixtures/spoke-recovery-rehearsal.ts';

const database = process.env.PLATFOLIO_DB_URL;

test('only the interactive local owner can read signed whole-spoke backup evidence', { skip: !database }, async (t) => {
  const issuer = createIdentityFixture();
  const subject = randomUUID();
  const teamId = 'team-' + subject;
  const installation = 'private-recovery-fixture';
  const directory = await mkdtemp(tmpdir() + '/platfolio-recovery-http-');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const prepared = await prepareRecoveryInventory(directory);
  const env = {
    PLATFOLIO_INSTALLATION_ID: installation, PLATFOLIO_INSTALLATION_ROLE: 'private', PLATFOLIO_INSTALL_OWNER_SUBJECT: subject,
    PLATFOLIO_API_ORIGIN: 'https://spoke-api.fixture.test', PLATFOLIO_SITE_ORIGIN: 'https://spoke.fixture.test',
    PLATFOLIO_ALLOWED_ORIGINS: 'https://spoke.fixture.test', PLATFOLIO_LAUNCH_TEAM: teamId,
    PLATFOLIO_LAUNCH_WORKER_URL: 'http://127.0.0.1:6001', PLATFOLIO_LAUNCH_WORKER_KEY: 'fixture-worker-key-at-least-thirty-two-characters',
    PLATFOLIO_IDENTITY_ISSUER: issuer.issuer, PLATFOLIO_IDENTITY_AUDIENCE: issuer.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: issuer.issuer + '/certs', HOST: '127.0.0.1', PORT: '0', ...prepared.env,
  };
  const config = configFromEnv(env);
  const keys: typeof fetch = async (input) => {
    if (String(input) === env.PLATFOLIO_IDENTITY_JWKS_URI) return Response.json({ keys: [issuer.jwk] });
    throw new Error('Recovery inventory does not require a hub or deployment provider');
  };
  const schema = 'spoke_recovery_' + randomUUID().replaceAll('-', '');
  process.env.PLATFOLIO_DB_SCHEMA = schema;
  process.env.PLATFOLIO_DB_MIGRATE = 'true';
  const app = await boot(config, keys, [productGateway(config, env, keys)]);
  t.after(async () => {
    await app.stop();
    await dropSchema(database!, schema);
  });
  const owner = await app.ctx.store.resolvePerson({ issuer: issuer.issuer, subject });
  assert.ok(owner.ok);
  assert.ok((await app.ctx.store.getTeamMember(teamId, owner.value.person.id)).ok);
  const origin = 'http://127.0.0.1:' + app.address.port;
  const product = createProductClient({ baseUrl: origin + '/api/v2' });
  const auth = (identity: string, azp = 'platfolio-web') => ({
    Authorization: 'Bearer ' + signToken(issuer, { subject: identity, scope: 'platfolio.user', extra: { azp } }),
  });
  const headers = auth(subject);
  const status = () => product.GET('/recovery/backup-status', { headers });
  const listing = (cursor?: string) => product.GET('/recovery/restore-points', { headers,
    params: { query: { limit: 1, ...(cursor ? { cursor } : {}) } } });
  assert.equal((await product.GET('/recovery/backup-status')).response.status, 401);
  assert.equal((await product.GET('/recovery/restore-points', { headers: auth('another-owner') })).response.status, 404);
  assert.equal((await product.GET('/recovery/restore-points', { headers: auth(subject, 'another-client') })).response.status, 403);
  assert.equal((await status()).data?.lastVerifiedAt, undefined);
  assert.deepEqual((await listing()).data?.items, []);
  const policy = { enabled: true, cadenceMinutes: 30, retentionDays: 7, coverage: [], storageConnectionId: 'owner-recovery-storage' };
  const savePolicy = (revision: string, key: string, body = policy, input = headers) => product.PUT('/recovery/backup-policy', {
    headers: input, params: { header: { 'If-Match': revision, 'Idempotency-Key': 'recovery-test-' + key } }, body,
  });
  const initial = (await status()).response.headers.get('etag');
  assert.ok(initial);
  assert.equal((await savePolicy(initial, 'owner-schedule')).response.status, 422);

  const archiveKey = randomBytes(32);
  const image = 'sha256:' + 'b'.repeat(64);
  const save = () => captureSpokeRecovery(directory, { workspace: installation, project: 'owner-local-project', uncovered: [],
    images: { database: image, identity: image, vault: image, registry: image } }, archiveKey,
  () => ({ stream: Readable.from(['fixture bytes']), done: Promise.resolve() }), async () => {});
  const points = [await save(), await save()];
  const published = await publishRecoveryInventory(directory, installation, archiveKey, prepared.secret, prepared.inventory);
  const current = await status();
  assert.equal(current.response.status, 200);
  assert.ok(current.response.headers.get('etag'));
  assert.equal(current.data?.lastVerifiedAt, published.observedAt);
  assert.ok(current.data?.coverage.includes('Local identity'));
  assert.equal(current.data?.policy.enabled, false);
  const [update, replay] = await Promise.all([savePolicy(initial, 'owner-schedule'), savePolicy(initial, 'owner-schedule')]);
  assert.equal(update.response.status, 202);
  assert.equal(replay.response.status, 202);
  assert.ok(update.data?.id);
  assert.equal(replay.data?.id, update.data.id);
  assert.equal((await savePolicy(initial, 'stale-request')).response.status, 412);
  assert.equal((await savePolicy(initial, 'owner-schedule', { ...policy, retentionDays: 8 })).response.status, 409);
  assert.equal((await savePolicy(initial, 'outside-owner', policy, auth('another-owner'))).response.status, 404);
  assert.deepEqual((await status()).data?.policy, policy);
  const operation = { path: { operationId: update.data.id } };
  assert.equal((await product.GET('/operations/{operationId}', { headers, params: operation })).data?.state, 'succeeded');
  assert.equal((await product.GET('/operations/{operationId}', { headers: auth('another-owner'), params: operation })).response.status, 404);
  const first = await listing();
  const cursor = first.data?.nextCursor;
  assert.ok(cursor);
  assert.deepEqual(first.data?.items[0]?.scope, { installationId: installation });
  const second = await listing(cursor);
  assert.deepEqual(new Set([first.data?.items[0]?.id, second.data?.items[0]?.id]), new Set(points.map(({ id }) => id)));
  assert.equal((await listing('wrong-cursor')).response.status, 400);
  const restBody = JSON.stringify([current.data, first.data, second.data]);
  for (const privateValue of [image, 'owner-local-project', prepared.inventory]) assert.ok(!restBody.includes(privateValue));
  const mcp = new Client({ name: 'recovery-boundary-test', version: '1.0.0' }, {
    versionNegotiation: { mode: { pin: '2026-07-28' } },
  });
  const access = signToken(issuer, { subject, audience: env.PLATFOLIO_API_ORIGIN + '/mcp', scope: 'platfolio.user recovery:read' });
  try {
    await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', origin), {
      requestInit: { headers: { Authorization: 'Bearer ' + access } },
    }));
    const names = (await mcp.listTools()).tools.map(({ name }) => name);
    assert.ok(!names.some((name) => name.includes('spoke') && (name.includes('backup') || name.includes('restore'))));
  } finally { await mcp.close(); }
});
