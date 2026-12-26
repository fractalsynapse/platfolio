import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCiInstallationSnapshot, runCiSpokeOperation, type CiInstallationSnapshot } from '../src/ci-spoke-operation.ts';
import { githubInstallationJournal, readCiSpokeInputs } from '../src/github-installation-journal.ts';
import type { InstallationAuthorization, InstallationEnvironment } from '../../contracts/src/installation-provider.ts';

const workspaceId = '11c11111-1111-4111-8111-111111111111';
const projectId = '22c22222-2222-4222-8222-222222222222';
const commit = '1'.repeat(40);
const review = { environment: 'production' as InstallationEnvironment, workspaceId, name: 'platfolio-spoke', team: 'team', tag: '1.2.3', workflowRevision: '6'.repeat(40),
  githubEnvironment: 'platfolio-spoke', recipeDigest: '2'.repeat(64), templateId: 'installer', images: [], mounts: [] };
const inventoryDigest = 'sha256:' + '3'.repeat(64);
const placementDigest = 'sha256:' + '4'.repeat(64);
const providerOrigin = (service: string) => 'https://' + service + '.up.railway.app';
const origins = { api: providerOrigin('api'), site: providerOrigin('site'),
  identity: providerOrigin('auth'), registry: providerOrigin('registry') };
const verifier = { verifier: 'fixture', salt: 'fixture' };

function fixture() {
  const snapshots: Record<InstallationEnvironment, CiInstallationSnapshot[]> = { production: [], staging: [] };
  const placed = new Set<InstallationEnvironment>();
  const f = {
    projectCreates: 0, placements: 0, upgrades: 0,
    interrupt: 'none' as 'none' | 'create' | 'place', inventoryDigest, placementDigest,
    async dispatch(command: 'plan' | 'apply' | 'resume', expectedReview?: string,
      change: Partial<typeof review> = {}, source = commit) {
      const selected = change.environment ?? review.environment;
      const sibling = snapshots[selected === 'staging' ? 'production' : 'staging'].at(-1);
      return runCiSpokeOperation({ command, ...(expectedReview ? { expectedReview } : {}), commit: source,
        review: { ...review, ...change }, authorization, ...(sibling ? { sibling } : {}),
        journal: {
          async latest() {
            const payload = snapshots[selected].at(-1);
            return payload && { sha: commit, payload };
          },
          async save(row) {
            readCiInstallationSnapshot(row);
            snapshots[selected].push(structuredClone(row));
            return snapshots[selected].length;
          },
        },
        async launchCredentials() { return { ...verifier, ownerEmail: 'example@example.test', identityAdministrator: verifier }; },
        async step() {},
        async verifyProjectAbsent() { assert.equal(f.projectCreates, 0); },
      });
    },
  };
  const authorization: InstallationAuthorization = {
    expires: Infinity, workspaces: [{ id: workspaceId, name: 'Workspace' }],
    async launch() { assert.fail('CI must always reconcile the journaled launch'); },
    async recover(input, observer, prior) {
      assert.equal(prior.deploymentControl, 'repository_ci');
      const environment = input.environments.find((target) => !prior.verified.includes(target))!;
      assert.ok(environment);
      assert.deepEqual(prior.verified, input.environments.filter((target) => target !== environment));
      if (!prior.projectCreateSubmitted) {
        assert.equal(f.projectCreates, 0);
        await prior.beforeProjectCreate?.();
        f.projectCreates++;
        if (f.interrupt === 'create') throw new Error('lost create response');
      }
      assert.equal(f.projectCreates, 1);
      await observer.project(projectId);
      if (!prior.submitted.length) {
        assert.ok(!placed.has(environment));
        await prior.beforeWrite(environment);
        placed.add(environment);
        f.placements++;
        if (f.interrupt === 'place') throw new Error('lost placement response');
      }
      assert.ok(placed.has(environment));
      await observer.addresses?.(environment, origins);
    },
    async inspectRemoval(target) {
      assert.equal(target.projectId, projectId);
      return { digest: f.inventoryDigest, placementDigest: f.placementDigest, services: [], volumes: [], domains: [] };
    },
    async maintain(target, action, observer) {
      assert.equal(target.deploymentControl, 'repository_ci');
      assert.equal(target.projectId, projectId);
      assert.deepEqual([...target.requested].sort(), [...placed].sort());
      assert.equal(action.action, 'update');
      if (action.action !== 'update') return;
      assert.ok(placed.has(action.environment));
      f.upgrades++;
      await observer.addresses?.(action.environment, origins);
    },
  };
  return f;
}

