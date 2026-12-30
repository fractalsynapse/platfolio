import { verifyListingDecisions } from './fixtures/listing-decisions.ts';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateRequestBody } from '@platfolio/api-contract';
import { readProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { createIdentityFixture, defaultIdentityConfig, MemoryStore, PostgresStore, signToken } from '@platfolio/contracts';
import { createKernel, disposeKernel } from '@platfolio/kernel';
import { approvedArtifactNamespace, marketplacePublicationDigest as digest } from '../../../packages/contracts/src/marketplace-publication.ts';
import { applyMigrations, dropSchema } from '../../../packages/contracts/src/migrations.ts';
import { buildPlan, marketplaceBundleManifest } from '../../../packages/manifest/src/index.ts';
import { installRecipeDigest } from '../../../packages/manifest/src/install-recipe.ts';
import {
  marketplaceCredentialDigest, marketplaceEnrollmentPlacement, spokeMarketplaceEnrollment,
} from '@platfolio/workspaces/marketplace-enrollment';
import { bindMarketplaceAcquisitionBridge } from '../src/marketplace-acquisition-bridge.ts';
import { bindCommerceSellerReviews } from '../src/commerce-seller-reviews.ts';
import { bindMarketplacePublicationBridge } from '../src/marketplace-publication-bridge.ts';
import { artifactIntakeAuthorization, verifyArtifactIntakeGrant } from '../../../packages/deployments/src/artifacts/artifact-intake-grant.ts';

const origin = 'https://marketplace.example.test';
const secret = randomBytes(32).toString('base64url');
const repository = 'docker.io/platfolio-fixtures/web';
const image = 'sha256:' + 'e30a'.repeat(16);
const version = '1.1.0-rc.1';
const read = (file: string) => readFileSync(new URL('../../../design/' + file, import.meta.url), 'utf8');
const contract = readProductContract({ openapi: read('openapi.yaml'), mcp: read('mcp.yaml'), sitemap: read('sitemap.yaml') });
const compose = `services:
  web:
    image: ${repository}@${image}
    expose: [4000]
    volumes: [app-data:/data]
    environment:
      APP_SECRET: "${'\${APP_SECRET}'}"
      APP_ISSUER: "${'\${APP_ISSUER}'}"
    deploy: {replicas: 1, resources: {limits: {cpus: 1, memory: 512m}}}
    x-platfolio: {public: true, healthPath: /healthz}
volumes:
  app-data: {}
x-platfolio:
  metadata: {name: example-web, title: Example Web, version: ${version}, summary: Fixture app, kind: web, mode: hosted}
`;
const inputs = [
  { name: 'APP_SECRET', kind: 'secret', service: 'web', required: true },
  { name: 'APP_ISSUER', kind: 'variable', service: 'web', required: true },
] as const;
const projection: components['schemas']['ReleasePublicationProjection'] = {
  listing: { slug: 'example-web', title: 'Example Web', summary: 'Fixture app', kind: 'shared_service' },
  version, visibility: 'unlisted', delivery: 'public_upstream', images: [{ service: 'web', repository, digest: image, delivery: 'public_upstream' }],
  recipe: { compose, inputs: [...inputs], digest: installRecipeDigest(compose, inputs) },
};
const database = process.env.PLATFOLIO_DB_URL;

test('maintenance access requires an exact approval from the configured publisher', async (t) => {
  const identity = createIdentityFixture();
  const kernel = await createKernel({
    provider: 'fake', identity: defaultIdentityConfig(identity), identityKeys: [identity.jwk],
    store: { driver: 'memory' }, server: { port: 0 },
  });
  const { store } = kernel;
  t.after(async () => { await disposeKernel(kernel); await store.close(); });
  const teamId = 'team-' + 'a1'.repeat(32);
  const teamHandle = 'maintenance-publisher';
  const person = await store.resolvePerson({ issuer: identity.issuer, subject: 'publisher-owner' });
  assert.ok(person.ok);
  const actorId = person.value.person.id;
  assert.ok((await store.seedInstallationTeam({ id: teamId, name: teamHandle, personId: actorId })).ok);
  const spokeId = randomUUID();
  const publisher = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, {
    spokeId, intentId: randomUUID(), hubTeamId: teamId, hub: origin, actorId,
  }), origin);
  assert.ok(await store.issueMarketplaceEnrollment(teamId, spokeId, 'fixture-code', new Date(Date.now() + 60_000).toISOString()));
  assert.ok(await store.redeemMarketplaceEnrollment(spokeId, 'fixture-code', marketplaceCredentialDigest(publisher.credential), new Date().toISOString()));
  const paid: typeof projection = { ...projection, offer: 'maintenance', visibility: 'published' };
  const draftReleaseId = randomUUID();
  const initial = { draftReleaseId, planId: randomUUID(), projection: paid, phase: 'begin' as const,
    digest: digest([spokeId, draftReleaseId, paid]) };
  type Body = Omit<components['schemas']['PublishEvidence'], 'approvalProof'>;
  const send = (bridge: ReturnType<typeof bindMarketplacePublicationBridge>, body: Body, approved = body) => {
    const key = body.planId + '-' + body.phase;
    const proof = publisher.releaseSubmissionProof(approved, key);
    return bridge.request(new Request(origin + bridge.path, { method: 'POST', headers: {
      'Content-Type': 'application/json', 'Idempotency-Key': key, authorization: 'Bearer ' + proof.grant,
    }, body: JSON.stringify({ ...body, approvalProof: proof.approval }) }));
  };
  const denied = bindMarketplacePublicationBridge(contract, store, secret, origin, async () => assert.fail('No image intake before publisher authorization'));
  assert.equal((await send(denied, initial)).status, 403);
  assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);
  const allowed = bindMarketplacePublicationBridge(contract, store, secret, origin, async () => true,
    Date.now, undefined, undefined, teamId);
  assert.equal((await send(allowed, { ...initial, projection: { ...paid, offer: 'free' } }, initial)).status, 401);
  const begin = await send(allowed, initial);
  assert.equal(begin.status, 200);
  const { id: intakeId } = await begin.json() as components['schemas']['PublicationIntake'];
  const finalize = { ...initial, phase: 'finalize' as const, intakeId };
  const result = await send(allowed, finalize);
  assert.equal(result.status, 200, result.ok ? undefined : await result.text());
  assert.deepEqual(await (await send(allowed, finalize)).json(), await result.json());
  const [record] = await store.readMarketplaceCatalogPublications();
  assert.equal(record?.visibility, 'published');
  assert.equal(record?.descriptor.bundle?.offer, 'maintenance');
  assert.deepEqual(record?.descriptor.images, [repository + '@' + image]);
  assert.ok(record);

  const seller = bindCommerceSellerReviews(contract, kernel, 'test-hub', origin, undefined, { teamId, coverageScope: 'stripe-sandbox' });
  const [draft, review] = seller.writes;
  const [list] = seller.reads;
  assert.ok(draft && review && list);
  const groups = { path: { teamId }, query: {} };
  const headers = (subject: string, key: string) => ({
    Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user' }),
    'Content-Type': 'application/json', 'Idempotency-Key': key,
  });
  const post = (operation: NonNullable<typeof draft>, body: object, subject = 'publisher-owner', key: string = randomUUID()) =>
    operation.request(new Request(origin, { method: 'POST', headers: headers(subject, key), body: JSON.stringify(body) }), groups);
  const coverage = {
    listingId: record.platform.id, kind: 'release', benefit: 'maintenance_coverage', terms: 'Reviewed maintenance coverage',
    price: { amountMinor: 100, currency: 'usd' },
  };
  assert.equal((await post(draft, { ...coverage, interval: 'month' }, 'unrelated-owner')).status, 404);
  for (const terms of [{ interval: 'once', coverageDays: 30 }, { interval: 'month' }]) {
    const key = randomUUID();
    const body = { ...coverage, ...terms };
    const response = await post(draft, body, 'publisher-owner', key);
    assert.equal(response.status, 201, response.ok ? undefined : await response.text());
    const offer = await response.json() as components['schemas']['Offer'];
    assert.equal(offer.seller.handle, teamHandle);
    assert.equal(offer.releaseId, record.releaseId);
    assert.equal(offer.interval, terms.interval);
    assert.deepEqual(await (await post(draft, body, 'publisher-owner', key)).json(), offer);
    const planned = await post(review, { offerId: offer.id, revision: offer.revision, action: 'activate' });
    assert.equal(planned.status, 201, planned.ok ? undefined : await planned.text());
    const plan = await planned.json() as components['schemas']['Plan'];
    assert.deepEqual(plan.sellerOfferReview?.offer, offer);
  }
  const offers = await list.request(new Request(origin, { headers: headers('publisher-owner', randomUUID()) }), groups);
  assert.equal(offers.status, 200, offers.ok ? undefined : await offers.text());
  const page = await offers.json() as { items: components['schemas']['Offer'][] };
  assert.deepEqual(page.items.map(row => row.seller.handle), [teamHandle, teamHandle]);
});

