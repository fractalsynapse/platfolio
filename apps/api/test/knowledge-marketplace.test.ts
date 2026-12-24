import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { inspectIntegrationTarball, integrationTarballIntegrity } from '../../../packages/integration-marketplace/src/index.ts';
import { productGateway } from '../src/product.ts';

const candidate = process.env.PLATFOLIO_KNOWLEDGE_TEST_ARTIFACT;
const fixtures = process.env.PLATFOLIO_KNOWLEDGE_TEST_XML;
const origin = process.env.PLATFOLIO_KNOWLEDGE_TEST_TREEDX_ORIGIN;
const token = process.env.PLATFOLIO_KNOWLEDGE_TEST_TREEDX_TOKEN;
const database = process.env.PLATFOLIO_DB_URL;

test('the assembled hub verifies, searches, reads and withdraws an exact packed TreeSeed release',
  { skip: !candidate || !fixtures || !origin || !token || !database, timeout: 90_000 }, async t => {
    const bytes = await readFile(candidate!);
    const xml = await readFile(fixtures!);
    const artifact = await inspectIntegrationTarball({ name: '@platfolio/treeseed', version: '1.0.0' }, bytes, integrationTarballIntegrity(bytes));
    const identity = createIdentityFixture();
    const env = {
      HOST: '127.0.0.1', PORT: '0',
      PLATFOLIO_API_ORIGIN: 'https://knowledge-api.example.test',
      PLATFOLIO_SITE_ORIGIN: 'https://knowledge-marketplace.example.test',
      PLATFOLIO_INSTALLATION_ID: 'knowledge-' + randomUUID(),
      PLATFOLIO_INTEGRATION_MARKETPLACE: 'on',
      PLATFOLIO_HUB_INTEGRATION_REVIEWER_SUBJECT: 'reviewer',
      PLATFOLIO_DEPLOY_PROFILE: 'hub',
      PLATFOLIO_IDENTITY_ISSUER: identity.issuer,
      PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
      PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs',
      PLATFOLIO_KNOWLEDGE_TREEDX_ORIGIN: origin,
      PLATFOLIO_KNOWLEDGE_TREEDX_TOKEN: token,
    };
    const request: typeof fetch = async input => String(input) === env.PLATFOLIO_IDENTITY_JWKS_URI
      ? Response.json({ keys: [identity.jwk] }) : new Response(null, { status: 404 });
    const schema = 'knowledge_http_' + randomUUID().replaceAll('-', '');
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
    const config = configFromEnv(env);
    let retainApprovedPackage!: (teamId: string) => Promise<string>;
    const gateway = await boot(config, request, [{
      id: 'retained-knowledge-candidate',
      requires: ['store'],
      async onBoot({ store }) {
        retainApprovedPackage = async teamId => {
          const release = await store.runtimeIntegrations.retain(artifact);
          await store.runtimeIntegrations.retainPublication({ ...release, placement: 'hub_and_spokes', publisher: teamId,
            publishedAt: new Date().toISOString() });
          return release.id;
        };
      },
    }, productGateway(config, env, request)]);
    t.after(async () => {
      await gateway.stop();
      await dropSchema(database!, schema);
    });

    const base = 'http://127.0.0.1:' + gateway.address.port + '/api/v2';
    const rest = createProductClient({ baseUrl: base });
    const reviewer = { authorization: 'Bearer ' + signToken(identity, { subject: 'reviewer', scope: 'platfolio.user', extra: { azp: 'platfolio-web' } }) };
    const write = () => ({ 'Idempotency-Key': randomUUID() });
    const team = await rest.POST('/teams', { headers: reviewer, params: { header: write() },
      body: { slug: 'knowledge-publisher', displayName: 'Knowledge publisher' } });
    assert.equal(team.response.status, 201);
    const teamId = team.data!.id;
    const release = await retainApprovedPackage(teamId);

    assert.equal((await rest.GET('/knowledge')).response.status, 404);
    const plan = await rest.POST('/administration/knowledge-integration/activation-plans', {
      headers: reviewer, params: { header: write() }, body: { releaseId: release, action: 'enable', expectedRevision: 0 },
    });
    assert.equal(plan.response.status, 201, JSON.stringify(plan.error));
    assert.deepEqual(plan.data!.blockers, []);
    const planPath = { planId: plan.data!.id };
    const approval = await rest.POST('/plans/{planId}/approvals', {
      headers: reviewer, params: { path: planPath, header: write() }, body: { digest: plan.data!.digest },
    });
    assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
    const activated = await rest.POST('/plans/{planId}/applications', {
      headers: reviewer, params: { path: planPath, header: write() }, body: { digest: plan.data!.digest, approvalId: approval.data!.id },
    });
    assert.equal(activated.data?.state, 'succeeded', JSON.stringify(activated.error));
    assert.deepEqual((await rest.GET('/knowledge')).data?.items, []);

    const sourceOrigin = 'https://offline-treeseed.example.invalid';
    const grant = await rest.POST('/teams/{teamId}/knowledge-publisher-grants', {
      headers: reviewer, params: { path: { teamId }, header: write() }, body: { sourceInstallationId: 'tree-hub-a', sourceOrigin },
    });
    assert.equal(grant.response.status, 201);
    assert.equal(grant.response.headers.get('cache-control'), 'no-store');
    const publisher = { authorization: 'Bearer ' + grant.data!.credential };
    const input = {
      title: 'Field notes', summary: 'Field notes collection', descriptor: {
        sourceInstallationId: 'tree-hub-a', sourceCollectionId: 'collection', sourceReleaseId: 'collection-release',
        citation: sourceOrigin + '/read/field-notes/collection-release', format: 'treeseed-collection-xml/1' as const,
        sha256: createHash('sha256').update(xml).digest('hex'), bytes: xml.byteLength, reuseTerms: 'CC BY 4.0',
        editions: [{ editionId: 'edition-1', bookId: 'book-1', number: 1, title: 'Rivers',
          citation: sourceOrigin + '/read/field-notes/collection-release#edition-1' }],
      },
    };
    const key = write();
    const begin = () => rest.POST('/teams/{teamId}/knowledge-publications', {
      headers: publisher, params: { path: { teamId }, header: key }, body: input,
    });
    const created = await begin();
    assert.equal(created.response.status, 201, JSON.stringify(created.error));
    assert.deepEqual((await begin()).data, created.data);
    const { id: publicationId, listingId, releaseId } = created.data!;
    assert.deepEqual((await rest.GET('/knowledge')).data?.items, []);
    const upload = await fetch(base + '/teams/' + teamId + '/knowledge-publications/' + publicationId + '/artifact', {
      method: 'PUT', headers: { ...publisher, ...write(), 'content-type': 'application/xml' }, body: Uint8Array.from(xml),
    });
    assert.equal(upload.status, 202, await upload.clone().text());
    let status: string | undefined;
    for (let i = 0; i < 50; i++) {
      const received = await rest.GET('/teams/{teamId}/knowledge-publications/{publicationId}', {
        headers: publisher, params: { path: { teamId, publicationId } },
      });
      status = received.data?.status;
      if (status === 'published') break;
      assert.notEqual(status, 'failed', JSON.stringify(received.data));
      await delay(1_000);
    }
    assert.equal(status, 'published');
    const result = await rest.GET('/knowledge/search', { params: { query: { q: 'riverbank', releaseId } } });
    assert.equal(result.response.status, 200, JSON.stringify(result.error));
    assert.equal(result.data?.items[0]?.edition.editionId, 'edition-1');
    assert.equal((await rest.GET('/knowledge')).data?.items[0]?.currentReleaseId, releaseId);
    const agentToken = signToken(identity, { subject: 'reader', audience: env.PLATFOLIO_API_ORIGIN + '/mcp', scope: 'knowledge:read' });
    const client = new Client({ name: 'knowledge-acceptance', version: '0.1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base), {
      requestInit: { headers: { authorization: 'Bearer ' + agentToken } },
    }));
    t.after(() => client.close());
    const exact = await client.callTool({ name: 'platfolio_get_knowledge_release', arguments: { listingId, releaseId } });
    assert.equal(exact.isError, false);
    assert.equal((exact.structuredContent as { result?: { descriptor: { sha256: string } } }).result?.descriptor.sha256, input.descriptor.sha256);


    const artifactUrl = base + '/knowledge/' + listingId + '/releases/' + releaseId + '/artifact';
    const download = await fetch(artifactUrl);
    assert.equal(download.status, 200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), xml);
    const withdrawn = await rest.PUT('/teams/{teamId}/knowledge-releases/{releaseId}/withdrawal', {
      headers: publisher, params: { path: { teamId, releaseId }, header: write() },
    });
    assert.equal(withdrawn.response.status, 204);
    assert.equal((await fetch(artifactUrl)).status, 404);
    assert.equal((await client.callTool({ name: 'platfolio_get_knowledge_release', arguments: { listingId, releaseId } })).isError, true);
    assert.equal((await rest.GET('/knowledge/search', { params: { query: { q: 'riverbank', releaseId } } })).response.status, 404);
    assert.deepEqual((await rest.GET('/knowledge')).data?.items, []);
    await client.close();
    if (process.env.PLATFOLIO_KNOWLEDGE_TEST_TREESEED_ROUNDTRIP) {
      const drill = await import(pathToFileURL(process.env.PLATFOLIO_KNOWLEDGE_TEST_TREESEED_ROUNDTRIP).href) as {
        exercise(input: { origin: string; teamId: string; credential: string }): Promise<void>;
      };
      await drill.exercise({ origin: new URL(base).origin, teamId, credential: grant.data!.credential });
    }
  });

