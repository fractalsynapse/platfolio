import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { RailwayGrantRecord, RailwayOAuthClient } from '../../../packages/deployments/src/hosting/customer-openbao.ts';
import { customerRailwayOAuth } from '../../../packages/deployments/src/hosting/customer-railway-oauth.ts';

const railway = 'https://backboard.railway.com';
const callback = 'https://private-api.example.test/api/v1/railway/callback';
const projectId = 'staging-project';
const workspaceId = 'staging-workspace';
const options = { callback, workspaceId, projectId };

test('a private installation registers its exact callback once, then validates and stores a project grant', async () => {
  let savedClient: RailwayOAuthClient | undefined;
  let savedGrant: RailwayGrantRecord | undefined;
  let registrations = 0;
  let exchanges = 0;
  let challenge = '';
  let projects = [{ id: projectId }];
  let workspaces: { id: string }[] = [];
  const vault = {
    async readRailwayClient() { return { version: savedClient ? 1 : 0, grant: savedClient }; },
    async writeRailwayClient(value: RailwayOAuthClient, version: number) {
      assert.equal(version, 0);
      savedClient = value;
    },
    async readGrant() { return { version: savedGrant ? 1 : 0, grant: savedGrant }; },
    async writeGrant(value: RailwayGrantRecord, version: number) {
      assert.equal(version, 0);
      savedGrant = value;
    },
  };
  const request: typeof fetch = async (url, init) => {
    assert.ok(init);
    if (url === railway + '/oauth/register') {
      assert.equal(init.redirect, 'error');
      registrations++;
      const body = JSON.parse(String(init.body));
      assert.deepEqual(body.redirect_uris, [callback]);
      assert.equal(body.token_endpoint_auth_method, 'none');
      assert.ok(body.scope.includes('project:admin'));
      assert.ok(!body.scope.includes('workspace:'));
      return Response.json({ client_id: 'new-client', registration_client_uri: railway + '/oauth/register/new-client',
        registration_access_token: 'local-management-token', redirect_uris: [callback], token_endpoint_auth_method: 'none' }, { status: 201 });
    }
    if (url === railway + '/oauth/token') {
      assert.equal(init.redirect, 'error');
      exchanges++;
      const body = new URLSearchParams(String(init.body));
      assert.equal(body.get('client_id'), 'new-client');
      assert.equal(body.get('redirect_uri'), callback);
      assert.equal(createHash('sha256').update(body.get('code_verifier') ?? '').digest('base64url'), challenge);
      return Response.json({ access_token: 'local-access', refresh_token: 'local-refresh', expires_in: 3600, scope: 'openid project:admin' });
    }
    assert.equal(url, railway + '/graphql/v2');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer local-access');
    const { query, variables } = JSON.parse(String(init.body));
    if (query.includes('externalWorkspaces')) {
      return Response.json({ data: { externalWorkspaces: [{ id: workspaceId, projects }] } });
    }
    if (query.includes('me { workspaces')) return Response.json({ data: { me: { workspaces } } });
    if (query.includes('project(id:')) {
      assert.equal(variables.id, projectId);
      return Response.json({ data: { project: { id: projectId, name: 'starter-web', workspaceId,
        description: 'Platfolio project role app/starter-web', environments: { edges: [{ node: { id: 'staging-id', name: 'staging' } }] } } } });
    }
    assert.deepEqual(variables, { projectId, environmentId: 'staging-id' });
    return Response.json({ data: { environment: { serviceInstances: { edges: [] } } } });
  };
  await customerRailwayOAuth(options, vault, request).begin();
  const restarted = customerRailwayOAuth(options, vault, request);
  const consent = new URL(await restarted.begin());
  assert.equal(consent.origin, railway);
  assert.equal(consent.searchParams.get('redirect_uri'), callback);
  assert.equal(consent.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(registrations, 1);
  assert.equal(savedClient?.managementToken, 'local-management-token');
  assert.ok(!consent.href.includes('local-management-token'));
  challenge = consent.searchParams.get('code_challenge') ?? '';
  const input = { code: 'one-use-code', state: consent.searchParams.get('state') ?? '', issuer: railway, error: '' };
  assert.equal(await restarted.complete({ ...input, state: 'wrong-state' }), false);
  assert.equal(exchanges, 0);
  assert.equal(await restarted.complete(input), true);
  assert.equal(await restarted.complete(input), false);
  assert.equal(exchanges, 1);
  assert.ok(savedGrant && 'refresh' in savedGrant);
  assert.equal(savedGrant.refresh, 'local-refresh');
  assert.deepEqual(await restarted.credential(), { token: 'local-access', projectId, workspaceId });
  projects = [{ id: projectId }, { id: 'unrelated-project' }];
  await assert.rejects(restarted.credential(), /Authorize only the configured Starter Web project/);
  projects = [{ id: projectId }];
  workspaces = [{ id: workspaceId }];
  await assert.rejects(restarted.credential(), /project access only/);
});

test('registration waits for the vault, retries a failed save, and leaves configured clients compatible', async () => {
  let open = false;
  let writes = 0;
  let registrations = 0;
  const vault = {
    async readRailwayClient() {
      if (!open) throw new Error('vault sealed');
      return { version: 0, grant: undefined };
    },
    async writeRailwayClient() { if (++writes === 1) throw new Error('temporary write failure'); },
    async readGrant() { return { version: 0, grant: undefined }; },
    async writeGrant() { throw new Error('unexpected provider grant write'); },
  };
  const request: typeof fetch = async () => {
    registrations++;
    return Response.json({ client_id: 'retry-client', registration_client_uri: railway + '/oauth/register/retry-client',
      registration_access_token: 'local-management-token', redirect_uris: [callback], token_endpoint_auth_method: 'none' }, { status: 201 });
  };
  const legacy = customerRailwayOAuth({ ...options, clientId: 'manual-client' }, vault, request);
  assert.equal(new URL(await legacy.begin()).searchParams.get('client_id'), 'manual-client');
  const oauth = customerRailwayOAuth(options, vault, request);
  await assert.rejects(oauth.begin(), /vault sealed/);
  assert.equal(registrations, 0);
  open = true;
  await assert.rejects(oauth.begin(), /temporary write failure/);
  assert.equal(new URL(await oauth.begin()).searchParams.get('client_id'), 'retry-client');
  assert.equal(registrations, 1);
  assert.equal(writes, 2);
  assert.throws(() => customerRailwayOAuth({ ...options, callback: callback + '?redirect=other' }, vault, request), /exact HTTPS/);
});

test('a reviewed disconnect discards the grant and fences an in-flight callback while fresh consent can reconnect', async () => {
  let grant: RailwayGrantRecord = { access: 'first-access', refresh: 'first-refresh', expires: 0 };
  let version = 1;
  let onStarted!: () => void;
  const started = new Promise<void>((resolve) => { onStarted = resolve; });
  let onRefreshStarted!: () => void;
  const refreshStarted = new Promise<void>((resolve) => { onRefreshStarted = resolve; });
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const oauth = customerRailwayOAuth({ callback, workspaceId, clientId: 'fixture-client' }, {
    async readGrant() { return { grant, version }; },
    async writeGrant(value, expected) {
      if (version !== expected) throw new Error('Vault compare-and-set refused');
      grant = value;
      version++;
    },
    async readRailwayClient() { assert.fail('The client is configured'); },
    async writeRailwayClient() { assert.fail('The client is configured'); },
  }, async (url, init) => {
    const target = new URL(String(url));
    if (target.pathname === '/oauth/token') {
      assert.ok(init?.body instanceof URLSearchParams);
      if (init.body.get('code') === 'late') {
        onStarted();
        await held;
      }
      if (init.body.get('grant_type') === 'refresh_token') {
        onRefreshStarted();
        await held;
      }
      return Response.json({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600, scope: 'workspace:admin' });
    }
    assert.equal(target.pathname, '/graphql/v2');
    return Response.json({ data: { me: { workspaces: [{ id: workspaceId, name: 'Fixture workspace' }] } } });
  });
  const reviewed = await oauth.disconnectTarget();
  assert.deepEqual(reviewed, { revision: 1, resource: workspaceId });
  const approve = async (code: string) => {
    const state = new URL(await oauth.begin()).searchParams.get('state')!;
    return oauth.complete({ state, code, issuer: railway, error: '' });
  };
  const refreshing = assert.rejects(oauth.credential(), /compare-and-set/);
  await refreshStarted;
  const late = approve('late');
  await started;
  const plan = randomUUID();
  try {
    assert.equal(await oauth.disconnect(1, 'other-workspace', plan), 'stale');
    assert.equal(await oauth.disconnect(1, workspaceId, plan), 'revoked');
    assert.deepEqual(grant, { disconnectedBy: plan });
    assert.equal(await oauth.connection(), 'revoked');
    assert.equal(await oauth.hasGrant(), false);
    await assert.rejects(oauth.credential(), /Connect Railway/);
    assert.equal(await oauth.disconnect(1, workspaceId, plan), 'revoked');
    assert.equal(await approve('fresh'), true);
    assert.equal(await oauth.connection(), 'connected');
    assert.equal(await oauth.disconnect(1, workspaceId, plan), 'stale');
    assert.equal((await oauth.credential()).token, 'new-access');
  } finally { release(); }
  await refreshing;
  assert.equal(await late, false);
  assert.equal((await oauth.credential()).token, 'new-access');
});

test('a new API address updates the existing public Railway client and preserves its grant', async () => {
  const before = 'https://old-api.example.test/api/v1/railway/callback';
  const managementUrl = 'https://backboard.railway.com/oauth/register/fixture-client';
  let saved: RailwayOAuthClient = { callback: before, id: 'fixture-client', managementUrl, managementToken: 'fixture-management' };
  const requests: string[] = [];
  let redirected = before;
  const vault = {
    async readRailwayClient() { return { version: 1, grant: saved }; },
    async writeRailwayClient(next: RailwayOAuthClient, version: number) {
      assert.equal(version, 1);
      saved = next;
    },
    async readGrant() { return { version: 0, grant: undefined }; },
    async writeGrant() { assert.fail('Changing the callback does not erase or replace the grant'); },
  };
  const oauth = customerRailwayOAuth(options, vault, async (input, init) => {
    assert.equal(String(input), managementUrl);
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-management');
    requests.push(init?.method ?? 'GET');
    if (init?.method === 'PUT') {
      const request = JSON.parse(String(init.body));
      assert.equal(request.client_id, saved.id);
      assert.deepEqual(request.redirect_uris, [callback]);
      assert.equal(request.token_endpoint_auth_method, 'none');
      redirected = callback;
    }
    return Response.json({ client_id: saved.id, redirect_uris: [redirected], token_endpoint_auth_method: 'none' });
  });
  const authorize = new URL(await oauth.begin());
  assert.equal(authorize.searchParams.get('client_id'), saved.id);
  assert.equal(authorize.searchParams.get('redirect_uri'), callback);
  assert.equal(saved.callback, callback);
  await oauth.begin();
  assert.deepEqual(requests, ['GET', 'PUT']);
});