for (const interrupt of ['create', 'place'] as const) {
  test('resumes after a lost ' + interrupt + ' response without duplicating Railway resources', async () => {
    const f = fixture();
    const plan = await f.dispatch('plan');
    assert.equal(f.projectCreates, 0);
    f.interrupt = interrupt;
    await assert.rejects(f.dispatch('apply', plan.reviewId), /lost .* response/);
    await assert.rejects(f.dispatch('plan'), /Resume the submitted review/);
    await assert.rejects(f.dispatch('apply', plan.reviewId), /already submitted/);
    f.interrupt = 'none';
    const deployed = await f.dispatch('resume', plan.reviewId);
    assert.equal(deployed.projectId, projectId);
    assert.deepEqual(deployed.origins, origins);
    assert.equal(f.projectCreates, 1);
    assert.equal(f.placements, 1);
  });
}

test('rejects a changed release, checkout, target or approval before a provider write', async () => {
  const f = fixture();
  const plan = await f.dispatch('plan');
  await assert.rejects(f.dispatch('apply', 'wrong-review'), /exact review ID/);
  await assert.rejects(f.dispatch('apply', plan.reviewId, { tag: '2.0.0' }), /exact review ID/);
  await assert.rejects(f.dispatch('apply', plan.reviewId, { name: 'different' }), /exact review ID/);
  await assert.rejects(f.dispatch('apply', plan.reviewId, {}, '9'.repeat(40)), /exact review ID/);
  assert.equal(f.projectCreates, 0);
});

test('checks the original project and storage throughout an upgrade', async () => {
  const f = fixture();
  const initial = await f.dispatch('plan');
  await f.dispatch('apply', initial.reviewId);
  const tag = { tag: '1.2.4' };
  const upgrade = await f.dispatch('plan', undefined, tag);
  assert.equal(upgrade.projectId, projectId);
  f.placementDigest = 'sha256:' + '9'.repeat(64);
  await assert.rejects(f.dispatch('apply', upgrade.reviewId, tag), /installed resources changed/);
  assert.equal(f.upgrades, 0);
  f.placementDigest = placementDigest;
  assert.equal((await f.dispatch('apply', upgrade.reviewId, tag)).state, 'ready');
  assert.equal(f.projectCreates, 1);
  assert.equal(f.placements, 1);
  assert.equal(f.upgrades, 1);
});

test('saves and reads a scoped GitHub Deployments checkpoint', async () => {
  let record: Record<string, unknown> | undefined;
  const journal = githubInstallationJournal({
    repository: 'platfolio-fixtures/operator', commit, token: 'fixture', target: workspaceId + '/platfolio',
    validate: readCiInstallationSnapshot,
    async request(url, init) {
      assert.equal(new URL(String(url)).hostname, 'api.github.com');
      if (!init?.body) return Response.json(record ? [record] : []);
      const body = JSON.parse(String(init.body));
      assert.equal(body.ref, commit);
      assert.equal(body.auto_merge, false);
      record = { sha: commit, id: 123, task: body.task, environment: body.environment, payload: body.payload };
      return Response.json(record, { status: 201 });
    },
  });
  assert.equal(await journal.latest(), undefined);
  const row = await fixture().dispatch('plan');
  assert.equal(await journal.save(row), 123);
  assert.deepEqual((await journal.latest())?.payload, row);
  assert.ok(!JSON.stringify(record).includes('email'));
});

test('reads environment settings and rejects partial marketplace origins', () => {
  const settings = { RAILWAY_WORKSPACE_ID: workspaceId, PLATFOLIO_SPOKE_TEAM: 'team', PLATFOLIO_SPOKE_NAME: 'platfolio' };
  assert.equal(readCiSpokeInputs(settings).name, 'platfolio');
  assert.throws(() => readCiSpokeInputs({ ...settings, PLATFOLIO_SPOKE_HUB_SITE: 'https://market.example.test' }), /all three/);
  assert.throws(() => readCiSpokeInputs({ ...settings, RAILWAY_WORKSPACE_ID: 'different' }), /RAILWAY_WORKSPACE_ID/);
});