test('a retained upload survives its begin proof and expires at the exact intake deadline', async (t) => {
  const store = new MemoryStore();
  t.after(() => store.close());
  const actor = await store.resolvePerson({ issuer: origin, subject: 'slow-upload-owner' });
  assert.ok(actor.ok);
  const teamId = 'retained-upload-team';
  assert.ok((await store.seedInstallationTeam({ id: teamId, name: teamId, personId: actor.value.person.id })).ok);
  const spokeId = randomUUID();
  const publisher = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, {
    spokeId, intentId: randomUUID(), hubTeamId: teamId, hub: origin, actorId: actor.value.person.id,
  }), origin);
  const start = 1_800_000_000_000;
  let now = start;
  assert.ok(await store.issueMarketplaceEnrollment(teamId, spokeId, 'fixture-code', new Date(start + 60_000).toISOString()));
  assert.ok(await store.redeemMarketplaceEnrollment(spokeId, 'fixture-code', marketplaceCredentialDigest(publisher.credential), new Date(start).toISOString()));

  const config = { origin: 'https://registry.fixture.test', backend: 'http://127.0.0.1:1', key: randomBytes(32).toString('base64url') };
  const approved = { service: 'web', digest: image };
  const namespace = approvedArtifactNamespace(projection.listing.slug, version, [approved]);
  const retainedRepository = new URL(config.origin).host + '/' + namespace + '/web';
  const retainedCompose = compose.replace(repository + '@', retainedRepository + '@');
  const retained: typeof projection = { ...projection, delivery: 'hub_registry',
    images: [{ ...approved, repository: retainedRepository, delivery: 'hub_registry' }],
    recipe: { compose: retainedCompose, inputs: [...inputs], digest: installRecipeDigest(retainedCompose, inputs) },
  };
  const draftReleaseId = randomUUID();
  const planId = randomUUID();
  const body = { phase: 'begin' as const, draftReleaseId, planId, projection: retained, digest: digest([spokeId, draftReleaseId, retained]) };
  const key = planId + '-begin';
  const proof = publisher.releaseSubmissionProof(body, key, undefined, start);
  const bridge = bindMarketplacePublicationBridge(contract, store, secret, origin, undefined, () => now, config);
  const send = () => bridge.request(new Request(origin + bridge.path, { method: 'POST', headers: {
    'Content-Type': 'application/json', 'Idempotency-Key': key, authorization: 'Bearer ' + proof.grant,
  }, body: JSON.stringify({ ...body, approvalProof: proof.approval }) }));
  const response = await send();
  assert.equal(response.status, 200, response.ok ? undefined : await response.text());
  const intake = await response.json() as components['schemas']['PublicationIntake'];
  assert.ok(intake.transfer);
  const scope = 'intake/' + intake.id.slice(7);
  const exact = { repo: scope + '/web', digest: image };
  const auth = artifactIntakeAuthorization(intake.transfer, scope, [exact], exact);

  now = start + 61_000;
  assert.equal((await send()).status, 401, 'the original signed bridge request has expired');
  assert.deepEqual(verifyArtifactIntakeGrant(config, auth, now)?.image, { ...exact, tag: image });
  assert.equal(Date.parse(intake.expiresAt), start + 15 * 60_000);
  assert.ok(verifyArtifactIntakeGrant(config, auth, Date.parse(intake.expiresAt) - 1));
  assert.equal(verifyArtifactIntakeGrant(config, auth, Date.parse(intake.expiresAt)), undefined);
  assert.deepEqual(await store.readMarketplaceCatalogPublications(), [], 'upload authority does not publish a release');
});

