import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createIdentityFixture, dropSchema, signToken } from '@platfolio/contracts';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { createProductClient } from '@platfolio/ui/sdk';
import { productGateway } from '../src/product.ts';

const database = process.env.PLATFOLIO_DB_URL;

test('the configured publisher can review an exact release offer with Stripe off, and live paused checkout still refuses it',
  { skip: !database }, async t => {
    const identity = createIdentityFixture();
    const hub = 'https://offers.fixture.test';
    const publisherId = 'publisher-fixture';
    const buyerId = 'buyer-fixture';
    const listingId = 'release-offer-fixture';
    const schema = 'release_offers_' + randomUUID().replaceAll('-', '');
    const previousSchema = process.env.PLATFOLIO_DB_SCHEMA;
    const previousMigrate = process.env.PLATFOLIO_DB_MIGRATE;
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    process.env.PLATFOLIO_DB_MIGRATE = 'true';
    let app: Awaited<ReturnType<typeof boot>> | undefined;
    t.after(async () => {
      try {
        await app?.stop();
        await dropSchema(database!, schema);
      } finally {
        if (previousSchema === undefined) delete process.env.PLATFOLIO_DB_SCHEMA;
        else process.env.PLATFOLIO_DB_SCHEMA = previousSchema;
        if (previousMigrate === undefined) delete process.env.PLATFOLIO_DB_MIGRATE;
        else process.env.PLATFOLIO_DB_MIGRATE = previousMigrate;
      }
    });

    let unexpectedCalls = 0;
    const provider: typeof fetch = async target => {
      if (String(target) !== identity.issuer + '/certs') unexpectedCalls++;
      assert.equal(String(target), identity.issuer + '/certs', 'offer authoring and paused checkout must not call Stripe');
      return Response.json({ keys: [identity.jwk] });
    };
    const environment = {
      HOST: '127.0.0.1', PORT: '0', PLATFOLIO_INSTALLATION_ID: 'platfolio-hub', PLATFOLIO_DEPLOY_PROFILE: 'hub',
      PLATFOLIO_API_ORIGIN: hub, PLATFOLIO_SITE_ORIGIN: hub, PLATFOLIO_ALLOWED_ORIGINS: hub,
      PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
      PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', PLATFOLIO_MARKETPLACE_PUBLISHER_TEAM: publisherId,
      PLATFOLIO_STRIPE_MODE: 'off', PLATFOLIO_STRIPE_CHECKOUT: 'paused',
    };
    async function start(env: NodeJS.ProcessEnv) {
      const config = configFromEnv(env);
      app = await boot(config, provider, [productGateway(config, env, provider)]);
      return { store: app.ctx.store, api: createProductClient({ baseUrl: 'http://127.0.0.1:' + app.address.port + '/api/v2' }) };
    }
    const { store, api } = await start(environment);
    const token = (subject: string) => ({
      Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user', extra: { azp: 'platfolio-web' } }),
    });
    for (const teamId of [publisherId, buyerId]) {
      const person = await store.resolvePerson({ issuer: identity.issuer, subject: teamId });
      assert.ok(person.ok);
      assert.ok((await store.seedInstallationTeam({ id: teamId, name: teamId, personId: person.value.person.id })).ok);
    }
    const member = await store.resolvePerson({ issuer: identity.issuer, subject: 'publisher-member' });
    assert.ok(member.ok);
    assert.ok((await store.putTeamMember({ teamId: publisherId, personId: member.value.person.id, role: 'member' })).ok);

    const image = 'registry.fixture.test/release-offer/web@sha256:' + 'a'.repeat(64);
    for (const [version, offer] of [['0.1.0', 'free'], ['0.2.0', 'maintenance']] as const) {
      assert.equal(await store.recoverMarketplaceCatalogRelease({
        platform: { id: listingId, publisherTeamId: publisherId, slug: 'release-offer-fixture',
          title: 'Published release fixture', variant: 'shared-service' },
        descriptor: { platformId: listingId, version, installer: 'compose-bundle@1', images: [image],
          bundle: { compose: 'services: {}', inventory: 'variables: []', offer,
            deployment: { configuration: 'platform: {}', services: { web: image } } } },
        sourceCommit: 'b'.repeat(40), summary: 'Published release fixture',
      }), 'created');
    }
    const releases = await api.GET('/platforms/{listingId}/releases', { params: { path: { listingId } } });
    const free = releases.data?.items.find(release => release.version === '0.1.0');
    const paid = releases.data?.items.find(release => release.version === '0.2.0');
    assert.ok(free && paid);

    const owner = token(publisherId);
    const buyer = token(buyerId);
    const terms = { listingId, kind: 'release', benefit: 'release_access', interval: 'once',
      terms: 'One-time access to the reviewed release', price: { amountMinor: 100, currency: 'usd' }, releaseId: paid.id } as const;
    const write = (teamId: string, key = randomUUID()) => ({ path: { teamId }, header: { 'Idempotency-Key': key } });
    assert.equal((await api.GET('/teams/{teamId}/offers', { headers: owner, params: { path: { teamId: publisherId } } })).response.status, 200);
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: buyer, params: write(buyerId), body: terms })).response.status, 404);
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: buyer, params: write(publisherId), body: terms })).response.status, 404);
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: token('publisher-member'), params: write(publisherId), body: terms })).response.status, 404);
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: owner, params: write(publisherId),
      body: { ...terms, releaseId: free.id } })).response.status, 422);
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: owner, params: write(publisherId),
      body: { ...terms, price: { amountMinor: 101, currency: 'usd' } } })).response.status, 422);
    const { releaseId: _release, ...coverage } = terms;
    assert.equal((await api.POST('/teams/{teamId}/offers', { headers: owner, params: write(publisherId),
      body: { ...coverage, benefit: 'maintenance_coverage', interval: 'month' } })).response.status, 422);

    const draftParams = write(publisherId);
    const draft = await api.POST('/teams/{teamId}/offers', { headers: owner, params: draftParams, body: terms });
    assert.equal(draft.response.status, 201, JSON.stringify(draft.error));
    assert.equal(draft.data?.state, 'draft');
    assert.equal(draft.data?.releaseId, paid.id);
    const offerId = draft.data!.id;
    assert.deepEqual((await api.POST('/teams/{teamId}/offers', { headers: owner, params: draftParams, body: terms })).data, draft.data);
    assert.deepEqual((await api.GET('/platforms/{listingId}/offers', { params: { path: { listingId } } })).data?.items, []);
    const plan = await api.POST('/teams/{teamId}/offer-plans', { headers: owner, params: write(publisherId),
      body: { offerId, revision: draft.data!.revision, action: 'activate' } });
    assert.equal(plan.response.status, 201, JSON.stringify(plan.error));
    assert.deepEqual(plan.data?.sellerOfferReview?.offer, draft.data);
    const review = { path: { planId: plan.data!.id }, header: { 'Idempotency-Key': randomUUID() } };
    const digest = plan.data!.digest;
    assert.equal((await api.POST('/plans/{planId}/approvals', { headers: buyer, params: review, body: { digest } })).response.status, 404);
    const approval = await api.POST('/plans/{planId}/approvals', { headers: owner, params: review, body: { digest } });
    assert.equal(approval.response.status, 200, JSON.stringify(approval.error));
    const approved = { digest, approvalId: approval.data!.id };
    assert.equal((await api.POST('/plans/{planId}/applications', { headers: owner, params: review, body: approved })).response.status, 202);

    const quotePath = { path: { teamId: buyerId, offerId } };
    const checkout = { offerId, offerRevision: 2, initialReleaseId: paid.id, expectedPrice: terms.price };
    assert.equal((await api.GET('/teams/{teamId}/offers/{offerId}/quote', { headers: buyer, params: quotePath })).data?.eligibility, 'blocked');
    assert.equal((await api.POST('/teams/{teamId}/orders', { headers: buyer, params: write(buyerId), body: checkout })).response.status, 503);
    await app!.stop();
    app = undefined;
    const { api: live } = await start({ ...environment, PLATFOLIO_STRIPE_MODE: 'live',
      PLATFOLIO_STRIPE_ACCOUNT: 'acct_Fixture', PLATFOLIO_STRIPE_KEY: 'rk_live_Fixture',
      PLATFOLIO_STRIPE_WEBHOOK_SECRET: 'whsec_Fixture',
      PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify({ buyerTeamId: buyerId, sellerTeamId: publisherId, offerId, revision: 2, amountMinor: 100 }),
    });
    const replay = await live.POST('/plans/{planId}/applications', { headers: owner, params: review, body: approved });
    assert.equal(replay.response.status, 202, JSON.stringify(replay.error));
    assert.equal(replay.data?.id, plan.data!.id);
    const saved = await live.GET('/teams/{teamId}/offers', { headers: owner, params: { path: { teamId: publisherId } } });
    assert.deepEqual(saved.data?.items, [{ ...draft.data!, state: 'active', revision: 2 }]);
    const liveQuote = await live.GET('/teams/{teamId}/offers/{offerId}/quote', { headers: buyer, params: quotePath });
    assert.equal(liveQuote.data?.initialReleaseId, paid.id);
    assert.deepEqual(liveQuote.data?.price, terms.price);
    assert.equal(liveQuote.data?.eligibility, 'blocked');
    const denied = await live.POST('/teams/{teamId}/orders', { headers: buyer, params: write(buyerId), body: checkout });
    assert.equal(denied.response.status, 503);
    const orders = await live.GET('/teams/{teamId}/orders', { headers: buyer, params: { path: { teamId: buyerId } } });
    assert.deepEqual(orders.data?.items, []);
    assert.equal(unexpectedCalls, 0);
  });