test('adds production to the verified staging project and updates only the selected environment', async () => {
  const f = fixture();
  const staging = { environment: 'staging' as const };
  const first = await f.dispatch('plan', undefined, staging);
  await f.dispatch('apply', first.reviewId, staging);
  const production = await f.dispatch('plan');
  assert.equal(production.siblingEnvironment, 'staging');
  assert.equal(production.installationId, first.installationId);
  assert.equal(production.projectId, projectId);
  f.interrupt = 'place';
  await assert.rejects(f.dispatch('apply', production.reviewId), /lost placement response/);
  await assert.rejects(f.dispatch('plan', undefined, staging), /Finish the other environment/);
  f.interrupt = 'none';
  await f.dispatch('resume', production.reviewId);
  const upgrade = await f.dispatch('plan', undefined, staging);
  assert.equal(upgrade.action, 'update');
  assert.equal(upgrade.siblingEnvironment, 'production');
  await f.dispatch('apply', upgrade.reviewId, staging);
  assert.equal(f.projectCreates, 1);
  assert.equal(f.placements, 2);
  assert.equal(f.upgrades, 1);
});

test('production post-deploy checks follow the verified custom site and identity addresses', async () => {
  const { verifyDeployedInstallation } = await import('../src/verify-deployed-installation.ts');
  const site = 'https://workspace.example.test';
  const identity = 'https://identity.example.test';
  const api = 'https://api.example.test';
  const issuer = identity + '/realms/platfolio';
  const authorization = new URL(issuer + '/protocol/openid-connect/auth');
  authorization.search = new URLSearchParams({
    redirect_uri: site + '/callback', client_id: 'platfolio-web', code_challenge_method: 'S256',
  }).toString();
  const responses = new Map<string, () => Response>([
    [origins.identity + '/realms/platfolio/.well-known/openid-configuration', () => Response.json({ issuer })],
    [origins.site + '/status', () => Response.json({ status: 'ok' })],
    [origins.site + '/version.json', () => Response.json({ commit })],
    [origins.api + '/readyz', () => Response.json({
      status: 'ready', checks: ['database', 'identity'].map((name) => ({ name, status: 'ok' })),
    })],
    [origins.api + '/version', () => Response.json({ commit, installationRole: 'private', version: '1.2.3' })],
    [origins.registry + '/status', () => Response.json({ status: 'ok' })],
    [origins.registry + '/v2/', () => new Response(null, { status: 401, headers: {
      'Docker-Distribution-API-Version': 'registry/2.0', 'WWW-Authenticate': 'Basic realm="registry"',
    } })],
    [origins.api + '/api/v2/system', () => Response.json({ role: 'spoke', origin: site })],
    [origins.api + '/api/v2/account/session', () => new Response(null, { status: 401 })],
    [origins.api + '/.well-known/oauth-protected-resource/mcp', () => Response.json({ resource: api + '/mcp' })],
    [origins.api + '/mcp', () => new Response(null, { status: 401, headers: {
      'WWW-Authenticate': 'Bearer resource_metadata="' + api + '/.well-known/oauth-protected-resource/mcp"',
    } })],
    [issuer + '/protocol/openid-connect/certs', () => Response.json({ keys: [{ kid: 'fixture' }] })],
    [site + '/sign-in?next=%2Fdashboard', () => Response.redirect(authorization, 303)],
    [authorization.href, () => new Response('Sign in')],
  ]);
  const calls = new Set<string>();
  const request: typeof fetch = async (input) => {
    const url = String(input);
    calls.add(url);
    return responses.get(url)?.() ?? new Response(null, { status: 404 });
  };
  const target = { origins, commit, role: 'private', releaseTag: '1.2.3' } as const;
  await verifyDeployedInstallation(target, { request });
  assert.ok(calls.has(authorization.href));
  await assert.rejects(verifyDeployedInstallation({ ...target, releaseTag: '1.2.4' }, { request, sleep: async () => {} }), /API version/);
  calls.clear();
  await verifyDeployedInstallation({ ...target, releaseTag: null }, { request });
  assert.equal(calls.has(site + '/sign-in?next=%2Fdashboard'), false);
  assert.equal(calls.has(origins.api + '/mcp'), false);
});