for (const backend of ['memory', 'postgres'] as const) {
  test('approved public OCI submission is exact and atomic (' + backend + ')', { skip: backend === 'postgres' && !database }, async (t) => {
    const schema = 'marketplace_publish_' + randomUUID().replaceAll('-', '');
    if (backend === 'postgres') await applyMigrations({ connectionString: database!, schema });
    const store = backend === 'postgres' ? new PostgresStore({ connectionString: database!, schema }) : new MemoryStore();
    t.after(async () => { await store.close(); if (backend === 'postgres') await dropSchema(database!, schema); });
    const actor = await store.resolvePerson({ issuer: origin, subject: 'publisher' });
    assert.ok(actor.ok);
    const teamId = 'release-team';
    const actorId = actor.value.person.id;
    assert.ok((await store.seedInstallationTeam({ id: teamId, name: 'release-team', personId: actorId })).ok);
    const spokeId = randomUUID();
    const placement = marketplaceEnrollmentPlacement(secret, { spokeId, intentId: randomUUID(), hubTeamId: teamId, hub: origin, actorId });
    const managed = spokeMarketplaceEnrollment(placement, origin);
    const code = 'test-code';
    assert.ok(await store.issueMarketplaceEnrollment(teamId, spokeId, code, new Date(Date.now() + 60_000).toISOString()));
    assert.ok(await store.redeemMarketplaceEnrollment(spokeId, code, marketplaceCredentialDigest(managed.credential), new Date().toISOString()));

    let imageAvailable = false;
    let imageChecks = 0;
    let nextImageCheck: (() => Promise<boolean>) | undefined;
    const bridge = bindMarketplacePublicationBridge(contract, store, secret, origin, async (reference) => {
      imageChecks++;
      assert.equal(reference, repository + '@' + image);
      const check = nextImageCheck;
      nextImageCheck = undefined;
      return check ? check() : imageAvailable;
    });
    const initial = { draftReleaseId: randomUUID(), planId: randomUUID(), digest: '', phase: 'begin' as const, projection };
    initial.digest = digest([spokeId, initial.draftReleaseId, projection]);
    type Body = Omit<components['schemas']['PublishEvidence'], 'approvalProof'>;
    function send(input: Body, options: { proof?: Body; grantOnly?: boolean } = {}) {
      const key = input.planId + '-' + input.phase;
      const proof = managed.releaseSubmissionProof(options.proof ?? input, key);
      return bridge.request(new Request(origin + bridge.path, { method: 'POST', headers: {
        'content-type': 'application/json', 'Idempotency-Key': key, authorization: 'Bearer ' + proof.grant,
      }, body: JSON.stringify({ ...input, approvalProof: options.grantOnly ? proof.grant : proof.approval }) }));
    }

    assert.equal((await send(initial, { grantOnly: true })).status, 401);
    assert.equal((await send({ ...initial, projection: { ...projection, changes: 'Changed after approval' } }, { proof: initial })).status, 401);
    const begin = await send(initial);
    assert.equal(begin.status, 200, begin.ok ? undefined : await begin.text());
    const intake = await begin.json() as components['schemas']['PublicationIntake'];
    assert.equal(intake.transfer, undefined);
    assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);
    const finalize = { ...initial, phase: 'finalize' as const, intakeId: intake.id };
    assert.equal((await send({ ...finalize, intakeId: 'wrong-intake' })).status, 409);
    assert.equal((await send(finalize)).status, 503);
    assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);

    imageAvailable = true;
    let enterVerification!: () => void;
    let failVerification!: () => void;
    const verificationStarted = new Promise<void>((resolve) => { enterVerification = resolve; });
    const upstreamFailure = new Promise<boolean>((resolve) => { failVerification = () => resolve(false); });
    nextImageCheck = () => {
      enterVerification();
      return upstreamFailure;
    };
    const delayed = send(finalize);
    const winner = Promise.race([verificationStarted, delayed.then(() => assert.fail('Expected an in-flight verification'))])
      .then(() => send(finalize)).finally(failVerification);
    const replies = await Promise.all([winner, delayed]);
    assert.deepEqual(replies.map(({ status }) => status), [200, 200]);
    const [release, replay] = await Promise.all(replies.map((r) => r.json())) as components['schemas']['Release'][];
    assert.ok(release);
    assert.deepEqual(release, replay);
    assert.equal(release?.kind, 'shared_service');
    assert.equal(release?.pin.kind, 'release');
    assert.equal(release.pin.recipeDigest, projection.recipe?.digest);
    const [record] = await store.readMarketplaceCatalogPublications();
    assert.equal(record?.platform.publisherTeamId, teamId);
    assert.equal(record?.visibility, 'unlisted');
    assert.equal(record?.descriptor.bundle?.offer, 'free');
    assert.equal(record?.descriptor.bundle?.compose, compose);
    assert.deepEqual(record?.descriptor.images, [repository + '@' + image]);
    assert.ok(record?.descriptor.bundle);
    const { manifest, inventory } = marketplaceBundleManifest(record.descriptor.bundle, record.descriptor.images, 'shared-service', version, true);
    const plan = buildPlan(manifest, { instanceId: 'buyer-app', teamId: 'buyer-team', provider: 'railway', inventory,
      environment: 'production', domains: 'generated-public' });
    assert.equal(plan.environments[0]?.services[0]?.healthPath, '/healthz');
    assert.deepEqual(plan.environments[0]?.services[0]?.secrets, [{ name: 'APP_SECRET', source: 'preserve' }]);
    assert.deepEqual(plan.environments[0]?.services[0]?.env, [], 'buyer inputs stay outside the approved public recipe');
    imageAvailable = false;
    const verifiedChecks = imageChecks;
    const recovered = await send(finalize);
    assert.equal(recovered.status, 200, 'recover the exact saved release while its upstream is unavailable');
    assert.deepEqual(await recovered.json(), release);
    assert.equal(imageChecks, verifiedChecks);
    const changed = { ...projection, changes: 'Another release note' };
    const next = { ...initial, projection: changed, planId: randomUUID(), digest: digest([spokeId, initial.draftReleaseId, changed]) };
    const other = await send(next);
    assert.equal(other.status, 200);
    const replacement = await other.json() as components['schemas']['PublicationIntake'];
    assert.equal((await send({ ...next, phase: 'finalize', intakeId: replacement.id })).status, 409);
    assert.equal((await store.readMarketplaceCatalogPublications()).length, 1);
    assert.equal(imageChecks, verifiedChecks, 'a conflicting version must not reach its upstream');
    async function connectBuyer(subject: string) {
      const person = await store.resolvePerson({ issuer: origin, subject });
      assert.ok(person.ok);
      const buyer = await store.seedInstallationTeam({ id: subject, name: subject, personId: person.value.person.id });
      assert.ok(buyer.ok);
      const consumerId = randomUUID();
      const consumer = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, {
        spokeId: consumerId, intentId: randomUUID(), hubTeamId: buyer.value.id, hub: origin, actorId: person.value.person.id,
      }), origin);
      const challenge = randomUUID();
      const registryDigest = marketplaceCredentialDigest(consumer.credential);
      assert.ok(await store.issueMarketplaceEnrollment(buyer.value.id, consumerId, challenge, new Date(Date.now() + 60_000).toISOString()));
      assert.ok(await store.redeemMarketplaceEnrollment(consumerId, challenge, registryDigest, new Date().toISOString()));
      return { consumer, registryDigest };
    }
    const prior = await connectBuyer('prior-buyer');
    const newcomer = await connectBuyer('new-buyer');
    const pending = await connectBuyer('pending-buyer');
    const acquire = bindMarketplaceAcquisitionBridge(contract, { store }, secret, origin);
    const { id: releaseId } = release;
    function receiptFor({ consumer }: typeof prior, requestKey: string, orderId?: string) {
      const selection = { releaseId, requestKey, ...(orderId ? { orderId } : {}) };
      return acquire.request(new Request(origin + acquire.path, { method: 'POST', headers: {
        authorization: 'Bearer ' + consumer.acquisitionProof(selection), 'Content-Type': 'application/json', 'Idempotency-Key': requestKey,
      }, body: JSON.stringify({ releaseId: selection.releaseId, ...(orderId ? { orderId } : {}) }) }));
    }
    const buyerRequest = randomUUID();
    const buyerResponse = await receiptFor(prior, buyerRequest);
    assert.equal(buyerResponse.status, 200);
    const receipt = await buyerResponse.json() as components['schemas']['Receipt'];
    const offerId = randomUUID();
    const exact = { platformId: release.listingId, version, descriptorDigest: release.pin.digest.slice(7) };
    const quote = await store.saveMarketplaceOfferRevision({ id: offerId, revision: 1, sellerTeamId: teamId, offer: {
      kind: 'release', release: exact, title: 'Reviewed release', price: { amountMinor: 1000, currency: 'USD' }, available: true, maintenanceDays: 30,
    } }, actorId);
    assert.ok(quote.ok);
    const checkout = { offerId, revision: 1, purpose: 'purchase' as const, requestId: randomUUID() };
    const openOrder = await store.beginMarketplaceCheckout(pending.consumer.hubTeamId, checkout, actorId);
    assert.ok(openOrder.ok && openOrder.value.state === 'order');
    const publisherScope = { publisherTeamId: teamId, platformId: release.listingId, spokeId,
      registryDigest: marketplaceCredentialDigest(managed.credential) };
    const available = await store.readMarketplaceListingAvailability(publisherScope);
    assert.ok(available);
    assert.equal(available.state, 'unlisted');
    const retire = { ...publisherScope, expectedRevision: available.revision, state: 'retired' as const, operationId: randomUUID() };
    assert.equal(await store.changeMarketplaceListingAvailability({ ...retire, registryDigest: newcomer.registryDigest }), undefined);
    const [retirement, replayRetirement] = await Promise.all([
      store.changeMarketplaceListingAvailability(retire), store.changeMarketplaceListingAvailability(retire),
    ]);
    assert.ok(retirement && retirement !== 'conflict');
    assert.equal(retirement.state, 'retired');
    assert.deepEqual(retirement, replayRetirement);
    assert.equal((await store.recentAudit()).filter(({ action }) => action === 'marketplace.listing.visibility').length, 1);
    assert.equal(await store.changeMarketplaceListingAvailability({ ...retire, state: 'published' }), 'conflict');
    assert.equal((await receiptFor(newcomer, randomUUID())).status, 404);
    assert.equal((await store.beginMarketplaceCheckout(newcomer.consumer.hubTeamId, checkout, actorId)).ok, false);
    const buyerCheckout = await store.beginMarketplaceCheckout(prior.consumer.hubTeamId, checkout, actorId);
    assert.ok(buyerCheckout.ok && buyerCheckout.value.state === 'acquired');
    const pendingTeam = pending.consumer.hubTeamId;
    assert.deepEqual(await store.beginMarketplaceCheckout(pendingTeam, checkout, actorId), openOrder);
    const orderId = openOrder.value.order.id;
    const sessionRef = 'session-' + orderId;
    assert.ok((await store.recordMarketplaceCheckoutSession(pendingTeam, orderId, sessionRef)).ok);
    assert.ok((await store.recordMarketplacePayment(pendingTeam, orderId, { orderId, sessionRef, status: 'paid',
      amountMinor: 1000, currency: 'USD', paidAt: new Date().toISOString(), paymentRef: 'payment-' + orderId })).ok);
    const fulfilled = await store.fulfillMarketplaceOrder(pendingTeam, orderId);
    assert.ok(fulfilled.ok && fulfilled.value.fulfillment.state === 'fulfilled');
    const paidReceipt = await receiptFor(pending, randomUUID(), orderId);
    assert.equal(paidReceipt.status, 200);
    assert.equal((await paidReceipt.json() as components['schemas']['Receipt']).id, fulfilled.value.fulfillment.receipt?.id);
    assert.deepEqual(await (await receiptFor(prior, buyerRequest)).json(), receipt);
    assert.deepEqual(await store.findMarketplaceAcquisition(prior.consumer.spokeId, prior.registryDigest, receipt.id), {
      receipt: { id: receipt.id, teamId: receipt.teamId, acquiredAt: receipt.acquiredAt },
      release: { platformId: release.listingId, version, descriptorDigest: release.pin.digest.slice(7) },
    });
    assert.equal(await store.acquireMarketplacePlatformRelease(newcomer.consumer.spokeId, newcomer.registryDigest,
      { platformId: release.listingId, version, descriptorDigest: release.pin.digest.slice(7) }), undefined);
    const restored = await store.changeMarketplaceListingAvailability({ ...retire, expectedRevision: retirement.revision,
      state: 'published', operationId: randomUUID() });
    assert.ok(restored && restored !== 'conflict');
    assert.equal(restored.state, 'published');
    assert.equal((await receiptFor(newcomer, randomUUID())).status, 200);
    assert.equal(await store.changeMarketplaceListingAvailability(retire), 'conflict');
    const decisions = await verifyListingDecisions(contract, store, secret, origin, release.listingId,
      managed, prior.consumer, newcomer.consumer);
    const paid = await decisions.send(pending.consumer, { ...decisions.buyerView, buyerTeamId: pendingTeam });
    assert.equal(paid.status, 200);
    assert.equal((await paid.json() as components['schemas']['Coverage']).state, 'active');
    const paidPublisherView = await decisions.send(managed, { ...decisions.grantView, buyerTeamId: pendingTeam });
    assert.equal(paidPublisherView.status, 200);
    assert.equal((await paidPublisherView.json() as components['schemas']['MarketplacePublisherCoverageState']).coverage.state, 'pending');
    assert.deepEqual(await (await receiptFor(prior, buyerRequest)).json(), receipt);
    assert.ok(await store.revokeMarketplaceCredential(spokeId, marketplaceCredentialDigest(managed.credential)));
    assert.equal((await send(finalize)).status, 404);
    assert.equal(await store.findApprovedMarketplacePublication({
      publisherTeamId: teamId, spokeId, registryDigest: marketplaceCredentialDigest(managed.credential),
      platformId: release.listingId, version, publicationDigest: digest(projection),
    }), undefined);
  });
}

