import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { components } from '@platfolio/api-contract/product-types';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv, installationAuthorizationCallback } from '@platfolio/control-plane';
import { managedSignInRegistration } from '../../control-plane/src/hub-sign-in-registration.ts';
import { createProductClient } from '@platfolio/ui/sdk';
import { readManagedUpdateCredential } from '@platfolio/workspaces/managed-update-proof';
import { createWorkspaceReview } from '@platfolio/workspaces/plan-review';
import { customerInstallationNames, installationWorkerReadiness, spokeRegistryPort } from '../../../packages/contracts/src/customer-installation-services.ts';
import { railwayTemplateDigest } from '../../../packages/contracts/src/railway-template.ts';
import { productGateway } from '../src/product.ts';
import { verifyWorkspaceRemoval } from './fixtures/workspace-removal-acceptance.ts';
import { verifyWorkspaceDomains, workspacePublicDomainFixture } from './fixtures/workspace-domains-acceptance.ts';

for (const scenario of ['verified', 'changed', 'mutable', 'private'] as const) {
  test(`live product installer catalog accepts only a verified hub package: ${scenario}`, async (t) => {
    const identity = createIdentityFixture();
    const subject = 'fixture-workspace-owner';
    const revision = 'a'.repeat(40);
    const digest = 'sha256:' + 'b'.repeat(64);
    const privateRole = scenario === 'private';
    const apiOrigin = 'https://api.fixture.example.test';
    const env = {
      PLATFOLIO_API_ORIGIN: apiOrigin,
      PLATFOLIO_SITE_ORIGIN: 'https://fixture.example.test',
      PLATFOLIO_INSTALLATION_ID: 'installation-fixture',
      PLATFOLIO_DEPLOY_PROFILE: privateRole ? 'spoke' : 'hub',
      PLATFOLIO_IDENTITY_ISSUER: identity.issuer,
      PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
      PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs',
      HOST: '127.0.0.1', PORT: '0',
    };
    const config = configFromEnv(env);
    const installer = { services: Object.fromEntries(Object.entries(customerInstallationNames('staging')).map(([role, name]) => [name, {
      name, source: { image: (role === 'registry' ? 'registry:3' : 'ghcr.io/platfolio-fixtures/' + role) + (scenario === 'mutable' ? ':latest' : '@' + digest) },
      variables: { SEALED: { defaultValue: 'private-fixture-value' } },
      ...(['api', 'site', 'identity'].includes(role) ? { networking: { serviceDomains: {} } } : {}),
      ...(role === 'worker' ? { networking: { serviceDomains: { '<hasDomain>': { port: spokeRegistryPort } } } } : {}),
      ...(role === 'worker' ? { deploy: { healthcheckPath: installationWorkerReadiness } } : {}),
    }])) };
    const digestHex = railwayTemplateDigest(installer);
    if (!privateRole) config.installation = { returnTo: env.PLATFOLIO_SITE_ORIGIN, configuration: {
      clientId: 'fixture-client', callback: apiOrigin + '/callback', templateCode: 'fixture-template', installer,
      revision, templateDigest: scenario === 'changed' ? '0'.repeat(64) : digestHex,
    } };
    let exchanges = 0;
    let deployments = 0;
    let updates = 0;
    let launchRegistration: string | undefined;
    let updateRegistration: string | undefined;
    let removalWrites = 0;
    let removalInventoryChanged = false;
    const publicDomains = workspacePublicDomainFixture();
    const domainFixture = { writes: 0, attached: false, dnsVerified: false, signInEnabled: false, signInObserved: false };
    let temporaryPasswordActive = true;
    let setupChecks = 0;
    let administratorActive = true;
    let administratorVerifier: string | undefined;
    const registrationKey = 'r'.repeat(43);
    if (scenario === 'verified') Object.assign(config, { hubBootstrapKey: 'h'.repeat(43), hubSignInKey: registrationKey });
    if (scenario === 'verified') config.installationProvider = { returnTo: env.PLATFOLIO_SITE_ORIGIN, provider: {
      id: 'railway', revision, authorize: () => ({ state: 'provider-fixture-state',
        url: 'https://railway.example.test/authorize?state=provider-fixture-state', async complete(input) {
          assert.equal(input.code, 'provider-fixture-code');
          assert.equal(input.issuer, 'https://railway.example.test');
          exchanges++;
          return { expires: Date.now() + 60_000, workspaces: [{ id: 'approved-workspace', name: 'Approved workspace' }],
            async launch() { assert.fail('launches must advance the durable journal'); },
            async recover(input, observer, recovery) {
              assert.equal(recovery.deploymentControl, 'hub_managed');
              assert.deepEqual(input.environments, ['production']);
              assert.equal(input.workspaceId, 'approved-workspace');
              assert.equal(input.ownerEmail, 'workspace-owner@example.test');
              assert.ok(recovery.firstSignIn);
              assert.equal(readManagedUpdateCredential(recovery.managedUpdateCredential)?.binding, recovery.id);
              const firstSignIn = await recovery.firstSignIn('production');
              administratorVerifier = (await recovery.identityAdministrator?.('production'))?.verifier;
              assert.ok(administratorVerifier && administratorVerifier !== firstSignIn.verifier);
              launchRegistration = recovery.hubSignInRegistration?.('production');
              await recovery.beforeWrite();
              deployments++;
              await observer.project('fixture-private-project');
              await recovery.beforeWrite('production');
              recovery.observeApiOrigin?.('production', 'https://private-api.up.railway.app');
              await observer.environment('production', 'https://private-site.up.railway.app');
              await observer.addresses?.('production', { site: 'https://private-site.up.railway.app', api: 'https://private-api.up.railway.app',
                identity: 'https://private-idp.up.railway.app', registry: 'https://private-oci.up.railway.app' });
              await observer.step('Verified production', 'READY');
            },
            async maintain(target, action, observer, beforeWrite) {
              const { hubSignInRegistration, identityAdministrator, deploymentControl, managedUpdateCredential, ...placement } = target;
              assert.equal(deploymentControl, action.action === 'update' ? 'hub_managed' : undefined);
              if (action.action === 'update') {
                assert.ok(identityAdministrator?.verifier && identityAdministrator.salt);
                assert.equal(readManagedUpdateCredential(managedUpdateCredential)?.binding, target.id);
              }
              assert.deepEqual(placement, { id: priorId, projectId: priorProject, workspaceId: 'approved-workspace',
                name: 'existing-spoke', requested: ['production'] });
              if (action.action === 'wipe') {
                assert.equal(action.inventoryDigest, 'sha256:' + 'f'.repeat(64));
                if (!removalWrites) {
                  await beforeWrite();
                  removalWrites++;
                  throw new Error('Fixture lost the response after deleting the project');
                }
                await observer.step('Verify the hosting project is gone', 'READY');
                return;
              }
              assert.equal(action.action, 'update');
              assert.equal(action.action === 'update' && action.environment, 'production');
              if (updates) assert.ok(hubSignInRegistration === updateRegistration, 'The update retry must preserve its registration grant');
              updateRegistration = hubSignInRegistration;
              await beforeWrite();
              updates++;
              if (updates === 1) throw new Error('Fixture interruption after provider accepted the update');
              await observer.environment('production', 'https://existing-private.up.railway.app');
              await observer.step('Verified production update', 'READY');
            },
            async inspectRemoval(target) {
              assert.equal(target.projectId, priorProject);
              assert.equal(target.id, priorId);
              return { digest: 'sha256:' + (removalInventoryChanged ? 'e' : 'f').repeat(64), services: ['private-site-production'],
                volumes: ['workspace-database'], domains: [] };
            },
            async domains(target, command, beforeWrite) {
              assert.deepEqual(target, { id: target.id, workspaceId: 'approved-workspace', projectId: 'fixture-private-project',
                name: 'fixture-spoke', requested: ['production'], siteOrigin: 'https://private-site.up.railway.app' });
              if (command.service && command.service !== 'site') return publicDomains.apply(command, beforeWrite);
              if (command.action !== 'list') {
                assert.equal(command.hostname, 'workspace.example.com');
                await beforeWrite();
                domainFixture.writes++;
                if (command.action === 'activate') {
                  assert.ok(domainFixture.attached && domainFixture.dnsVerified);
                  assert.equal(command.domainId, 'fixture-domain');
                  domainFixture.signInEnabled = true;
                } else {
                  if (command.action === 'detach' && domainFixture.signInEnabled) assert.equal(command.revokeIdentity, true);
                  domainFixture.attached = command.action === 'attach';
                  domainFixture.signInEnabled = false;
                }
              }
              return domainFixture.attached ? [{ id: 'fixture-domain', host: 'workspace.example.com',
                dnsStatus: domainFixture.dnsVerified ? 'verified' : 'pending', certificateStatus: domainFixture.dnsVerified ? 'issued' : 'pending',
                records: [{ host: 'workspace', fqdn: 'workspace.example.com', zone: 'example.com', type: 'CNAME',
                  value: 'gateway-fixture.up.railway.app', status: 'requires-update', purpose: 'traffic' }] }] : [];
            },
          };
        } }),
      authorizeProject(target) {
        const authorization = this.authorize();
        return { state: 'project-fixture-state', url: 'https://railway.example.test/authorize?state=project-fixture-state', async complete(input) {
          const grant = await authorization.complete(input);
          return { expires: grant.expires, workspaces: [], maintain: grant.maintain!,
            project: { id: target.projectId, workspaceId: target.workspaceId, name: target.name, spokeId: target.id },
            async launch() { assert.fail('Project consent cannot launch a spoke'); } };
        } };
      },
    } };
    const keys: typeof fetch = async (url, options) => {
      if (String(url) === 'https://private-idp.up.railway.app/realms/platfolio/platfolio-account-email/identity-administrator') {
        assert.ok(administratorVerifier);
        const proof = createHmac('sha256', Buffer.from(administratorVerifier, 'base64'))
          .update('platfolio-identity-admin-status-v1').digest('base64url');
        assert.equal(new Headers(options?.headers).get('authorization') === 'Bearer ' + proof, true);
        assert.equal(options?.redirect, 'error');
        return Response.json({ temporaryPasswordActive: administratorActive });
      }
      if (String(url) !== 'https://private-api.up.railway.app/api/v1/setup') return Response.json({ keys: [identity.jwk] });
      assert.equal(options?.redirect, 'error');
      assert.equal(options?.headers, undefined);
      setupChecks++;
      return Response.json({ smtpRequired: true, smtpConfigured: false, temporaryPasswordActive });
    };
    const database = process.env.PLATFOLIO_DB_URL;
    const schema = 'workspace_gateway_' + randomUUID().replaceAll('-', '');
    if (database) {
      process.env.PLATFOLIO_DB_SCHEMA = schema;
      process.env.PLATFOLIO_DB_MIGRATE = 'true';
    }
    const app = await boot(config, keys, [productGateway(config, env, keys, { endpoint: async (host, origin, expected, domain, service) => {
      if (service && service !== 'site') return publicDomains.probe(host, origin, domain, service);
      assert.deepEqual([host, origin, expected, domain], ['workspace.example.com', 'https://private-site.up.railway.app', revision, 'fixture-domain']);
      return { reachable: true, ...(domainFixture.signInEnabled ? { signIn: domainFixture.signInObserved ? 'verified' : 'pending' } : {}) };
    } })]);
    t.after(async () => {
      await app.stop();
      if (database) await dropSchema(database, schema);
    });
    const origin = `http://127.0.0.1:${String(app.address.port)}`;
    const rest = createProductClient({ baseUrl: origin + '/api/v2' });
    const headers = { Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user' }) };
    const list = () => rest.GET('/spoke-packages', { headers });
    if (scenario !== 'verified') {
      assert.equal((await list()).response.status, privateRole ? 404 : 503);
      return;
    }

    assert.equal((await rest.GET('/spoke-packages')).response.status, 401);
    const page = await list();
    assert.equal(page.response.status, 200);
    const release = page.data?.items[0];
    assert.ok(release);
    assert.equal(release.pin.kind, 'release');
    assert.equal(release.pin.releaseId, release.id);
    assert.equal(release.pin.recipeDigest, 'sha256:' + digestHex);
    assert.equal(release.pin.sourceCommit, revision);
    assert.equal(release.pin.images?.length, 7);
    assert.ok(release.pin.images.every((image) => image.digest === digest));
    assert.doesNotMatch(JSON.stringify(page.data), /private-fixture-value|fixture-client|fixture-template/);
    const get = (releaseId: string) => rest.GET('/spoke-packages/{releaseId}', { headers, params: { path: { releaseId } } });
    assert.deepEqual((await get(release.id)).data, release);
    assert.equal((await get('another-release')).response.status, 404);

    const team = await rest.POST('/teams', { headers, body: { slug: 'fixture-team', displayName: 'Fixture team' },
      params: { header: { 'Idempotency-Key': 'fixture-spoke-team' } } });
    assert.ok(team.data?.id);
    const path = { teamId: team.data.id };
    const priorId = randomUUID();
    const priorProject = randomUUID();
    const empty = await rest.GET('/teams/{teamId}/spokes', { params: { path }, headers });
    assert.equal(empty.response.status, 200, JSON.stringify(empty.error));
    assert.deepEqual(empty.data, { items: [] });
    const outsiderHeaders = { Authorization: 'Bearer ' + signToken(identity, { subject: 'outsider', scope: 'platfolio.user' }) };
    assert.equal((await rest.GET('/teams/{teamId}/spokes', { params: { path }, headers: outsiderHeaders })).response.status, 404);
    assert.equal((await rest.GET('/teams/{teamId}/spokes/{spokeId}', {
      params: { path: { ...path, spokeId: randomUUID() } }, headers,
    })).response.status, 404);

    const interactive = { Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', email: 'workspace-owner@example.test',
      emailVerified: true, extra: { azp: 'platfolio-web' } }) };
    const begin = (authorization: typeof headers) => rest.POST('/teams/{teamId}/connections', { headers: authorization,
      params: { path, header: { 'Idempotency-Key': 'fixture-workspace-connection' } },
      body: { integrationId: 'railway', continuation: 'new-spoke', label: 'Railway' },
    });
    assert.equal((await begin(headers)).response.status, 403);
    assert.equal((await begin(interactive)).response.status, 200);
    const query = '?state=provider-fixture-state&code=provider-fixture-code&iss=https://railway.example.test';
    const callback = await fetch(origin + installationAuthorizationCallback + query, { redirect: 'manual' });
    assert.equal(callback.status, 303);
    assert.equal(callback.headers.get('location'), env.PLATFOLIO_SITE_ORIGIN + '/dashboard/teams/fixture-team/spokes/new');
    assert.equal(callback.headers.get('referrer-policy'), 'no-referrer');
    assert.equal((await fetch(origin + '/api/v2/callbacks/integrations/railway' + query)).status, 404);
    assert.equal(exchanges, 1);
    const connections = await rest.GET('/teams/{teamId}/connections', { params: { path, query: { integrationId: 'railway' } }, headers });
    assert.deepEqual(connections.data?.items.map(({ label, status }) => [label, status]), [['Approved workspace', 'verified']]);
    assert.equal((await rest.GET('/teams/{teamId}/connections', { headers: outsiderHeaders, params: { path } })).response.status, 404);

    const connection = connections.data!.items[0]!;
    const connectionPath = { ...path, connectionId: connection.id };
    const detail = (credentials: typeof headers) => rest.GET('/teams/{teamId}/connections/{connectionId}', {
      headers: credentials, params: { path: connectionPath },
    });
    assert.deepEqual((await detail(headers)).data, connection);
    assert.equal((await detail(outsiderHeaders)).response.status, 404);
    const reconnect = (credentials: typeof headers, continuation = 'connection-detail', key = 'fixture-scope-preserving-reconnect') =>
      rest.POST('/teams/{teamId}/connections/{connectionId}/reauthorization', {
        headers: credentials, params: { path: connectionPath, header: { 'Idempotency-Key': key } },
        body: { continuation },
      });
    const interactiveOutsider = { Authorization: 'Bearer ' + signToken(identity, {
      subject: 'outsider', scope: 'platfolio.user', extra: { azp: 'platfolio-web' },
    }) };
    assert.equal((await reconnect(outsiderHeaders)).response.status, 403);
    assert.equal((await reconnect(interactiveOutsider)).response.status, 404);
    assert.equal((await reconnect(interactive, 'new-spoke')).response.status, 422);
    assert.equal((await reconnect(interactive)).response.status, 200);
    const reauthorized = await fetch(origin + installationAuthorizationCallback + query, { redirect: 'manual' });
    assert.equal(reauthorized.status, 303);
    assert.equal(reauthorized.headers.get('location'), env.PLATFOLIO_SITE_ORIGIN + '/dashboard/teams/fixture-team/connections/' + connection.id);
    assert.equal((await detail(headers)).data?.allowedResources?.[0], 'approved-workspace');
    const review = (name: string, actor = interactive, providerWorkspace = 'approved-workspace') => rest.POST('/teams/{teamId}/spoke-plans', {
      headers: actor, params: { path, header: { 'Idempotency-Key': 'fixture-launch-review' } },
      body: { action: 'launch', name, packageReleaseId: release.id, hostingConnectionId: connection.id, providerWorkspace },
    });
    assert.equal((await review('fixture-spoke', outsiderHeaders)).response.status, 404);
    assert.equal((await review('fixture-spoke', interactive, 'other-workspace')).response.status, 422);
    const plan = await review('fixture-spoke');
    assert.equal(plan.response.status, 201, JSON.stringify(plan.error));
    assert.ok(plan.data);
    assert.deepEqual(plan.data.proposed, release.pin);
    assert.equal(plan.data.scope.environment, 'production');
    assert.deepEqual((await review('fixture-spoke')).data, plan.data);
    assert.equal((await review('another-spoke')).response.status, 409);
    const reviewPath = { planId: plan.data.id };
    assert.equal((await rest.GET('/plans/{planId}', { headers: outsiderHeaders, params: { path: reviewPath } })).response.status, 404);
    const approve = (digest: string, actor = interactive) => rest.POST('/plans/{planId}/approvals', { headers: actor,
      params: { path: reviewPath, header: { 'Idempotency-Key': 'fixture-launch-approval' } }, body: { digest } });
    assert.equal((await approve(plan.data.digest, headers)).response.status, 403);
    assert.equal((await approve('sha256:' + 'd'.repeat(64))).response.status, 409);
    const approval = await approve(plan.data.digest);
    assert.ok(approval.data?.id);
    assert.deepEqual((await approve(plan.data.digest)).data, approval.data);
    const activity = await rest.GET('/teams/{teamId}/activity', { headers: interactive, params: { path, query: { type: 'approval' } } });
    assert.equal(activity.response.status, 200, JSON.stringify(activity.error));
    const launchApprovals = activity.data?.items.filter(({ link }) => link?.href.endsWith('/dashboard/changes/' + plan.data!.id));
    assert.equal(launchApprovals?.length, 1);
    assert.equal(launchApprovals[0]?.type, 'plan_approved');
    assert.equal(deployments, 0, 'checking and approving a plan does not deploy');
    const apply = (approvalId: string) => rest.POST('/plans/{planId}/applications', { headers: interactive,
      params: { path: reviewPath, header: { 'Idempotency-Key': 'fixture-launch-application' } }, body: { digest: plan.data!.digest, approvalId } });
    assert.equal((await apply(randomUUID())).response.status, 412);
    const applied = await Promise.all([apply(approval.data.id), apply(approval.data.id)]);
    assert.deepEqual(applied.map(({ response }) => response.status), [202, 202]);
    const operationId = applied[0].data?.id;
    assert.ok(operationId);
    assert.equal(applied[1].data?.id, operationId);
    const getOperation = (id: string) => rest.GET('/operations/{operationId}', { headers, params: { path: { operationId: id } } });
    const waitFor = async (id: string, state: 'failed' | 'succeeded' | 'uncertain') => {
      const until = Date.now() + 10_000;
      let latest: components['schemas']['Operation'] | undefined;
      do {
        const response = await getOperation(id);
        assert.equal(response.response.status, 202, JSON.stringify(response.error));
        latest = response.data;
        if (latest?.state === state) return latest;
        if (latest?.state === 'failed' || latest?.state === 'cancelled') break;
        await delay(50);
      } while (Date.now() < until);
      assert.fail(`Expected ${state}, last operation result: ${JSON.stringify(latest)}`);
    };
    const final = await waitFor(operationId, 'succeeded');
    assert.equal(deployments, 1);
    const installed = await rest.GET('/teams/{teamId}/spokes', { params: { path }, headers });
    assert.equal(installed.data?.items[0]?.packageReleaseId, release.id);
    assert.equal(installed.data?.items[0]?.site, 'https://private-site.up.railway.app');

    const now = Math.floor(Date.now() / 1000);
    const webIdentity = (authTime: number, actor = subject, email = 'workspace-owner@example.test') => ({
      Authorization: 'Bearer ' + signToken(identity, { subject: actor, scope: 'platfolio.user', email,
        emailVerified: true, extra: { azp: 'platfolio-web', auth_time: authTime } }),
    });
    const reveal = (authorization = webIdentity(now), key = 'fixture-first-sign-in') => rest.POST('/teams/{teamId}/spokes/{spokeId}/first-sign-in', {
      headers: authorization, params: { path: { ...path, spokeId: operationId }, header: { 'Idempotency-Key': key } },
    });
    assert.equal((await reveal(webIdentity(now, 'outsider'))).response.status, 404);
    assert.equal((await reveal(webIdentity(now, subject, 'other@example.test'))).response.status, 403);
    assert.equal(setupChecks, 0);
    const [disclosure, repeatedDisclosure] = await Promise.all([reveal(webIdentity(now - 3600)), reveal(webIdentity(now - 3600))]);
    assert.ok(disclosure.data, JSON.stringify(disclosure.error));
    assert.equal(disclosure.response.headers.get('cache-control'), 'no-store');
    assert.equal(disclosure.data.username, 'workspace-owner@example.test');
    assert.ok(disclosure.data.temporaryPassword.length > 30);
    assert.ok(Date.parse(disclosure.data.expiresAt) > Date.now());
    assert.equal(repeatedDisclosure.data?.temporaryPassword === disclosure.data.temporaryPassword, true);
    assert.equal((await reveal(webIdentity(now), 'another-browser-session')).response.status, 409);
    const revealAdmin = (authorization = webIdentity(now), key = 'fixture-identity-admin') =>
      rest.POST('/teams/{teamId}/spokes/{spokeId}/identity-admin/first-sign-in', {
        headers: authorization, params: { path: { ...path, spokeId: operationId }, header: { 'Idempotency-Key': key } },
      });
    assert.equal((await revealAdmin(headers)).response.status, 403);
    assert.equal((await revealAdmin(webIdentity(now, 'outsider'))).response.status, 404);
    const admin = await revealAdmin(webIdentity(now - 3600));
    assert.ok(admin.data, JSON.stringify(admin.error));
    assert.equal(admin.response.headers.get('cache-control'), 'no-store');
    assert.equal(admin.data.username, 'admin');
    assert.equal(admin.data.consoleUrl, 'https://private-idp.up.railway.app/admin/master/console/');
    assert.equal(admin.data.temporaryPassword !== disclosure.data.temporaryPassword, true);
    assert.equal((await revealAdmin(webIdentity(now), 'another-browser-session')).response.status, 409);
    administratorActive = false;
    const adminRetired = await revealAdmin();
    assert.equal(adminRetired.response.status, 409);
    assert.equal(adminRetired.data, undefined);
    const actor = await app.ctx.store.getPersonByIdentity(identity.issuer, subject);
    assert.ok(actor.ok);
    const registrar = managedSignInRegistration(registrationKey, identity.issuer, apiOrigin, keys);
    const verifyRegistration = (serialized: string | undefined, id: string, operation: components['schemas']['Operation']) => {
      assert.ok(serialized, 'The product gateway must deliver a registration grant to the workspace provider');
      const { hub, issuer, grant } = JSON.parse(serialized) as { hub: string; issuer: string; grant: string };
      assert.deepEqual([hub, issuer], [apiOrigin, identity.issuer]);
      assert.deepEqual(registrar.verify(grant), { id, teamId: path.teamId, personId: actor.value.id, environment: 'production' });
      assert.ok(!JSON.stringify(operation).includes(grant), 'Product operation evidence must omit the grant');
    };
    verifyRegistration(launchRegistration, operationId, final);
    const claimedLaunch = await app.ctx.store.getInstallationJournal(path.teamId, actor.value.id, operationId);
    assert.ok(claimedLaunch?.bootstrapDisclosure);
    assert.ok(await app.ctx.store.saveInstallationJournal({ ...claimedLaunch, version: claimedLaunch.version + 1,
      bootstrapDisclosure: { ...claimedLaunch.bootstrapDisclosure, expiresAt: new Date(Date.now() - 1000).toISOString() } }));
    assert.equal((await reveal(webIdentity(now), 'another-browser-session')).response.status, 409);
    assert.equal((await reveal()).data?.temporaryPassword === disclosure.data.temporaryPassword, true);
    temporaryPasswordActive = false;
    const retired = await reveal(webIdentity(now), 'another-browser-session');
    assert.equal(retired.response.status, 409);
    assert.match(retired.error?.title ?? '', /password has been retired/);
    assert.equal(retired.data, undefined);
    const saveLogo = (logo: string | null, revision = '0', authorization = interactive, spokeId = operationId) =>
      rest.PUT('/teams/{teamId}/spokes/{spokeId}/logo', {
        headers: authorization, params: { path: { ...path, spokeId }, header: {
          'Idempotency-Key': 'fixture-logo-update-' + revision, 'If-Match': '"' + revision + '"',
        } }, body: { logo },
      });
    const directoryLogo = async () => (await rest.GET('/teams/{teamId}/spokes', {params:{path},headers})).data?.items[0];
    const image = 'https://images.example.test/workspace.png';
    assert.equal((await saveLogo(image,'0',headers)).response.status,403);
    assert.equal((await saveLogo(image,'0',webIdentity(now,'outsider'))).response.status,404);
    assert.equal((await saveLogo(image,'0',interactive,randomUUID())).response.status,404);
    assert.equal((await saveLogo('http://example.test/logo')).response.status,422);
    assert.equal((await saveLogo('data:image/png;base64,AAAA')).response.status,422);
    assert.equal((await saveLogo(image)).response.status,204);
    assert.equal((await saveLogo(image)).response.status,204);
    const linked = await directoryLogo();
    assert.equal(linked?.logo,image);
    assert.ok(linked?.logoRevision);
    assert.equal((await saveLogo(null)).response.status,412);
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    assert.equal((await saveLogo(png,linked.logoRevision)).response.status,204);
    const uploaded = await rest.GET('/teams/{teamId}/spokes/{spokeId}', {params:{path:{...path,spokeId:operationId}},headers});
    assert.match(uploaded.data?.logo ?? '',/^data:image\/webp;base64,/);
    assert.ok(uploaded.data?.logoRevision);
    assert.equal((await saveLogo(null,uploaded.data.logoRevision)).response.status,204);
    assert.equal((await directoryLogo())?.logo,undefined);
    const ready = await rest.GET('/teams/{teamId}/spokes/{spokeId}', {
      headers: webIdentity(now), params: { path: { ...path, spokeId: operationId } },
    });
    assert.ok(ready.data?.evidence?.some(({ reference, result }) => reference === 'first-sign-in-password-retired' && result === 'verified'));

    const mcp = new Client({ name: 'installer-acceptance', version: '0.1.0' }, {
      versionNegotiation: { mode: { pin: '2026-07-28' } },
    });
    t.after(() => mcp.close());
    const token = signToken(identity, { subject, audience: apiOrigin + '/mcp', scope: 'platfolio.user spokes:read spokes:plan plan:read connect:plan' });
    await mcp.connect(new StreamableHTTPClientTransport(new URL('/mcp', origin), {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    }));
    assert.deepEqual((await mcp.listTools()).tools.map(({ name }) => name).sort(),
      ['platfolio_get_operation', 'platfolio_get_plan', 'platfolio_get_spoke', 'platfolio_get_spoke_package',
        'platfolio_list_spoke_domains', 'platfolio_list_spoke_packages', 'platfolio_list_spokes',
        'platfolio_plan_connection_change', 'platfolio_plan_spoke_change', 'platfolio_plan_spoke_domain']);
    const toolResult = await mcp.callTool({ name: 'platfolio_get_spoke_package', arguments: { releaseId: release.id } });
    assert.deepEqual(toolResult.structuredContent, { ok: true, result: release });
    const spokes = await mcp.callTool({ name: 'platfolio_list_spokes', arguments: path });
    const resetRevision = ready.data?.logoRevision;
    assert.ok(resetRevision && resetRevision !== uploaded.data.logoRevision);
    const afterReset = { ...installed.data, items: installed.data.items.map(row =>
      row.id === operationId ? {...row, logoRevision: resetRevision} : row) };
    assert.deepEqual((await rest.GET('/teams/{teamId}/spokes', { params:{path}, headers })).data, afterReset);
    assert.deepEqual(spokes.structuredContent, { ok: true, result: afterReset });
    const observed = await mcp.callTool({ name: 'platfolio_get_operation', arguments: { operationId } });
    assert.deepEqual(observed.structuredContent, { ok: true, result: final });

    // Start with a durable, verified launch of an older package in the same Railway workspace.
    const priorCommit = 'c'.repeat(40);
    const priorPin = 'd'.repeat(64);
    const priorReleaseId = `spoke-${priorCommit}-${priorPin}`;
    const priorCreatedAt = new Date().toISOString();
    const priorRelease = { id: priorReleaseId, version: 'Earlier fixture', pin: { kind: 'release' as const, digest: 'sha256:' + priorPin,
      recipeDigest: 'sha256:' + priorPin, sourceCommit: priorCommit, releaseId: priorReleaseId } };
    const earlier = createWorkspaceReview({ id: priorId, installationId: env.PLATFOLIO_INSTALLATION_ID, teamId: path.teamId, actorId: actor.value.id,
      intent: { action: 'launch', name: 'existing-spoke', packageReleaseId: priorReleaseId, providerWorkspace: 'approved-workspace',
        hostingConnectionId: connection.id }, workspaceName: 'Approved workspace', release: priorRelease,
      ownerAddressFingerprint: 'sha256:' + 'e'.repeat(64), createdAt: priorCreatedAt });
    assert.ok(await app.ctx.store.reserveWorkspaceReview({ id: priorId, teamId: path.teamId, actorId: actor.value.id,
      requestKey: 'prior-launch', intentDigest: earlier.digest, digest: earlier.digest, expiresAt: earlier.expiresAt, document: earlier }));
    assert.ok(await app.ctx.store.approveWorkspaceReview(priorId, actor.value.id, earlier.digest, randomUUID(), priorCreatedAt));
    assert.ok(await app.ctx.store.saveInstallationJournal({ id: priorId, teamId: path.teamId, personId: actor.value.id,
      provider: 'railway', workspaceId: 'approved-workspace', projectId: priorProject, name: 'existing-spoke', version: 0,
      state: 'ready', revision: priorCommit, packageReleaseId: priorReleaseId, requested: ['production'], submitted: ['production'],
      leaseUntil: earlier.expiresAt, environments: [{ name: 'production', origin: 'https://existing-private.up.railway.app', revision: priorCommit }],
      events: [{ at: priorCreatedAt, step: 'Verified original production launch', state: 'READY' }] }));
    const reviewUpdate = (key: string, expectedReleaseId = priorReleaseId) => rest.POST('/teams/{teamId}/spoke-plans', {
      headers: interactive, params: { path, header: { 'Idempotency-Key': key } },
      body: { action: 'update', spokeId: priorId, expectedReleaseId, packageReleaseId: release.id },
    });
    assert.equal((await reviewUpdate('fixture-stale-update', release.id)).response.status, 409);
    const earlierExchanges = exchanges;
    const mcpUpdate = await mcp.callTool({ name: 'platfolio_plan_spoke_change',
      arguments: { ...path, requestKey: randomUUID(),
        input: { action: 'update', spokeId: priorId, expectedReleaseId: priorReleaseId, packageReleaseId: release.id } } });
    assert.notEqual(mcpUpdate.isError, true);
    const update = await reviewUpdate('fixture-update-review');
    assert.ok(update.data, JSON.stringify(update.error));
    assert.deepEqual(update.data.expected, priorRelease.pin);
    assert.deepEqual(update.data.proposed, release.pin);
    assert.equal(update.data.scope.spokeId, priorId);
    assert.equal(exchanges, earlierExchanges, 'preview uses the existing workspace authorization');
    const updatePath = { planId: update.data.id };
    const accepted = await rest.POST('/plans/{planId}/approvals', { headers: interactive,
      params: { path: updatePath, header: { 'Idempotency-Key': 'fixture-update-approval' } }, body: { digest: update.data.digest } });
    assert.ok(accepted.data?.id);
    const applyUpdate = () => rest.POST('/plans/{planId}/applications', { headers: interactive,
      params: { path: updatePath, header: { 'Idempotency-Key': 'fixture-update-application' } },
      body: { digest: update.data!.digest, approvalId: accepted.data!.id } });
    assert.deepEqual((await Promise.all([applyUpdate(), applyUpdate()])).map(({ data }) => data?.id), [update.data.id, update.data.id]);
    await verifyWorkspaceDomains({ rest, mcp, teamId: path.teamId, spokeId: operationId, releaseId: release.id,
      headers, interactive, outsiderHeaders, fixture: domainFixture, waitFor });
    await waitFor(update.data.id, 'failed');
    const notices = (actor = headers, view: 'all' | 'critical' = 'critical') => rest.GET('/account/notifications', { headers: actor, params: { query: { view } } });
    const alert = (await notices()).data?.items[0];
    assert.ok(alert);
    assert.equal(alert.event.link?.rel, 'workspace-recovery');
    assert.ok(alert.event.link?.href.endsWith('/spokes/' + priorId));
    assert.equal(alert.alertState, 'open');
    assert.deepEqual((await notices(outsiderHeaders)).data, { items: [], totalUnread: 0 });
    const mark = await rest.PUT('/account/notifications/{notificationId}', { headers,
      params: { path: { notificationId: alert.id }, header: { 'Idempotency-Key': 'fixture-read-workspace-recovery' } }, body: { read: true } });
    assert.equal(mark.data?.read, true);
    assert.equal((await notices()).data?.items[0]?.id, alert.id);
    const activeSpoke = () => rest.GET('/teams/{teamId}/spokes/{spokeId}', { headers, params: { path: { ...path, spokeId: priorId } } });
    assert.equal((await activeSpoke()).data?.packageReleaseId, priorReleaseId);
    const retried = await rest.POST('/operations/{operationId}/retries', { headers: interactive, params: { path: { operationId: update.data.id },
      header: { 'Idempotency-Key': 'fixture-continue-update' } } });
    assert.equal(retried.data?.id, update.data.id);
    const completedUpdate = await waitFor(update.data.id, 'succeeded');
    verifyRegistration(updateRegistration, priorId, completedUpdate);
    assert.deepEqual((await notices()).data, { items: [], totalUnread: 0 });
    assert.equal((await notices(headers, 'all')).data?.items.find(({ id }) => id === alert.id)?.alertState, 'resolved');
    assert.deepEqual(completedUpdate.observed, release.pin);
    assert.equal(updates, 2);
    assert.equal((await activeSpoke()).data?.packageReleaseId, release.id);
    assert.equal((await getOperation(priorId)).data?.observed?.releaseId, priorReleaseId);
    assert.equal((await reviewUpdate('stale-after-update')).response.status, 409);
    assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation', arguments: { operationId: update.data.id } })).structuredContent,
      { ok: true, result: completedUpdate });

    const interrupted = { ...claimedLaunch, id: randomUUID(), name: 'fixture-expired-launch', version: 0,
      state: 'running' as const, leaseUntil: new Date(Date.now() - 1000).toISOString() };
    assert.ok(await app.ctx.store.saveInstallationJournal(interrupted));
    const expired = (await notices()).data?.items.find(({ event }) => event.target.spokeId === interrupted.id);
    assert.equal(expired?.alertState, 'open');
    assert.equal(expired?.event.recordedAt, interrupted.leaseUntil);
    assert.ok(await app.ctx.store.saveInstallationJournal({ ...interrupted, version: 1, state: 'ready', removedAt: new Date().toISOString() }));
    assert.deepEqual((await notices()).data, { items: [], totalUnread: 0 });

    const disconnectInput = { action: 'disconnect' as const, connectionId: connection.id };
    const previewDisconnect = (key: string, credentials = headers) => rest.POST('/teams/{teamId}/connection-plans', {
      headers: credentials, params: { path, header: { 'Idempotency-Key': key } }, body: disconnectInput,
    });
    const confirmDisconnect = async (plan: NonNullable<Awaited<ReturnType<typeof previewDisconnect>>['data']>) => {
      const params = { path: { planId: plan.id }, header: { 'Idempotency-Key': randomUUID() } };
      const approval = await rest.POST('/plans/{planId}/approvals', { params, headers: interactive, body: { digest: plan.digest } });
      assert.ok(approval.data, JSON.stringify(approval.error));
      return (credentials = interactive) => rest.POST('/plans/{planId}/applications', {
        params, headers: credentials, body: { digest: plan.digest, approvalId: approval.data!.id },
      });
    };
    const refreshGrant = async () => {
      assert.equal((await reconnect(interactive, 'connection-detail', randomUUID())).response.status, 200);
      assert.equal((await fetch(origin + installationAuthorizationCallback + query, { redirect: 'manual' })).status, 303);
    };
    assert.equal((await previewDisconnect(randomUUID(), outsiderHeaders)).response.status, 404);
    const old = (await previewDisconnect(randomUUID())).data;
    assert.ok(old);
    const applyOld = await confirmDisconnect(old);
    await refreshGrant();
    assert.equal((await applyOld()).response.status, 412, 'an approval cannot revoke a later grant');
    const requestKey = randomUUID();
    const disconnect = await previewDisconnect(requestKey);
    assert.ok(disconnect.data, JSON.stringify(disconnect.error));
    assert.ok(disconnect.data.changes.includes('Private workspace: existing-spoke'));
    assert.deepEqual((await mcp.callTool({ name: 'platfolio_plan_connection_change',
      arguments: { ...path, input: disconnectInput, requestKey } })).structuredContent, { ok: true, result: disconnect.data });
    assert.equal((await detail(headers)).data?.status, 'verified');
    const applyDisconnect = await confirmDisconnect(disconnect.data);
    assert.equal((await applyDisconnect(headers)).response.status, 403, 'MCP and non-interactive callers only preview');
    const [first, repeated] = await Promise.all([applyDisconnect(), applyDisconnect()]);
    assert.equal(first.response.status, 202, JSON.stringify(first.error));
    assert.deepEqual(repeated.data, first.data);
    assert.equal(first.data?.state, 'succeeded');
    assert.equal((await detail(headers)).data?.status, 'revoked');
    assert.equal((await review('fixture-after-disconnect')).response.status, 422);
    assert.equal((await activeSpoke()).data?.packageReleaseId, release.id);
    assert.deepEqual((await getOperation(disconnect.data.id)).data, first.data);
    assert.deepEqual((await mcp.callTool({ name: 'platfolio_get_operation',
      arguments: { operationId: disconnect.data.id } })).structuredContent, { ok: true, result: first.data });
    await refreshGrant();
    assert.deepEqual((await applyDisconnect()).data, first.data);
    assert.equal((await detail(headers)).data?.status, 'verified', 'retry returns the previous receipt without changing renewed access');
    assert.equal(deployments, 1);
    assert.ok(await app.ctx.store.connectMarketplaceInstallation(path.teamId, priorProject));
    await verifyWorkspaceRemoval({ rest, mcp, teamId: path.teamId, spokeId: priorId, projectId: priorProject, unrelatedSpokeId: operationId,
      owner: interactive, automation: headers, outside: outsiderHeaders, installedRelease: release.id, waitFor,
      simulateInventoryChange(value) { removalInventoryChanged = value; }, writes: () => removalWrites });
    assert.equal(await app.ctx.store.marketplaceInstallationConnected(path.teamId, priorProject), false);
    assert.equal(await app.ctx.store.issueMarketplaceEnrollment(path.teamId, priorProject, 'f'.repeat(64), new Date(Date.now() + 60_000).toISOString()), false);
    assert.equal((await getOperation(priorId)).data?.observed?.releaseId, priorReleaseId);
    await mcp.close();
  });
}