test('hub post-deploy verification retries only pending readiness and checks registration and Connect once', async () => {
  const { verifyDeployedInstallation } = await import('../src/verify-deployed-installation.ts');
  const { site, api, identity } = origins;
  const issuer = identity + '/realms/platfolio';
  const authorization = new URL(issuer + '/protocol/openid-connect/auth');
  authorization.search = new URLSearchParams({
    redirect_uri: site + '/callback', client_id: 'platfolio-web', code_challenge_method: 'S256',
  }).toString();
  const calls = new Map<string, number>();
  const connect = api + '/api/v1/marketplace/connect-webhook';
  const system = api + '/api/v2/system';
  const version = site + '/version.json';
  let registration = true;
  let connectEnabled = true;
  let systemTimeouts = 0;
  let registrationTimeout = false;
  const responses = new Map<string, () => Response>([
    [site + '/status', () => Response.json({ status: 'ok' })],
    [version, () => Response.json({ commit: calls.get(version) === 1 ? 'previous' : commit })],
    [api + '/readyz', () => Response.json({
      status: 'ready', checks: ['database', 'identity'].map((name) => ({ name, status: 'ok' })),
    })],
    [api + '/version', () => Response.json({ commit, installationRole: 'hub', version: '1.2.3' })],
    [issuer + '/.well-known/openid-configuration', () => Response.json({ issuer })],
    [issuer + '/protocol/openid-connect/certs', () => Response.json({ keys: [{ kid: 'fixture' }] })],
    [system, () => Response.json({ role: 'hub', origin: site, capabilities: ['cross_spoke_services'] })],
    [api + '/api/v2/account/session', () => new Response(null, { status: 401 })],
    [api + '/.well-known/oauth-protected-resource/mcp', () => Response.json({ resource: api + '/mcp' })],
    [api + '/mcp', () => new Response(null, { status: 401, headers: {
      'WWW-Authenticate': 'Bearer resource_metadata="' + api + '/.well-known/oauth-protected-resource/mcp"',
    } })],
    [site + '/sign-in?next=%2Fdashboard', () => Response.redirect(authorization, 303)],
    [authorization.href, () => new Response(registration ? '<a id="kc-register" href="/realms/platfolio/login-actions/registration">Register</a>' : 'Sign in')],
    [connect, () => Response.json({
      error: connectEnabled ? 'invalid-payment-signature' : 'disabled',
    }, { status: connectEnabled ? 401 : 404 })],
  ]);
  const request: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.set(url, (calls.get(url) ?? 0) + 1);
    if (url === connect) assert.equal(init?.method, 'POST');
    if (url === system && systemTimeouts > 0) {
      systemTimeouts--;
      throw new DOMException('Fixture deadline expired', 'TimeoutError');
    }
    if (url === authorization.href && registrationTimeout) throw new DOMException('Fixture deadline expired', 'TimeoutError');
    return responses.get(url)?.() ?? new Response(null, { status: 404 });
  };
  const target = { origins: { site, api, identity }, commit, role: 'hub', releaseTag: '1.2.3',
    requireRegistration: true, verifyConnect: true } as const;
  const pauses: number[] = [];
  const dependencies = { request, sleep: async (milliseconds: number) => { pauses.push(milliseconds); } };
  await verifyDeployedInstallation(target, dependencies);
  assert.deepEqual(pauses, [10_000]);
  assert.equal(calls.get(version), 2);
  for (const url of [site + '/status', site + '/sign-in?next=%2Fdashboard', authorization.href, connect]) {
    assert.equal(calls.get(url), 1);
  }

  registration = false;
  await assert.rejects(verifyDeployedInstallation(target, dependencies), /did not offer public registration/);
  registration = true;
  connectEnabled = false;
  await assert.rejects(verifyDeployedInstallation(target, dependencies), /must be enabled and refuse unsigned events/);
  await verifyDeployedInstallation({ ...target, verifyConnect: false }, dependencies);

  calls.clear();
  connectEnabled = true;
  responses.set(api + '/version', () => Response.json({ commit, installationRole: 'hub', version: null }));
  await verifyDeployedInstallation({ ...target, releaseTag: null }, dependencies);
  assert.equal(calls.get(site + '/sign-in?next=%2Fdashboard'), 1);
  assert.equal(calls.get(connect), 1);
  assert.equal(calls.has(api + '/api/v2/system'), false);
  assert.equal(calls.has(api + '/mcp'), false);

  calls.clear();
  pauses.length = 0;
  systemTimeouts = 2;
  const staging = { ...target, releaseTag: null, verifyCrossSpokeServices: true };
  await verifyDeployedInstallation(staging, dependencies);
  assert.equal(calls.get(system), 3);
  assert.equal(calls.get(connect), 1);
  assert.deepEqual(pauses, [10_000, 1000, 3000]);

  calls.clear();
  registrationTimeout = true;
  await assert.rejects(verifyDeployedInstallation(staging, dependencies), /timed out: Keycloak registration page/);
  assert.equal(calls.get(authorization.href), 3);
  assert.equal(calls.has(connect), false);
});
