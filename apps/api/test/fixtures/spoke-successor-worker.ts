import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { CustomerHostingCommandSchema } from '@platfolio/contracts';
import { AppAccessWorkerReadSchema } from '../../../../packages/contracts/src/app-access-authority.ts';
import { ServiceBindingSuccessorResultSchema } from '../../../../packages/contracts/src/service-binding-peer.ts';
import { customerIdentityProvider } from '../../../../packages/deployments/src/hosting/customer-identity-provider.ts';
import { customerOpenBao } from '../../../../packages/deployments/src/hosting/customer-openbao.ts';
import { fixtureAppAccessGrants } from './app-access-grants.ts';
import { sharedIdentityOrigin } from './shared-identity-realm.ts';

const statusFile = process.env.PLATFOLIO_TEST_SUCCESSOR_PROOF;
const worker = new URL('/launch', process.env.PLATFOLIO_LAUNCH_WORKER_URL!);
assert.equal(worker.hostname, '127.0.0.1');
const original = globalThis.fetch;
const grants = fixtureAppAccessGrants();
const loopback = process.env.PLATFOLIO_TEST_SHARED_IDENTITY_ORIGIN;
if (loopback) assert.match(loopback, /^http:\/\/127\.0\.0\.1:[0-9]+$/);
const configureRealm = loopback ? customerIdentityProvider(process.env.PLATFOLIO_LAUNCH_TEAM!,
  customerOpenBao(process.env.PLATFOLIO_OPENBAO_URL!, process.env.PLATFOLIO_OPENBAO_WORKER_SECRET!, process.env.PLATFOLIO_LAUNCH_STATE_DIR!),
  async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, sharedIdentityOrigin);
    return original(loopback + url.pathname + url.search, { ...init, redirect: 'error' });
  }) : undefined;
globalThis.fetch = async (input, init) => {
  if (statusFile && String(input) === worker.href && typeof init?.body === 'string') {
    const request = JSON.parse(init.body);
    if (request.action === 'service-identity-provider' && configureRealm) {
      const command = CustomerHostingCommandSchema.parse(request);
      assert.equal(command.action, 'service-identity-provider');
      assert.equal(command.body.origin, sharedIdentityOrigin);
      const result = await configureRealm(command.body);
      return 'body' in result ? Response.json(result.body, { status: result.status }) : new Response(null, { status: result.status });
    }
    if (request.action === 'read-app-access-authority') {
      const command = CustomerHostingCommandSchema.parse(request);
      assert.equal(command.action, 'read-app-access-authority');
      assert.equal(command.body.target.name, 'starter-web-identity');
      assert.equal(command.body.target.teamId, process.env.PLATFOLIO_LAUNCH_TEAM);
      const enabled = ['invite-only', 'registration-unavailable'].includes((await readFile(statusFile, 'utf8')).trim());
      return Response.json(AppAccessWorkerReadSchema.parse({ state: 'observed', issuer: 'https://identity.fixture.test/realms/apps',
        policy: enabled ? grants.policy() : { mode: 'closed', roles: ['member'], enrollment: 'unverified' } }));
    }
    if (request.action === 'app-sign-in-recovery') return new Response(null, { status: 503 });
    if (request.action === 'app-access-grants') {
      const command = CustomerHostingCommandSchema.parse(request);
      assert.equal(command.action, 'app-access-grants');
      assert.equal(command.body.target.name, 'starter-web-identity');
      assert.equal(command.body.target.teamId, process.env.PLATFOLIO_LAUNCH_TEAM);
      const mode = (await readFile(statusFile, 'utf8')).trim();
      assert.ok(mode === 'invite-only' || mode === 'registration-unavailable');
      grants.registrations(mode === 'invite-only');
      const result = grants(command.body.intent);
      return result ? Response.json(result) : new Response(null, { status: 503 });
    }
    if (request.action === 'service-binding-consumer') {
      const command = CustomerHostingCommandSchema.parse(request);
      assert.equal(command.action, 'service-binding-consumer');
      assert.equal(command.body.action, 'check');
      assert.equal(command.body.target.name, 'starter-web-identity');
      assert.equal(command.body.target.teamId, process.env.PLATFOLIO_LAUNCH_TEAM);
      await delay(5_500, undefined, { signal: init.signal ?? undefined });
      return Response.json({ state: 'unconfigured' });
    }
    if (request.action === 'service-binding-successor') {
      const command = CustomerHostingCommandSchema.parse(request);
      assert.equal(command.action, 'service-binding-successor');
      assert.equal(command.body.target.name, 'starter-web-identity');
      assert.equal(command.body.target.teamId, process.env.PLATFOLIO_LAUNCH_TEAM);
      const verdict = (await readFile(statusFile, 'utf8')).trim();
      const state = command.body.mode === 'restore' ? 'restored' : command.body.mode === 'retire' && verdict === 'verified' ? 'retired' : verdict;
      const observedAt = new Date().toISOString();
      return Response.json(ServiceBindingSuccessorResultSchema.parse({ state, observedAt,
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        ...(state === 'restored' || state === 'retired' ? { deploymentId: 'fixture-' + command.body.planId } : {}) }));
    }
  }
  return original(input, init);
};