const primaryServer = process.env.PLATFOLIO_KNOWLEDGE_TEST_SERVER;
const precedingServer = process.env.PLATFOLIO_KNOWLEDGE_TEST_PREVIOUS_SERVER;
const nextKnowledge = process.env.PLATFOLIO_KNOWLEDGE_TEST_UPGRADE_ARTIFACT;
test('the packed TreeSeed and published Server bundles activate in both orders and retain independent revisions', {
  skip: !candidate || !primaryServer || !precedingServer,
}, async () => {
  const { MemoryStore } = await import('@platfolio/contracts');
  const { readProductContract } = await import('@platfolio/api-contract/product');
  const { cordisIntegrationDriver, runtimeIntegrations } = await import('../../../packages/kernel/src/runtime-integrations.ts');
  const { productContributionPolicy } = await import('../src/product-contribution.ts');
  const contract = readProductContract({
    openapi: await readFile('docs/openapi.yaml', 'utf8'),
    sitemap: await readFile('docs/sitemap.yaml', 'utf8'),
    mcp: await readFile('docs/mcp.yaml', 'utf8'),
  });
  const approval = productContributionPolicy(contract);
  const packages = [
    { name: '@platfolio/treeseed', version: '1.0.0', path: candidate! },
    { name: '@platfolio/server', version: '0.13.15', path: precedingServer! },
    { name: '@platfolio/server', version: '0.13.16', path: primaryServer! },
    ...(nextKnowledge ? [{ name: '@platfolio/treeseed', version: '1.0.1', path: nextKnowledge }] : []),
  ];
  const artifacts = await Promise.all(packages.map(async ({ name, version, path }) => {
    const bytes = await readFile(path);
    const artifact = await inspectIntegrationTarball({ name, version }, bytes, integrationTarballIntegrity(bytes));
    assert.ok(approval(artifact.evidence.manifest));
    return artifact;
  }));

  for (const knowledgeFirst of [false, true]) {
    const store = new MemoryStore();
    const state = store.runtimeIntegrations;
    const runtime = runtimeIntegrations(state, { trusted: { api: cordisIntegrationDriver() }, sandbox: {} },
      assert.fail, artifact => approval(artifact.evidence.manifest));
    try {
      const [knowledge, server1, server2, upgrade] = await Promise.all(artifacts.map(async artifact => {
        const release = await state.retain(artifact);
        await state.retainPublication({ ...release, placement: 'hub_and_spokes', publishedAt: new Date().toISOString(), publisher: 'fixture-team' });
        return release.id;
      }));
      assert.ok(knowledge && server1 && server2);
      const hub = { kind: 'workspace' } as const;
      const team = { kind: 'team', teamId: 'fixture-team' } as const;
      const knowledgeName = '@platfolio/treeseed';
      const serverName = '@platfolio/server';
      const activate = (name: string, releaseId: string, scope: typeof hub | typeof team, expectedRevision: number,
        action: 'enable' | 'update' | 'disable' | 'rollback') =>
        runtime.change({ scope, changeId: randomUUID(), actorId: 'fixture-admin', package: name, expectedRevision,
          action, releaseId, installationRole: 'hub' });
      const observed = (name: string, scope: typeof hub | typeof team,
        capability: 'knowledge-marketplace' | 'installation') =>
        runtime.use(scope, name, 'api', capability, async (_binding, pin) => pin.releaseId);

      for (const [name, id, scope] of (knowledgeFirst
        ? [[knowledgeName, knowledge, hub], [serverName, server1, team]] as const
        : [[serverName, server1, team], [knowledgeName, knowledge, hub]] as const)) {
        assert.equal((await activate(name, id, scope, 0, 'enable')).kind, 'changed');
      }
      assert.equal(await observed(serverName, team, 'installation'), server1);
      assert.equal(await observed(knowledgeName, hub, 'knowledge-marketplace'), knowledge);

      let started!: () => void;
      let unblock!: () => void;
      const inUse = new Promise<void>(resolve => { started = resolve; });
      const wait = new Promise<void>(resolve => { unblock = resolve; });
      const draining = runtime.use(hub, knowledgeName, 'api', 'knowledge-marketplace', async (_binding, pin) => {
        started();
        await wait;
        return pin.releaseId;
      });
      try {
        await inUse;
        assert.equal((await activate(serverName, server2, team, 1, 'update')).kind, 'changed');
        assert.equal((await activate(serverName, server1, team, 2, 'rollback')).kind, 'changed');
        assert.equal((await activate(serverName, server1, team, 3, 'disable')).kind, 'changed');
        assert.equal(await observed(serverName, team, 'installation'), undefined);
      } finally { unblock(); }
      assert.equal(await draining, knowledge);

      assert.equal((await activate(serverName, server1, team, 4, 'enable')).kind, 'changed');
      let serverStarted!: () => void;
      let finishServer!: () => void;
      const serverInUse = new Promise<void>(resolve => { serverStarted = resolve; });
      const serverFinishing = new Promise<void>(resolve => { finishServer = resolve; });
      const drainingServer = runtime.use(team, serverName, 'api', 'installation', async (_binding, pin) => {
        serverStarted();
        await serverFinishing;
        return pin.releaseId;
      });
      try {
        await serverInUse;
        if (upgrade) {
          assert.equal((await activate(knowledgeName, upgrade, hub, 1, 'update')).kind, 'changed');
          assert.equal(await observed(knowledgeName, hub, 'knowledge-marketplace'), upgrade);
          assert.equal((await activate(knowledgeName, knowledge, hub, 2, 'rollback')).kind, 'changed');
          assert.equal(await observed(knowledgeName, hub, 'knowledge-marketplace'), knowledge);
        }
        assert.equal((await activate(knowledgeName, knowledge, hub, upgrade ? 3 : 1, 'disable')).kind, 'changed');
        assert.equal(await observed(knowledgeName, hub, 'knowledge-marketplace'), undefined);
        assert.equal(await observed(serverName, team, 'installation'), server1);
        assert.equal((await state.current(team, serverName))?.revision, 5);
      } finally { finishServer(); }
      assert.equal(await drainingServer, server1);
    } finally {
      runtime.close();
      await store.close();
    }
  }
});
