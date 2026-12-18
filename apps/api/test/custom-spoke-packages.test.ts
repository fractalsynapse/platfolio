import { customSpokePackageFixture } from './fixtures/custom-spoke-package.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv, installationAuthorizationCallback } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';

test('a team resumes, upgrades, and removes its original project on attested packages', async (t) => {
  const first = customSpokePackageFixture(1);
  const second = customSpokePackageFixture(2);
  const identity = createIdentityFixture();
  const apiOrigin = 'https://api.fixture.example.test';
  const env = { PLATFOLIO_API_ORIGIN: apiOrigin, PLATFOLIO_SITE_ORIGIN: 'https://fixture.example.test',
    PLATFOLIO_INSTALLATION_ID: 'custom-package-fixture', PLATFOLIO_DEPLOY_PROFILE: 'hub',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', HOST: '127.0.0.1', PORT: '0' };
  const config = configFromEnv(env);
  config.hubBootstrapKey = 'h'.repeat(43);
  config.installation = { returnTo: env.PLATFOLIO_SITE_ORIGIN, configuration: {
    clientId: 'fixture-client', callback: apiOrigin + '/callback', templateCode: 'fixture-template',
    installer: first.admission.artifact.installer, revision: first.recipe.revision, templateDigest: first.recipe.templateDigest,
  } };
  let submissions = 0;
  let retries = 0;
  let upgrades = 0;
  let removals = 0;
  const projectId = randomUUID();
  const removalInventory = { digest: 'sha256:' + 'f'.repeat(64), placementDigest: 'sha256:' + 'e'.repeat(64),
    services: ['private-site-production'], volumes: ['fixture-data'], domains: ['private-site.up.railway.app'] };
  config.installationProvider = { returnTo: env.PLATFOLIO_SITE_ORIGIN, provider: {
    id: 'railway', revision: first.recipe.revision,
    authorize: () => ({ state: 'fixture-admission-state', url: 'https://railway.example.test/authorize', async complete() {
      return {
        expires: Date.now() + 60_000, workspaces: [{ id: 'fixture-workspace', name: 'Fixture workspace' }],
        async launch() { assert.fail('Use the journal-bound launch entry point'); },
        async recover(_input, observer, recovery) {
          assert.deepEqual(recovery.recipe, first.recipe);
          if (!recovery.projectCreateSubmitted) {
            await recovery.beforeProjectCreate?.();
            submissions++;
            await observer.project(projectId);
            await recovery.beforeWrite('production');
            throw new Error('The provider accepted the request and the connection closed');
          }
          retries++;
          assert.equal(recovery.projectId, projectId);
          assert.deepEqual(recovery.submitted, ['production']);
          await observer.environment('production', 'https://private-site.up.railway.app');
        },
        async inspectRemoval(target) {
          assert.equal(target.projectId, projectId);
          return removalInventory;
        },
        async maintain(target, action, observer, beforeWrite) {
          assert.equal(target.projectId, projectId);
          assert.deepEqual(target.requested, ['production']);
          if (action.action === 'wipe') {
            assert.equal(action.inventoryDigest, removalInventory.digest);
            await beforeWrite();
            removals++;
            await observer.step('Verify the hosting project is gone', 'READY');
            return;
          }
          assert.deepEqual(action.recipe, second.recipe);
          await beforeWrite();
          upgrades++;
          await observer.environment('production', 'https://private-site.up.railway.app');
        },
      };
    } }),
    authorizeProject(target) {
      const authorization = this.authorize();
      return { state: 'fixture-project-state', url: 'https://railway.example.test/authorize?state=fixture-project-state', async complete(input) {
        const grant = await authorization.complete(input);
        return { expires: grant.expires, workspaces: [], maintain: grant.maintain!,
          project: { id: target.projectId, workspaceId: target.workspaceId, name: target.name, spokeId: target.id },
          async launch() { assert.fail('Project consent cannot launch a spoke'); } };
      } };
    },
  } };
  const database = process.env.PLATFOLIO_DB_URL;
  const schema = 'custom_spoke_' + randomUUID().replaceAll('-', '');
  if (database) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  const keys: typeof fetch = async () => Response.json({ keys: [identity.jwk] });
  const app = await boot(config, keys, [productGateway(config, env, keys)]);
  t.after(async () => {
    await app.stop();
    if (database) await dropSchema(database, schema);
  });
  const origin = 'http://127.0.0.1:' + String(app.address.port);
  const rest = createProductClient({ baseUrl: origin + '/api/v2' });
  const human = (subject: string) => ({ Authorization: 'Bearer ' + signToken(identity, {
    subject, scope: 'platfolio.user', email: subject + '@example.test', emailVerified: true, extra: { azp: 'platfolio-web' },
  }) });
  const headers = human('fixture-owner');
  const create = (slug: string, actor: typeof headers) => rest.POST('/teams', { headers: actor,
    body: { slug, displayName: slug }, params: { header: { 'Idempotency-Key': 'fixture-team-' + slug } } });
  const team = (await create('package-fixture', headers)).data!;
  const otherHeaders = human('fixture-outsider');
  const other = (await create('ungranted-fixture', otherHeaders)).data!;
  assert.ok(team && other);
  const { spokePackages } = app.ctx.store;
  assert.equal(await spokePackages.admit(team.id, first.release.id, 'fixture-operator', first.admission), true);
  assert.equal(await spokePackages.admit(team.id, first.release.id, 'fixture-operator', first.admission), false);
  assert.equal(await spokePackages.admit(team.id, second.release.id, 'fixture-operator', second.admission), true);
  assert.ok(!(await rest.GET('/spoke-packages', { headers })).data?.items.some(({ id }) => id === first.release.id));
  const catalog = await rest.GET('/spoke-packages', { headers, params: { query: { teamId: team.id } } });
  assert.equal(catalog.response.status, 200);
  assert.equal(catalog.data?.items.length, 3);
  assert.doesNotMatch(JSON.stringify(catalog.data), /serializedConfig|signerWorkflow|defaultValue/);
  assert.equal((await rest.GET('/spoke-packages', { headers, params: { query: { teamId: other.id } } })).response.status, 404);
  assert.equal((await rest.GET('/spoke-packages/{releaseId}', { headers: otherHeaders,
    params: { path: { releaseId: first.release.id }, query: { teamId: other.id } } })).response.status, 404);

  const mcp = new Client({ name: 'custom-package-acceptance', version: '1.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  const transport = new StreamableHTTPClientTransport(new URL('/mcp', origin), { requestInit: { headers: {
    Authorization: 'Bearer ' + signToken(identity, { subject: 'fixture-owner', audience: apiOrigin + '/mcp', scope: 'platfolio.user spokes:read' }),
  } } });
  await mcp.connect(transport);
  try {
    const result = await mcp.callTool({ name: 'platfolio_list_spoke_packages', arguments: { teamId: team.id } });
    assert.deepEqual(result.structuredContent, { ok: true, result: catalog.data });
  } finally { await mcp.close(); }

  const path = { teamId: team.id };
  const key = () => ({ 'Idempotency-Key': randomUUID() });
  assert.equal((await rest.POST('/teams/{teamId}/connections', { headers, params: { path, header: key() },
    body: { integrationId: 'railway', label: 'Railway', continuation: 'new-spoke' } })).response.status, 200);
  const callback = '?state=fixture-admission-state&code=fixture-code&iss=https://railway.example.test';
  assert.equal((await fetch(origin + installationAuthorizationCallback + callback, { redirect: 'manual' })).status, 303);
  const connection = (await rest.GET('/teams/{teamId}/connections', { headers, params: { path } })).data?.items[0];
  assert.ok(connection);
  const launch = { action: 'launch' as const, name: 'fixture-spoke', packageReleaseId: first.release.id,
    hostingConnectionId: connection.id, providerWorkspace: 'fixture-workspace' };
  assert.equal((await rest.POST('/teams/{teamId}/spoke-plans', { headers, params: { path, header: key() }, body: launch })).response.status, 409);
  const plan = (await rest.POST('/teams/{teamId}/spoke-plans', { headers, params: { path, header: key() },
    body: { ...launch, packageEvidenceDigest: first.release.buildEvidence!.digest } })).data;
  assert.deepEqual(plan?.spokePackage, first.release.buildEvidence);
  assert.ok(plan);
  async function apply(review: typeof plan) {
    assert.ok(review);
    const path = { planId: review.id };
    const approval = (await rest.POST('/plans/{planId}/approvals', {
      headers, params: { path, header: key() }, body: { digest: review.digest },
    })).data;
    assert.ok(approval);
    const response = await rest.POST('/plans/{planId}/applications', {
      headers, params: { path, header: key() }, body: { digest: review.digest, approvalId: approval.id },
    });
    assert.equal(response.response.status, 202, JSON.stringify(response.error));
  }
  async function read(id: string, state: 'failed' | 'succeeded') {
    for (let attempt = 0; attempt < 50; attempt++) {
      const result = await rest.GET('/operations/{operationId}', { headers, params: { path: { operationId: id } } });
      if (result.data?.state === state) return result.data;
      await delay(30);
    }
    assert.fail('Operation did not reach ' + state);
  }
  await apply(plan);
  assert.deepEqual((await read(plan.id, 'failed')).spokePackage, first.release.buildEvidence);
  assert.equal(await spokePackages.withdraw(team.id, first.release.id, 'fixture-operator'), true);
  assert.equal((await rest.GET('/spoke-packages/{releaseId}', { headers,
    params: { path: { releaseId: first.release.id }, query: { teamId: team.id } } })).response.status, 404);
  assert.equal((await rest.POST('/operations/{operationId}/retries', {
    headers, params: { path: { operationId: plan.id }, header: key() },
  })).response.status, 202);
  assert.deepEqual((await read(plan.id, 'succeeded')).observed, first.release.pin);
  assert.equal(submissions, 1);
  assert.equal(retries, 1);

  const projectConsent = await rest.POST('/teams/{teamId}/connections', { headers, params: { path, header: key() },
    body: { integrationId: 'railway', label: 'Railway', continuation: 'workspace-update-' + plan.id } });
  assert.equal(projectConsent.response.status, 200, JSON.stringify(projectConsent.error));
  assert.equal((await fetch(origin + installationAuthorizationCallback +
    callback.replace('fixture-admission-state', 'fixture-project-state'), { redirect: 'manual' })).status, 303);
  const update = (await rest.POST('/teams/{teamId}/spoke-plans', { headers, params: { path, header: key() },
    body: { action: 'update', spokeId: plan.id, expectedReleaseId: first.release.id, packageReleaseId: second.release.id,
      packageEvidenceDigest: second.release.buildEvidence!.digest } })).data;
  assert.deepEqual(update?.spokePackage, second.release.buildEvidence);
  assert.ok(update);
  await apply(update);
  assert.deepEqual((await read(update.id, 'succeeded')).observed, second.release.pin);
  const installed = (await rest.GET('/teams/{teamId}/spokes/{spokeId}', {
    headers, params: { path: { ...path, spokeId: plan.id } },
  })).data;
  assert.deepEqual(installed?.spokePackage, second.release.buildEvidence);
  const audit = (await app.ctx.store.recentAuditForTargets([team.id], 100)).filter((entry) => entry.action.startsWith('spoke.package.'));
  assert.equal(audit.filter(({ action }) => action === 'spoke.package.admitted').length, 2);
  assert.equal(audit.filter(({ action }) => action === 'spoke.package.withdrawn').length, 1);
  assert.equal(upgrades, 1);
  assert.equal(submissions, 1);

  assert.equal(await spokePackages.withdraw(team.id, second.release.id, 'fixture-operator'), true);
  const removal = await rest.POST('/teams/{teamId}/spoke-plans', { headers, params: { path, header: key() },
    body: { action: 'remove', spokeId: plan.id, checkpointIds: [] } });
  assert.equal(removal.response.status, 201, JSON.stringify(removal.error));
  assert.deepEqual(removal.data?.expected, second.release.pin);
  assert.equal(removal.data?.evidence?.[0]?.reference, projectId);
  await apply(removal.data);
  await read(removal.data!.id, 'succeeded');
  assert.equal(removals, 1);
  const remaining = await rest.GET('/teams/{teamId}/spokes', { headers, params: { path } });
  assert.ok(remaining.data && !remaining.data.items.some(({ id }) => id === plan.id));
});
