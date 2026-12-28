import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import type { InstallationProvider } from '../../../packages/contracts/src/installation-provider.ts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { createWorkspaceReview } from '@platfolio/workspaces/plan-review';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;

test('the approving owner can confirm a legacy Hub update without Railway access or a new deployment', { skip: !database }, async (t) => {
  const identity = createIdentityFixture();
  const schema = 'hub_owner_check_' + randomUUID().replaceAll('-', '');
  const revision = 'b'.repeat(40);
  const previous = 'a'.repeat(40);
  const digest = 'sha256:' + revision.padEnd(64, '0');
  const recipeDigest = 'sha256:' + 'd'.repeat(64);
  const site = 'https://spoke.fixture.test';
  const api = 'https://spoke-api.fixture.test';
  const auth = 'https://spoke-auth.fixture.test';
  const hubSite = 'https://hub.fixture.test';
  const installationId = 'fixture-hub';
  const spokeId = randomUUID();
  const projectId = randomUUID();
  const operationId = randomUUID();
  let runningCommit = previous;
  let providerCalls = 0;
  let duringProbe: (() => Promise<void>) | undefined;
  const forbiddenProviderCall = () => { providerCalls++; throw new Error('No provider writes during owner confirmation'); };
  const provider: InstallationProvider = {
    id: 'railway', revision, authorize: forbiddenProviderCall, authorizeProject: forbiddenProviderCall,
  };
  const request: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.href === identity.issuer + '/certs') return Response.json({ keys: [identity.jwk] });
    if (url.href === site + '/status') return Response.json({ status: 'ok' });
    if (url.href === site + '/version.json') return Response.json({ commit: runningCommit });
    if (url.href === api + '/readyz') {
      await duringProbe?.();
      return Response.json({ status: 'ready', checks: [{ name: 'database', status: 'ok' }, { name: 'identity', status: 'ok' }] });
    }
    if (url.href === api + '/version') return Response.json({ commit: runningCommit, installationRole: 'private' });
    if (url.href === auth + '/realms/platfolio/.well-known/openid-configuration') return Response.json({ issuer: auth + '/realms/platfolio' });
    return new Response(null, { status: 404 });
  };
  process.env.PLATFOLIO_DB_SCHEMA = schema;
  process.env.PLATFOLIO_DB_MIGRATE = 'true';
  const env = {
    HOST: '127.0.0.1', PORT: '0', PLATFOLIO_DEPLOY_PROFILE: 'hub',
    PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
    PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', PLATFOLIO_INSTALLATION_ID: installationId,
    PLATFOLIO_API_ORIGIN: 'https://hub-api.fixture.test', PLATFOLIO_SITE_ORIGIN: hubSite,
  };
  const config = configFromEnv(env);
  config.installationProvider = { returnTo: hubSite, provider };
  const app = await boot(config, request, [productGateway(config, env, request)]);
  t.after(async () => {
    await app.stop();
    await dropSchema(database!, schema);
  });
  const store = app.ctx.store;
  const person = async (subject: string) => {
    const found = await store.resolvePerson({ issuer: identity.issuer, subject });
    assert.ok(found.ok);
    return found.value.person.id;
  };
  const installerId = await person('former-installer');
  const reviewerId = await person('current-reviewer');
  const teamId = 'fixture-owner-check';
  assert.ok((await store.seedInstallationTeam({ id: teamId, personId: reviewerId, name: 'check-team' })).ok);
  const createdAt = new Date(Date.now() - 60_000).toISOString();
  const pin = { kind: 'release' as const, sourceCommit: revision, releaseId: 'fixture-next', digest, recipeDigest };
  const review = createWorkspaceReview({
    id: operationId, teamId, actorId: reviewerId, installationId, release: { id: pin.releaseId, version: '0.13.21', pin },
    intent: { action: 'update', spokeId, expectedReleaseId: 'fixture-prior', packageReleaseId: pin.releaseId },
    target: { id: spokeId, projectId, workspaceId: 'fixture-placement', name: 'fixture-spoke', requested: ['production'] },
    hostingConnectionId: 'former-railway-connection',
    expected: { ...pin, releaseId: 'fixture-prior', sourceCommit: previous }, workspaceName: 'Fixture workspace', createdAt,
  });
  assert.ok(await store.reserveWorkspaceReview({ id: operationId, actorId: reviewerId, teamId,
    requestKey: 'approved-update-review', intentDigest: review.digest, digest: review.digest, expiresAt: review.expiresAt, document: review }));
  assert.ok(await store.approveWorkspaceReview(operationId, reviewerId, review.digest, randomUUID(), createdAt));
  const journal = {
    id: spokeId, personId: installerId, teamId, name: 'fixture-spoke', provider: 'railway' as const, workspaceId: 'fixture-placement',
    revision: previous, projectId, packageReleaseId: pin.releaseId, updateOperationId: operationId,
    requested: ['production' as const], submitted: ['production' as const],
    environments: [{ name: 'production' as const, origin: site, revision, apiOrigin: api, providerOrigins: { site, api, identity: auth, registry: 'https://spoke-registry.fixture.test' } }],
    state: 'ready' as const, events: [], version: 0, leaseUntil: review.expiresAt,
  };
  assert.ok(await store.saveInstallationJournal(journal));
  assert.equal((await store.getTeamMember(teamId, installerId)).ok, false);

  const client = createProductClient({ baseUrl: 'http://127.0.0.1:' + app.address.port + '/api/v2' });
  const headers = (subject: string, azp = 'platfolio-web') => ({
    Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', extra: { azp } }),
  });
  const path = { operationId };
  const confirmation = { packageDigest: pin.digest, localOwnerAccess: true, vaultReady: true, appPinsRetained: true } as const;
  const confirm = (authHeaders = headers('current-reviewer'), body = confirmation) =>
    client.POST('/workspace-updates/operations/{operationId}/owner-confirmation', {
      headers: authHeaders, params: { path, header: { 'Idempotency-Key': 'fixture-owner-confirmation' } }, body,
    });

  const before = await client.GET('/operations/{operationId}', { headers: headers('current-reviewer'), params: { path } });
  assert.equal(before.data?.hubWorkspaceOwnerCheck, 'awaiting_confirmation');
  assert.equal((await confirm(headers('former-installer'))).response.status, 404);
  assert.equal((await confirm(headers('current-reviewer', 'machine-fixture'))).response.status, 403);
  assert.equal((await confirm(undefined, { ...confirmation, packageDigest: 'sha256:' + 'f'.repeat(64) })).response.status, 409);
  assert.equal((await confirm()).response.status, 422, 'the original revision cannot be confirmed');
  assert.equal((await store.readWorkspaceReview(operationId, reviewerId))?.completedAt, undefined);
  runningCommit = revision;
  duringProbe = async () => {
    duringProbe = undefined;
    assert.ok(await store.saveInstallationJournal({ ...journal, version: 1, updateOperationId: randomUUID() }));
  };
  assert.equal((await confirm()).response.status, 409, 'a competing update cannot be confirmed using the old review');
  assert.ok(await store.saveInstallationJournal({ ...journal, version: 2 }));
  const confirmed = await confirm();
  assert.equal(confirmed.response.status, 200, JSON.stringify(confirmed.error));
  assert.equal(confirmed.data?.hubWorkspaceOwnerCheck, 'confirmed');
  const saved = await store.readWorkspaceReview(operationId, reviewerId);
  assert.ok(saved?.completedAt);
  assert.equal((await confirm()).data?.hubWorkspaceOwnerCheck, 'confirmed');
  assert.equal((await store.readWorkspaceReview(operationId, reviewerId))?.completedAt, saved.completedAt);
  assert.deepEqual((await store.readTeamSpokeJournals(teamId, reviewerId))?.[0], { ...journal, version: 2 });
  assert.equal(providerCalls, 0);
});
