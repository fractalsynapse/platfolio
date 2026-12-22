import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { productGateway } from '../src/product.ts';
import { inspectIntegrationTarball, integrationTarballIntegrity } from '../../../packages/integration-marketplace/src/index.ts';

async function fixturePackage(name: string, capability = 'dns') {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-integrations-http-'));
  try {
    const version = '1.0.0';
    await writeFile(join(directory, 'index.mjs'), 'export default () => ({ dns: { check: () => "verified" } });');
    await writeFile(join(directory, 'package.json'), JSON.stringify({
      name, version, platfolioIntegration: { format: 1, sdk: '1.0.0', entry: './index.mjs', capabilities: [
        { name: capability, targets: [{ role: 'hub', process: 'api' }, { role: 'spoke', process: 'installation-worker' }],
          permissions: [{ operation: 'lookup', resource: 'dns-zone', access: 'read' }] },
      ] },
    }));
    const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--json'], { cwd: directory, encoding: 'utf8' }));
    const tarball = await readFile(join(directory, String(filename)));
    return inspectIntegrationTarball({ name, version }, tarball, integrationTarballIntegrity(tarball));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('assembled hub serves exact integration reviews, activates an approved team pin, and restricts community packages to spokes', async t => {
  const identity = createIdentityFixture();
  const official = await fixturePackage('@platfolio/cloudflare');
  const server = await fixturePackage('@platfolio/server', 'hosting');
  const community = await fixturePackage('@platfolio-fixtures/dns');
  const api = 'https://integration-marketplace-api.example.test';
  const env = {
    PLATFOLIO_API_ORIGIN: api,
    PLATFOLIO_SITE_ORIGIN: 'https://integration-marketplace.example.test',
    PLATFOLIO_INSTALLATION_ID: 'integration-marketplace',
    PLATFOLIO_INTEGRATION_MARKETPLACE: 'on',
    PLATFOLIO_HUB_INTEGRATION_REVIEWER_SUBJECT: 'reviewer',
    PLATFOLIO_DEPLOY_PROFILE: 'hub',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer,
    PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs',
    HOST: '127.0.0.1', PORT: '0',
  };
  const name = community.evidence.manifest.name;
  const version = community.evidence.manifest.version;
  const registry = 'https://registry.npmjs.org';
  const tarball = registry + '/' + name + '/-/dns-1.0.0.tgz';
  let challenge: string | undefined;
  const request: typeof fetch = async input => {
    const url = String(input);
    if (url === env.PLATFOLIO_IDENTITY_JWKS_URI) return Response.json({ keys: [identity.jwk] });
    if (url === tarball) return new Response(community.tarball);
    if (url === registry + '/' + encodeURIComponent(name) + '/' + version) {
      return Response.json({ name, version, dist: { tarball, integrity: community.evidence.integrity } });
    }
    if (url === registry + '/-/package/' + encodeURIComponent(name) + '/dist-tags') {
      return Response.json(challenge ? { [challenge]: version } : {});
    }
    return new Response(null, { status: 404 });
  };
  const config = configFromEnv(env);
  const database = process.env.PLATFOLIO_DB_URL;
  const schema = 'integration_http_' + randomUUID().replaceAll('-', '');
  if (database) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  let officialRelease: string | undefined;
  const gateway = await boot(config, request, [{
    id: 'verified-integration-fixture',
    requires: ['store'],
    async onBoot({ store }) {
      const released = await store.runtimeIntegrations.retain(official);
      await store.runtimeIntegrations.retainPublication({ ...released, placement: 'hub_and_spokes', publisher: 'Platfolio',
        publishedAt: new Date().toISOString() });
      officialRelease = released.id;
      const serverRelease = await store.runtimeIntegrations.retain(server);
      await store.runtimeIntegrations.retainPublication({ ...serverRelease, placement: 'hub_and_spokes', publisher: 'Platfolio',
        publishedAt: new Date().toISOString() });
    },
  }, productGateway(config, env, request)]);
  t.after(async () => {
    await gateway.stop();
    if (database) await dropSchema(database, schema);
  });
  const local = 'http://127.0.0.1:' + gateway.address.port;
  const rest = createProductClient({ baseUrl: local + '/api/v2' });
  const auth = (subject: string, azp = 'platfolio-web') =>
    ({ Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', extra: { azp } }) });
  const owner = auth('owner');
  const reviewer = auth('reviewer');
  const requester = () => ({ 'Idempotency-Key': randomUUID() });
  const team = await rest.POST('/teams', { headers: owner, params: { header: requester() },
    body: { slug: 'deployment-team', displayName: 'Deployment team' } });
  assert.equal(team.response.status, 201);
  assert.ok(team.data && officialRelease);
  const path = { teamId: team.data.id };
  assert.equal((await rest.GET('/teams/{teamId}/integrations/installed', { params: { path } })).response.status, 401);
  assert.equal((await rest.GET('/teams/{teamId}/integrations/installed', { headers: reviewer, params: { path } })).response.status, 404);
  assert.equal((await rest.GET('/administration/integration-reviews', { headers: owner })).response.status, 403);
  assert.equal((await rest.GET('/teams/{teamId}/integrations/staging-candidates', { headers: owner, params: { path } })).response.status, 404);
  assert.equal((await rest.POST('/administration/integration-reviews/staging-candidates', {
    headers: reviewer, params: { header: requester() },
    body: { receiptId: 'server-42-1', expectedManifestDigest: 'sha256:' + 'a'.repeat(64) },
  })).response.status, 404);
  const officialCatalog = await rest.GET('/integrations/{integrationId}/releases', { params: { path: { integrationId: 'cloudflare' } } });
  assert.equal(officialCatalog.data?.items[0]?.bundleDigest, official.evidence.bundleDigest);
  const hosting = await rest.GET('/integrations', { params: { query: { category: 'hosting' } } });
  assert.equal(hosting.response.status, 200);
  assert.deepEqual(hosting.data?.items.filter(({ id }) => id === 'server' || id === 'ssh').map(({ id }) => id), ['server']);
  const search = await rest.GET('/integrations', { params: { query: { q: 'ssh' } } });
  assert.deepEqual(search.data?.items.map(({ id }) => id), ['server']);
  const oldServerPath = { integrationId: 'ssh' };
  const legacyServer = await rest.GET('/integrations/{integrationId}', { params: { path: oldServerPath } });
  assert.equal(legacyServer.data?.id, 'server');
  assert.equal(legacyServer.data?.readiness, 'available');
  const legacyServerReleases = await rest.GET('/integrations/{integrationId}/releases', { params: { path: oldServerPath } });
  assert.equal(legacyServerReleases.data?.items[0]?.bundleDigest, server.evidence.bundleDigest);
  const plan = await rest.POST('/teams/{teamId}/integrations/plans', { headers: owner, params: { path, header: requester() },
    body: { package: '@platfolio/cloudflare', action: 'enable', releaseId: officialRelease, expectedRevision: 0 } });
  assert.equal(plan.response.status, 201);
  assert.ok(plan.data);
  assert.deepEqual(plan.data.blockers, []);
  const planPath = { planId: plan.data.id };
  const approval = await rest.POST('/plans/{planId}/approvals', { headers: owner, params: { path: planPath, header: requester() },
    body: { digest: plan.data.digest } });
  assert.equal(approval.response.status, 200);
  assert.ok(approval.data);
  const body = { digest: plan.data.digest, approvalId: approval.data.id };
  assert.equal((await rest.POST('/plans/{planId}/applications', {
    headers: auth('owner', 'platfolio-cli'), params: { path: planPath, header: requester() }, body,
  })).response.status, 403);
  const execution = await rest.POST('/plans/{planId}/applications', {
    headers: owner, params: { path: planPath, header: requester() }, body,
  });
  assert.equal(execution.response.status, 202);
  assert.equal(execution.data?.state, 'succeeded');
  const observed = await rest.GET('/operations/{operationId}', { headers: owner, params: { path: { operationId: plan.data.id } } });
  assert.equal(observed.response.status, 202);
  assert.deepEqual(observed.data, execution.data);
  const installed = await rest.GET('/teams/{teamId}/integrations/installed', { headers: owner, params: { path } });
  assert.equal(installed.data?.items[0]?.releaseId, officialRelease);
  assert.equal(installed.data?.items[0]?.revision, 1);

  const submission = await rest.POST('/teams/{teamId}/publishing/integration-submissions', {
    headers: owner, params: { path, header: requester() },
    body: { package: name, version, source: 'https://github.com/platfolio-fixtures/dns', notes: 'Fixture', proof: 'package_control_challenge' },
  });
  assert.equal(submission.response.status, 201);
  assert.ok(submission.data);
  const submissionPath = { submissionId: submission.data.id };
  const decision = { action: 'approve_and_publish', expectedStatus: 'in_review', expectedDigest: submission.data.bundleDigest, reason: 'Checked exact release' } as const;
  const decide = (headers: ReturnType<typeof auth>) => rest.POST('/administration/integration-reviews/{submissionId}/decisions', {
    headers, params: { path: submissionPath, header: requester() }, body: decision,
  });
  assert.equal((await decide(owner)).response.status, 403);
  assert.equal((await decide(reviewer)).response.status, 422);
  challenge = submission.data.ownerInstruction?.match(/platfolio-proof-[a-f0-9]{32}/)?.[0];
  assert.ok(challenge);
  const published = await decide(reviewer);
  assert.equal(published.data?.status, 'published');
  assert.ok(published.data?.releaseId);
  const blocked = await rest.POST('/teams/{teamId}/integrations/plans', { headers: owner, params: { path, header: requester() },
    body: { package: name, action: 'enable', expectedRevision: 0, releaseId: published.data.releaseId } });
  assert.equal(blocked.data?.blockers[0]?.code, 'unsupported_capability');

  const mcp = new Client({ name: 'integration-acceptance', version: '0.1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(() => mcp.close());
  const token = signToken(identity, { audience: api + '/mcp', scope: 'integration:read' });
  await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', local), { requestInit: { headers: { Authorization: 'Bearer ' + token } } }));
  const tools = await mcp.listTools();
  assert.ok(!tools.tools.some(tool => tool.name === 'platfolio_list_staging_integration_candidates'));
  const listed = await mcp.callTool({ name: 'platfolio_list_integration_releases', arguments: { integrationId: 'cloudflare' } });
  assert.deepEqual(listed.structuredContent, { ok: true, result: officialCatalog.data });
});
