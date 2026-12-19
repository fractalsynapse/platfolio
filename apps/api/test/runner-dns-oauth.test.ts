import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createIdentityFixture, signToken } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { inspectIntegrationTarball } from '../../../packages/integration-marketplace/src/index.ts';
import { managedServerRunners } from '../../../integrations/server/src/fleet/managed-server-runners.ts';
import { runnerFingerprint, runnerRawKey, writeInstallationRunnerProof, type RunnerSchemas as Model } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { packIntegration } from '../../../scripts/integration-release.ts';
import { productGateway } from '../src/product.ts';

test('hub runner DNS consent is session-bound, one-use, and permits cleanup of only the reviewed TXT proof', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-runner-dns-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const name = '@platfolio/cloudflare';
  const version = '0.0.0-oauth-fixture';
  const packed = await packIntegration('cloudflare', version, '0'.repeat(40), directory);
  const artifact = await inspectIntegrationTarball({ name, version }, await readFile(join(directory, packed.file)), packed.integrity);
  const identity = createIdentityFixture();
  const key = generateKeyPairSync('ed25519').privateKey;
  const hostKey = generateKeyPairSync('ed25519').privateKey;
  const installationId = 'hub-oauth-fixture';
  const issuer = 'https://hub.example.test';
  const api = 'https://api.hub.example.test';
  const challengeOwner = '_acme-challenge.canary.example.test';
  const account = 'a'.repeat(32);
  const zone = 'b'.repeat(32);
  const recordId = 'c'.repeat(32);
  const digest = 'sha256:' + 'd'.repeat(64);
  const targetId = randomUUID(), rolloutId = randomUUID(), runnerId = randomUUID();
  const env: Record<string, string> = {
    PLATFOLIO_API_ORIGIN: api, PLATFOLIO_SITE_ORIGIN: issuer,
    PLATFOLIO_INSTALLATION_ID: installationId, PLATFOLIO_DEPLOY_PROFILE: 'hub', PLATFOLIO_INTEGRATION_MARKETPLACE: 'on',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', HOST: '127.0.0.1', PORT: '0',
    PLATFOLIO_SERVER_RUNNER_SIGNING_KEY: key.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
  };
  const records = new Map<string, object>();
  let tokenRequests = 0, revocations = 0;
  let challenge: string | null;
  let accountForResponse = account;
  let providerScope = 'dns.write zone.read';
  const credential = 'volatile-provider-fixture';
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.href === env.PLATFOLIO_IDENTITY_JWKS_URI) return Response.json({ keys: [identity.jwk] });
    if (url.href === 'https://dash.cloudflare.com/oauth2/token') {
      tokenRequests++;
      const body = new URLSearchParams(init?.body as URLSearchParams);
      assert.equal(body.get('client_id'), 'public-runner-dns-fixture');
      assert.equal(body.get('redirect_uri'), issuer + '/callback');
      assert.equal(body.get('grant_type'), 'authorization_code');
      assert.equal(createHash('sha256').update(body.get('code_verifier')!).digest('base64url'), challenge);
      return Response.json({ access_token: credential, token_type: 'Bearer', expires_in: 3600, scope: providerScope });
    }
    if (url.href === 'https://dash.cloudflare.com/oauth2/revoke') {
      revocations++;
      return new Response(null, { status: 200 });
    }
    assert.equal(url.origin, 'https://api.cloudflare.com');
    assert.equal((init?.headers as Record<string, string>).authorization, 'Bearer ' + credential);
    const base = '/client/v4/zones/' + zone;
    if (url.pathname === base) return Response.json({ success: true, result: { id: zone, name: 'example.test',
      account: { id: accountForResponse }, status: 'active' } });
    if (url.pathname === base + '/dns_records') {
      if (init?.method === 'POST') {
        const value = JSON.parse(String(init.body));
        assert.equal(value.name, challengeOwner);
        assert.equal(value.type, 'TXT');
        const record = { ...value, id: recordId };
        records.set(recordId, record);
        return Response.json({ success: true, result: record });
      }
      assert.equal(url.searchParams.get('name.exact'), challengeOwner);
      return Response.json({ success: true, result: [...records.values()] });
    }
    assert.equal(url.pathname, base + '/dns_records/' + recordId);
    assert.equal(init?.method, 'DELETE');
    assert.ok(records.delete(recordId));
    return Response.json({ success: true, result: { id: recordId } });
  };

  let teamId: string, releaseId: string, store: KernelContext['store'];
  let profile: Model['ServerRunnerProfileReceipt'];
  const config = configFromEnv(env);
  const gateway = await boot(config, request, [{
    id: 'runner-oauth-fixture', requires: ['store'],
    async onBoot(context) {
      store = context.store;
      const person = await store.resolvePerson({ issuer: identity.issuer, subject: 'owner' });
      const team = await store.createTeam({ name: 'oauth-fixture' });
      assert.ok(person.ok && team.ok);
      teamId = team.value.id;
      assert.ok((await store.putTeamMember({ teamId, personId: person.value.person.id, role: 'owner' })).ok);
      const release = await store.runtimeIntegrations.retain(artifact);
      releaseId = release.id;
      await store.runtimeIntegrations.retainPublication({ ...release, placement: 'hub_and_spokes', publisher: 'Platfolio',
        publishedAt: new Date().toISOString() });
      env.PLATFOLIO_SERVER_RUNNER_DNS_OAUTH = JSON.stringify([{ teamId, id: 'cloudflare-fixture', revision: 1,
        releaseId, bundleDigest: packed.bundleDigest, clientId: 'public-runner-dns-fixture', accountId: account,
        zone: { id: zone, name: 'example.test' } }]);
      const scope = { installationId, installationRole: 'hub' as const, teamId };
      const target: Model['ServerRunnerProfileTarget'] = { targetId, scope, fabricId: randomUUID(), label: 'canary',
        hostname: 'canary.example.test', privateAddress: '10.10.10.101', workspaceDomain: 'canary.example.test', issuer, api,
        package: { platform: 'debian-x86_64', integrationReleaseId: randomUUID(), bundleDigest: digest, descriptorDigest: digest,
          publisherKeyId: 'fixture', launcher: issuer + '/launch.sh', launcherDigest: digest,
          artifact: issuer + '/runner.deb', artifactDigest: digest, protocol: 'server-runner-profile-v1' },
        tls: { mode: 'dns_01', credentialMode: 'hub_oauth_bootstrap', providerAccountId: account, connectionId: 'cloudflare-fixture',
          connectionRevision: 1, zoneId: zone, zoneName: 'example.test', dnsReleaseId: releaseId, bundleDigest: packed.bundleDigest },
        tlsSource: 'team_default', tlsPolicyRevision: 1, tlsOverrideRevision: 0, challengeOwner,
        acmeAuthority: { directory: 'https://acme-v02.api.letsencrypt.org/directory',
          agreement: 'https://letsencrypt.org/repository/', agreementDigest: digest } };
      const raw = runnerRawKey(hostKey);
      profile = { scope, targetId, runnerId, fingerprint: runnerFingerprint(raw), installProfileDigest: digest,
        state: 'checking', bindingRevision: 1 };
      const managed = managedServerRunners({
        runners: { [runnerId]: { receipt: profile, target, key: raw, host: { hostname: target.hostname,
          workspaceDomain: target.workspaceDomain, distribution: 'debian', distributionVersion: '12',
          architecture: 'x86_64', runnerVersion: '0.13.2' } } },
        rollouts: { [rolloutId]: { id: rolloutId, planId: rolloutId, scope, fabricId: target.fabricId, revision: 1,
          currentWave: 1, state: 'awaiting_install', waves: [['canary']],
          targets: [{ state: 'checking', target, runnerId, installProfileDigest: digest }] } },
      });
      await store.serverRunners.change(installationId, teamId, person.value.person.id, () => ({ document: { managed }, codeDigests: [], result: true }));
    },
  }, productGateway(config, env, request)]);
  t.after(() => gateway.stop());
  const local = 'http://127.0.0.1:' + gateway.address.port;
  const rest = createProductClient({ baseUrl: local + '/api/v2' });
  const headers = (subject = 'owner', sid = 'initiating-session') => ({ Authorization: 'Bearer ' + signToken(identity, {
    subject, scope: 'platfolio.user', extra: { azp: 'platfolio-web', sid, auth_time: Math.floor(Date.now() / 1000) },
  }) });
  const header = () => ({ 'Idempotency-Key': randomUUID() });
  const path = { teamId: teamId!, rolloutId, targetId };
  const activation = await rest.POST('/teams/{teamId}/integrations/plans', { headers: headers(), params: { path, header: header() },
    body: { package: name, action: 'enable', releaseId: releaseId!, expectedRevision: 0 } });
  assert.equal(activation.response.status, 201, JSON.stringify(activation.error));
  const planPath = { planId: activation.data!.id };
  const approval = await rest.POST('/plans/{planId}/approvals', { headers: headers(), params: { path: planPath, header: header() },
    body: { digest: activation.data!.digest } });
  assert.equal(approval.response.status, 200);
  const applied = await rest.POST('/plans/{planId}/applications', { headers: headers(), params: { path: planPath, header: header() },
    body: { digest: activation.data!.digest, approvalId: approval.data!.id } });
  assert.equal(applied.response.status, 202);

  const lookup = () => rest.GET('/teams/{teamId}/server-runner-rollouts/{rolloutId}', { headers: headers(), params: { path } });
  const start = (actor = headers()) => rest.POST('/teams/{teamId}/server-runner-rollouts/{rolloutId}/targets/{targetId}/dns-authorization', {
    headers: actor, params: { path, header: header() },
    body: { expectedRolloutRevision: 1, expectedInstallProfileDigest: digest, intent: 'issue_certificate' },
  });
  const callback = (state: string, actor?: ReturnType<typeof headers>) => fetch(local + '/api/v2/callbacks/integrations/cloudflare?' +
    new URLSearchParams({ state, code: 'cloudflare-code-fixture', iss: 'https://dash.cloudflare.com' }), {
    redirect: 'manual', ...(actor ? { headers: actor } : {}),
  });
  async function authorize() {
    const flow = await start();
    assert.equal(flow.response.status, 200, JSON.stringify(flow.error));
    const consent = new URL(flow.data!.href);
    challenge = consent.searchParams.get('code_challenge');
    assert.equal(consent.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(consent.searchParams.get('scope'), 'zone.read dns.write');
    return { id: flow.data!.id, state: consent.searchParams.get('state')! };
  }

  const runner = async (input: { action: 'present'; challengeValue: string } | { action: 'remove'; proofId: string }) => {
    const pathname = '/api/v2/bridge/server-runner-installations/bindings/' + runnerId + '/dns-challenges';
    const write = JSON.stringify({ ...input, bindingRevision: 1, installProfileDigest: digest });
    const requestKey = randomUUID();
    const proof = writeInstallationRunnerProof({ method: 'POST', path: pathname, body: write, requestKey }, profile!, api, hostKey);
    return fetch(local + pathname, { method: 'POST', body: write, headers: { 'Content-Type': 'application/json',
      'Idempotency-Key': requestKey, Authorization: 'Bearer ' + proof } });
  };
  const txt = { action: 'present' as const, challengeValue: 'T'.repeat(43) };
  assert.equal((await start(headers('unrelated'))).response.status, 404);
  assert.equal((await runner(txt)).status, 412);
  accountForResponse = 'e'.repeat(32);
  const wrongAccount = await authorize();
  assert.equal((await callback(wrongAccount.state, headers())).status, 303);
  assert.equal((await runner(txt)).status, 412);
  assert.equal(revocations, 1);
  accountForResponse = account;

  providerScope = 'dns.write zone.read offline_access';
  const tooBroad = await authorize();
  assert.equal((await callback(tooBroad.state, headers())).status, 303);
  assert.equal((await runner(txt)).status, 412);
  providerScope = 'dns.write zone.read';
  const flow = await authorize();
  assert.equal((await callback(flow.state)).status, 404);
  assert.equal((await callback(flow.state, headers('owner', 'different-session'))).status, 404);
  assert.equal(tokenRequests, 2);
  const completed = await callback(flow.state, headers());
  assert.equal(completed.status, 303);
  assert.equal(completed.headers.get('location'), issuer + '/dashboard/teams/oauth-fixture/connections/server-runners/rollouts/' + rolloutId + '/targets/' + targetId);
  assert.equal((await callback(flow.state, headers())).status, 404);
  assert.equal((await lookup()).data?.targets[0]?.dnsAuthorization?.state, 'authorized');

  assert.equal((await runner({ action: 'remove', proofId: randomUUID() })).status, 404);
  const written = await runner(txt);
  assert.equal(written.status, 200, await written.clone().text());
  assert.equal(records.size, 1);
  assert.ok(!JSON.stringify(await store!.serverRunners.read(installationId, teamId!)).includes(credential));
  assert.ok(!JSON.stringify(await store!.serverRunners.read(installationId, teamId!)).includes(flow.state));

  const cancel = () => rest.POST('/teams/{teamId}/server-runner-rollouts/{rolloutId}/targets/{targetId}/dns-authorization/cancellation', {
    headers: headers(), params: { path, header: header() }, body: { expectedAttemptId: flow.id },
  });
  assert.equal((await cancel()).data?.state, 'cancelled');
  assert.equal((await cancel()).response.status, 200);
  assert.equal(records.size, 0);
  assert.equal(revocations, 3);
  assert.equal((await runner(txt)).status, 412);
});
