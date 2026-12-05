import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';
import { draftCompose } from './fixtures/compose-draft.ts';

const database = process.env.PLATFOLIO_DB_URL;
test('an uploaded Compose draft preserves its exact source after restart and exposes only inspection to MCP', { skip: !database }, async (t) => {
  const identity = createIdentityFixture();
  const schema = 'app_drafts_' + randomUUID().replaceAll('-', '');
  process.env.PLATFOLIO_DB_SCHEMA = schema;
  process.env.PLATFOLIO_DB_MIGRATE = 'true';
  const env = { PLATFOLIO_INSTALLATION_ID: 'draft-spoke-fixture', PLATFOLIO_INSTALLATION_ROLE: 'private',
    PLATFOLIO_API_ORIGIN: 'https://spoke-api.fixture.test', PLATFOLIO_SITE_ORIGIN: 'https://spoke.fixture.test',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', HOST: '127.0.0.1', PORT: '0' };
  const config = configFromEnv(env);
  const keys: typeof fetch = async (input) => {
    assert.equal(String(input), env.PLATFOLIO_IDENTITY_JWKS_URI);
    return Response.json({ keys: [identity.jwk] });
  };
  const start = () => boot(config, keys, [productGateway(config, env, keys)]);
  let running: Awaited<ReturnType<typeof start>> | undefined = await start();
  const localOrigin = () => 'http://127.0.0.1:' + running!.address.port;
  const client = () => createProductClient({ baseUrl: localOrigin() + '/api/v2' });
  const auth = (subject: string, azp = 'platfolio-web') => ({
    Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', extra: { azp } }),
  });
  t.after(async () => { await running?.stop(); await dropSchema(database!, schema); });

  const owner = await running.ctx.store.resolvePerson({ issuer: identity.issuer, subject: 'draft-owner' });
  assert.ok(owner.ok);
  const teamId = 'draft-team-' + randomUUID();
  const team = await running.ctx.store.seedInstallationTeam({ id: teamId, personId: owner.value.person.id,
    name: 'draft-workspace', displayName: 'Draft workspace' });
  assert.ok(team.ok);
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
  await running.stop();
  running = undefined;
  running = await start();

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

  const mcp = new Client({ name: 'compose-draft-fixture', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(() => mcp.close());
  const credential = signToken(identity, { subject: 'draft-owner', audience: env.PLATFOLIO_API_ORIGIN + '/mcp',
    scope: 'platfolio.user apps:read apps:write' });
  await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', localOrigin()), {
    requestInit: { headers: { Authorization: 'Bearer ' + credential } },
  }));
  assert.ok((await mcp.listTools()).tools.every(({ name }) => name !== 'platfolio_get_app_compose_source'));
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_prepare_app_draft', arguments: { teamId, requestKey, input } })).structuredContent,
    { ok: true, result: first.data });
  assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_app_deployment_definition', arguments: path })).structuredContent,
    { ok: true, result: definition.data });
});