for (const backend of ['memory', 'postgres'] as const) {
  test('tagged source verification and receipt survive a finalized retry (' + backend + ')',
    { skip: backend === 'postgres' && !database }, async (t) => {
      const schema = 'source_publish_' + randomUUID().replaceAll('-', '');
      if (backend === 'postgres') await applyMigrations({ connectionString: database!, schema });
      const store = backend === 'postgres' ? new PostgresStore({ connectionString: database!, schema }) : new MemoryStore();
      t.after(async () => { await store.close(); if (backend === 'postgres') await dropSchema(database!, schema); });
      const actor = await store.resolvePerson({ issuer: origin, subject: 'source-publisher' });
      assert.ok(actor.ok);
      const actorId = actor.value.person.id;
      const hubTeamId = 'source-publisher';
      assert.ok((await store.seedInstallationTeam({ id: hubTeamId, name: hubTeamId, personId: actorId })).ok);
      const spokeId = randomUUID();
      const placement = marketplaceEnrollmentPlacement(secret, { spokeId, intentId: randomUUID(), hubTeamId, hub: origin, actorId });
      const publisher = spokeMarketplaceEnrollment(placement, origin);
      assert.ok(await store.issueMarketplaceEnrollment(hubTeamId, spokeId, 'source-test-code', new Date(Date.now() + 60_000).toISOString()));
      assert.ok(await store.redeemMarketplaceEnrollment(spokeId, 'source-test-code', marketplaceCredentialDigest(publisher.credential),
        new Date().toISOString()));

      const sourceMaterials = {
        repository: 'platfolio-fixtures/source-starter', repositoryId: 42, commit: 'a'.repeat(40),
        compose: { path: 'compose.yaml', digest: 'sha256:' + '1'.repeat(64) }, overrides: [], profiles: [],
        workflows: [{ path: '.github/workflows/build.yaml', digest: 'sha256:' + '2'.repeat(64) }],
        publicationWorkflow: '.github/workflows/build.yaml',
      };
      const source: components['schemas']['ReleasePublicationProjection'] = {
        listing: { slug: 'source-starter', title: 'Source Starter', kind: 'starter_template', summary: 'Reviewed source fixture' },
        version: '0.1.0', visibility: 'published', delivery: 'source', sourceMaterials,
      };
      let current = true;
      let checked = 0;
      const bridge = bindMarketplacePublicationBridge(contract, store, secret, origin, async () => {
        assert.fail('Source releases must not check any OCI image');
      }, Date.now, undefined, async (selection) => {
        checked++;
        assert.equal(selection.tag, source.version);
        assert.equal(selection.repositoryId, sourceMaterials.repositoryId);
        return current ? sourceMaterials : undefined;
      });
      const draftReleaseId = randomUUID();
      const initial = { draftReleaseId, planId: randomUUID(), projection: source,
        phase: 'begin' as const, digest: digest([spokeId, draftReleaseId, source]) };
      function send(body: Omit<components['schemas']['PublishEvidence'], 'approvalProof'>) {
        const key = body.planId + '-' + body.phase;
        const proof = publisher.releaseSubmissionProof(body, key);
        return bridge.request(new Request(origin + bridge.path, { method: 'POST', headers: {
          'Content-Type': 'application/json', 'Idempotency-Key': key, authorization: 'Bearer ' + proof.grant,
        }, body: JSON.stringify({ ...body, approvalProof: proof.approval }) }));
      }
      const shape = validateRequestBody(contract.api, 'acceptPublication', { ...initial, approvalProof: 'test-proof' });
      assert.equal(shape.ok, true, JSON.stringify(shape.errors));
      const start = await send(initial);
      assert.equal(start.status, 200, start.ok ? undefined : await start.text());
      const intake = await start.json() as components['schemas']['PublicationIntake'];
      assert.equal(intake.transfer, undefined);
      assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);
      const final = { ...initial, phase: 'finalize' as const, intakeId: intake.id };
      current = false;
      assert.equal((await send(final)).status, 422);
      assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);
      current = true;
      const publication = await send(final);
      assert.equal(publication.status, 200, publication.ok ? undefined : await publication.text());
      const release = await publication.json() as components['schemas']['Release'];
      assert.equal(release.pin.kind, 'source');
      assert.deepEqual(release.sourceMaterials, sourceMaterials);

      current = false;
      assert.equal((await send(initial)).status, 200);
      assert.deepEqual(await (await send(final)).json(), release);
      assert.equal(checked, 3, 'replaying the finalized approval does not read a moved tag');
      const acquisition = bindMarketplaceAcquisitionBridge(contract, { store }, secret, origin);
      const request = { releaseId: release.id, requestKey: randomUUID() };
      const redeemed = await acquisition.request(new Request(origin + acquisition.path, { method: 'POST', headers: {
        'Content-Type': 'application/json', 'Idempotency-Key': request.requestKey, authorization: 'Bearer ' + publisher.acquisitionProof(request),
      }, body: JSON.stringify({ releaseId: release.id }) }));
      assert.equal(redeemed.status, 200, redeemed.ok ? undefined : await redeemed.text());
      const receipt = await redeemed.json() as components['schemas']['Receipt'];
      assert.deepEqual(receipt.sourceMaterials, sourceMaterials);
      assert.deepEqual(receipt.pin, release.pin);
    });
}
