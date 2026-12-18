import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv, installationAuthorizationCallback } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { createManagedUpdateBinding, hubUpdateKey } from '@platfolio/workspaces/managed-update-proof';
import { createWorkspaceReview } from '@platfolio/workspaces/plan-review';
import { customerInstallationNames, installationWorkerReadiness, spokeRegistryPort } from '../../../packages/contracts/src/customer-installation-services.ts';
import type { InstallationProvider } from '../../../packages/contracts/src/installation-provider.ts';
import { railwayTemplateDigest } from '../../../packages/contracts/src/railway-template.ts';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;
const hubIdentity = createIdentityFixture();
const localIdentity = { ...createIdentityFixture(), issuer: 'https://private-auth.fixture.test/realms/platfolio' };
const hub = 'https://hub-api.fixture.test';
const hubSite = 'https://hub-site.fixture.test';
const site = 'https://private-site.fixture.test';
const secret = 'k'.repeat(43);
const previousCommit = 'a'.repeat(40);
const nextCommit = 'b'.repeat(40);
const imageDigest = 'sha256:' + 'a'.repeat(64);
const workspaceId = 'original-workspace';
const projectId = randomUUID();
const binding = randomUUID();

test('signed spoke update keeps the exact approved target across reconnect, provider interruption and spoke restart', { skip: !database }, async (t) => {
  const hubSchema = 'managed_hub_' + binding.replaceAll('-', '');
  const spokeSchema = 'managed_spoke_' + binding.replaceAll('-', '');
  const localOwner = randomUUID();
  const hubOwner = 'verified-launch-owner';
  const previousPinDigest = 'c'.repeat(64);
  const previousId = `spoke-${previousCommit}-${previousPinDigest}`;
  const credentials = createManagedUpdateBinding(binding, hub, hubSite, hubUpdateKey(secret));
  const installer = { services: Object.fromEntries(Object.entries(customerInstallationNames('staging')).map(([role, name]) => [name, {
    name, source: { image: (role === 'registry' ? 'registry:3' : 'ghcr.io/platfolio-fixtures/' + role) + '@' + imageDigest },
    ...(['api', 'site', 'identity'].includes(role) ? { networking: { serviceDomains: {} } } : {}),
    ...(role === 'worker' ? { networking: { serviceDomains: { '<hasDomain>': { port: spokeRegistryPort } } },
      deploy: { healthcheckPath: installationWorkerReadiness } } : {}),
  }])) };
  let consentState = '';
  let expires = Date.now() + 60_000;
  let updates = 0;
  let failed = false;
  const provider: InstallationProvider = {
    id: 'railway', revision: nextCommit,
    authorize() { throw new Error('Workspace-wide consent is outside this update'); },
    authorizeProject(placement) {
      assert.equal(placement.id, binding);
      assert.equal(placement.projectId, projectId);
      consentState = randomUUID();
      return { state: consentState, url: 'https://railway.fixture.test/oauth', async complete() {
        return { expires, workspaces: [], project: { id: placement.projectId, workspaceId: placement.workspaceId,
          spokeId: placement.id, name: placement.name },
          async launch() { assert.fail('Update cannot launch a project'); },
          async maintain(target, action, observe, beforeWrite) {
            assert.equal(target.id, binding);
            assert.equal(target.projectId, projectId);
            assert.equal(target.workspaceId, workspaceId);
            assert.equal(target.managedUpdateCredential, undefined);
            assert.equal(action.action, 'update');
            if (action.action !== 'update') return;
            assert.equal(action.environment, 'production');
            await beforeWrite();
            updates++;
            await observe.step('Update private-api-production', 'WORKING');
            if (!failed) { failed = true; throw new Error('Fixture interrupted the deployment'); }
            await observe.environment('production', site);
            await observe.step('Update private-site-production', 'READY');
          } };
      } };
    },
  };
  const limits = { HOST: '127.0.0.1', PORT: '0' };
  function storage(schema: string) {
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
  }
  function issuerSettings(identity: typeof hubIdentity) {
    return { PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
      PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs' };
  }
  const hubEnv = { ...limits, ...issuerSettings(hubIdentity), PLATFOLIO_DEPLOY_PROFILE: 'hub',
    PLATFOLIO_RELEASE_TAG: '0.11.3', PLATFOLIO_COMMIT: nextCommit, PLATFOLIO_INSTALLATION_ID: 'fixture-hub',
    PLATFOLIO_HUB_BOOTSTRAP_KEY: secret, PLATFOLIO_API_ORIGIN: hub, PLATFOLIO_SITE_ORIGIN: hubSite };
  const hubRequest: typeof fetch = async () => Response.json({ keys: [hubIdentity.jwk] });
  async function startHub() {
    storage(hubSchema);
    const config = configFromEnv(hubEnv);
    config.installationProvider = { returnTo: hubSite, provider };
    config.installation = { returnTo: hubSite, configuration: {
      clientId: 'fixture', callback: hub + '/callback', templateCode: 'fixture', installer,
      revision: nextCommit, templateDigest: railwayTemplateDigest(installer),
    } };
    return boot(config, hubRequest, [productGateway(config, hubEnv, hubRequest)]);
  }
  let hubApp = await startHub();
  let spokeApp: Awaited<ReturnType<typeof boot>> | undefined;
  t.after(async () => {
    await spokeApp?.stop();
    await hubApp.stop();
    await dropSchema(database!, spokeSchema);
    await dropSchema(database!, hubSchema);
  });
  const loopback = (app: Awaited<ReturnType<typeof boot>>) => 'http://127.0.0.1:' + app.address.port;
  const token = (identity: typeof hubIdentity, subject: string, authTime?: number) => ({ Authorization: 'Bearer ' + signToken(identity,
    { subject, scope: 'platfolio.user', extra: { azp: 'platfolio-web', ...(authTime ? { auth_time: authTime } : {}) } }) });
  const hubOwnerToken = token(hubIdentity, hubOwner);
  const localOwnerToken = () => token(localIdentity, localOwner, Math.trunc(Date.now() / 1000));
  const team = await hubApp.ctx.store.resolvePerson({ issuer: hubIdentity.issuer, subject: hubOwner });
  assert.ok(team.ok);
  const actorId = team.value.person.id;
  const teamId = 'team-verified-launch';
  assert.ok((await hubApp.ctx.store.seedInstallationTeam({ id: teamId, personId: actorId, name: 'fixture-team' })).ok);
  const createdAt = new Date().toISOString();
  const review = createWorkspaceReview({ id: binding, teamId, actorId, installationId: 'fixture-hub',
    release: { id: previousId, version: '0.11.2', pin: { kind: 'release', releaseId: previousId, sourceCommit: previousCommit,
      digest: 'sha256:' + previousPinDigest, recipeDigest: 'sha256:' + previousPinDigest } },
    intent: { action: 'launch', name: 'fixture-spoke', packageReleaseId: previousId, providerWorkspace: workspaceId, hostingConnectionId: 'railway' },
    workspaceName: 'Original workspace', ownerAddressFingerprint: 'fixture', createdAt });
  assert.ok(await hubApp.ctx.store.reserveWorkspaceReview({ id: binding, teamId, actorId, requestKey: 'launch',
    intentDigest: review.digest, digest: review.digest, expiresAt: review.expiresAt, document: review }));
  assert.ok(await hubApp.ctx.store.approveWorkspaceReview(binding, actorId, review.digest, randomUUID(), createdAt));
  assert.ok(await hubApp.ctx.store.saveInstallationJournal({ id: binding, teamId, personId: actorId, name: 'fixture-spoke',
    workspaceId, projectId, provider: 'railway', revision: previousCommit, packageReleaseId: previousId, managedUpdateKey: credentials.publicKey,
    requested: ['production'], submitted: ['production'], environments: [{ name: 'production', origin: site, revision: previousCommit }],
    state: 'ready', events: [], version: 0, leaseUntil: review.expiresAt }));

  let ignoreHub = false;
  let tamper = false;
  let capturedRead: { path: string; headers: Headers } | undefined;
  let vault = 'ready';
  const spokeRequest: typeof fetch = async (resource, init) => {
    const url = new URL(String(resource));
    if (url.origin === hub) {
      if (ignoreHub) throw new Error('Fixture Hub unavailable');
      if (init?.method === 'GET') capturedRead = { path: url.pathname, headers: new Headers(init.headers) };
      const response = await fetch(loopback(hubApp) + url.pathname, init);
      if (tamper) return new Response('{}', { status: response.status, headers: response.headers });
      return response;
    }
    if (url.pathname.endsWith('/certs')) return Response.json({ keys: [localIdentity.jwk] });
    if (url.pathname.endsWith('/token')) return Response.json({ access_token: 'fixture-service-access' });
    if (url.pathname.endsWith('/users/' + localOwner)) return Response.json({ requiredActions: [], email: 'owner@example.test' });
    if (url.pathname === '/admin/realms/platfolio') return Response.json({
      resetPasswordAllowed: true, attributes: { 'platfolio.smtp-verified': 'true' },
    });
    if (url.pathname === '/launch' && JSON.parse(String(init?.body)).action === 'setup') return Response.json({ openBao: vault });
    return new Response(null, { status: 404 });
  };
  async function startSpoke(version: string, commit: string) {
    storage(spokeSchema);
    const env = { ...limits, ...issuerSettings(localIdentity), PLATFOLIO_DEPLOY_PROFILE: 'spoke',
      PLATFOLIO_INSTALLATION_ID: projectId, PLATFOLIO_API_ORIGIN: 'https://private-api.fixture.test',
      PLATFOLIO_SITE_ORIGIN: site, PLATFOLIO_ALLOWED_ORIGINS: site,
      PLATFOLIO_COMMIT: commit, PLATFOLIO_RELEASE_TAG: version, PLATFOLIO_DEPLOYMENT_CONTROL: 'hub_managed',
      PLATFOLIO_MANAGED_UPDATE_CREDENTIAL: credentials.material, PLATFOLIO_INSTALL_OWNER_SUBJECT: localOwner,
      PLATFOLIO_PRIVATE_SETUP_KEY: 'h'.repeat(43), PLATFOLIO_LAUNCH_TEAM: 'team-' + localOwner,
      PLATFOLIO_LAUNCH_WORKER_URL: 'http://127.0.0.1:39183', PLATFOLIO_LAUNCH_WORKER_KEY: 'w'.repeat(43) };
    const config = configFromEnv(env);
    return boot(config, spokeRequest, [productGateway(config, env, spokeRequest)]);
  }
  const api = () => createProductClient({ baseUrl: loopback(spokeApp!) + '/api/v2' });
  const hubApi = () => createProductClient({ baseUrl: loopback(hubApp) + '/api/v2' });
  const check = () => api().GET('/workspace-updates', { headers: localOwnerToken() });
  spokeApp = await startSpoke('0.11.2', previousCommit);
  assert.equal((await api().GET('/workspace-updates', { headers: token(localIdentity, 'other') })).response.status, 403);
  const available = await check();
  assert.equal(available.response.status, 200);
  assert.equal(available.data?.status, 'update_available');
  const release = available.data?.releases?.[0];
  assert.ok(release);
  assert.equal(release.version, '0.11.3');
  assert.equal(available.data?.installed?.releaseId, previousId);
  assert.ok(capturedRead);
  assert.equal((await fetch(loopback(hubApp) + capturedRead.path, { headers: capturedRead.headers })).status, 401);
  ignoreHub = true;
  const unavailable = await check();
  assert.equal(unavailable.data?.status, 'hub_unavailable');
  assert.equal(unavailable.data?.lastCheckedAt, available.data.lastCheckedAt);
  assert.equal(unavailable.data?.releases, undefined);
  ignoreHub = false;
  tamper = true;
  assert.equal((await check()).data?.status, 'hub_unavailable');
  tamper = false;

  const selection = { expectedReleaseId: previousId, expectedPackageDigest: 'sha256:' + previousPinDigest, releaseId: release.releaseId,
    packageDigest: release.packageDigest, recipeDigest: release.recipeDigest };
  const preview = (input = selection, key = 'fixture-review-exact-release') => api().POST('/workspace-updates/plans',
    { headers: localOwnerToken(), params: { header: { 'Idempotency-Key': key } }, body: input });
  assert.equal((await preview({ ...selection, packageDigest: 'sha256:' + 'f'.repeat(64) }, 'fixture-stale-update')).response.status, 409);
  const reviewed = await preview();
  assert.equal(reviewed.response.status, 201, JSON.stringify(reviewed.error));
  const plan = reviewed.data!;
  assert.equal(plan.workspaceUpdate?.target.projectId, projectId);
  assert.equal(plan.workspaceUpdate?.target.environment, 'production');
  assert.deepEqual(plan.proposed?.images?.map(({ digest }) => digest), Array(7).fill(imageDigest));
  assert.equal(plan.workspaceUpdate?.reconnectRailway?.href, hubSite + '/dashboard/changes/' + plan.id);
  assert.equal(updates, 0);
  const params = { path: { planId: plan.id }, header: { 'Idempotency-Key': 'fixture-local-approval' } };
  const approval = (headers = localOwnerToken()) => api().POST('/plans/{planId}/approvals', { headers, params, body: { digest: plan.digest } });
  assert.equal((await approval(token(localIdentity, localOwner))).error?.code, 'verification_required');
  assert.equal((await approval()).response.status, 422);

  async function renew(section: 'changes' | 'operations') {
    expires = Date.now() + 60_000;
    const consent = await hubApi().POST('/teams/{teamId}/connections', { headers: hubOwnerToken,
      params: { path: { teamId }, header: { 'Idempotency-Key': randomUUID() } },
      body: { integrationId: 'railway', label: 'Railway', continuation: `managed-update-${section}-${plan.id}` } });
    assert.equal(consent.response.status, 200, JSON.stringify(consent.error));
    const callback = await fetch(loopback(hubApp) + installationAuthorizationCallback +
      '?state=' + consentState + '&code=fixture&iss=https://railway.fixture.test', { redirect: 'manual' });
    assert.equal(callback.headers.get('location'), hubSite + '/dashboard/' + section + '/' + plan.id + '?resume=managed-update');
  }
  await renew('changes');
  const approved = await approval();
  assert.equal(approved.response.status, 200, JSON.stringify(approved.error));
  assert.ok(approved.data);
  await hubApp.stop();
  hubApp = await startHub();
  const apply = () => api().POST('/plans/{planId}/applications', { headers: localOwnerToken(), params,
    body: { digest: plan.digest, approvalId: approved.data!.id } });
  const blocked = await apply();
  assert.equal(blocked.response.status, 202, JSON.stringify(blocked.error));
  assert.equal(blocked.data?.workspaceUpdate?.phase, 'awaiting_railway');
  assert.equal((await apply()).data?.id, plan.id);
  assert.equal(updates, 0);
  await renew('operations');
  const operation = { path: { operationId: plan.id }, header: { 'Idempotency-Key': 'fixture-retry-update' } };
  const resume = (key = operation.header['Idempotency-Key']) => api().POST('/operations/{operationId}/retries', {
    headers: localOwnerToken(), params: { ...operation, header: { 'Idempotency-Key': key } },
  });
  const read = () => api().GET('/operations/{operationId}', { headers: localOwnerToken(), params: { path: operation.path } });
  const waitFor = async (phase: string) => {
    for (let i = 0; i < 30; i++) {
      const result = await read();
      if (result.data?.workspaceUpdate?.phase === phase) return result.data;
      await delay(30);
    }
    assert.fail('Operation did not reach ' + phase + ': ' + JSON.stringify((await read()).data));
  };
  assert.equal((await resume()).data?.id, plan.id);
  await waitFor('needs_attention');
  assert.equal((await resume()).data?.workspaceUpdate?.phase, 'needs_attention');
  assert.equal(updates, 1, 'replaying the retry key cannot submit another provider operation');
  await spokeApp.stop();
  spokeApp = await startSpoke('0.11.3', nextCommit);
  assert.equal((await read()).data?.id, plan.id);
  assert.equal((await resume('fixture-resume-after-restart')).data?.id, plan.id);
  await waitFor('awaiting_owner_check');
  assert.equal(updates, 2);

  const verify = () => api().POST('/workspace-updates/operations/{operationId}/verifications', { headers: localOwnerToken(), params: operation });
  vault = 'sealed';
  assert.equal((await verify()).response.status, 422);
  vault = 'ready';
  const verified = await verify();
  assert.equal(verified.response.status, 200, JSON.stringify(verified.error));
  assert.equal(verified.data?.workspaceUpdate?.phase, 'verified');
  assert.equal((await verify()).data?.id, plan.id);
  assert.equal((await check()).data?.status, 'up_to_date');
  assert.equal((await check()).data?.operation, undefined);
  const row = await hubApp.ctx.store.managedUpdateJournal(binding);
  assert.equal(row?.projectId, projectId);
  assert.equal(row?.environments[0]?.origin, site);
  assert.equal(row?.packageReleaseId, release.releaseId);
  assert.equal(row?.managedUpdateKey, credentials.publicKey);
  assert.ok(!JSON.stringify(row).includes(credentials.material));
});
