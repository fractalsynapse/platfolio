import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createIdentityFixture, dropSchema, MarketplaceArtifactGrantSchema, marketplacePlatformDescriptorDigest, PostgresStore, signToken } from '@platfolio/contracts';
import type { components, operations } from '@platfolio/api-contract/product-types';
import { boot, configFromEnv } from '@platfolio/control-plane';
import { approvedArtifactNamespace, retainedPublicationInstaller } from '../../../packages/contracts/src/marketplace-publication.ts';
import { applyMigrations } from '../../../packages/contracts/src/migrations.ts';
import { marketplaceAcquisitionPath, marketplaceCredentialDigest, marketplaceEnrollmentPlacement, spokeMarketplaceEnrollment } from '@platfolio/workspaces/marketplace-enrollment';
import { parse, stringify } from 'yaml';
import { marketplaceBundleManifest } from '../../../packages/manifest/src/marketplace-bundle.ts';
import { productGateway } from '../src/product.ts';
import { stagingPlatformBrowsePath, stagingPlatformIntakePath } from '../src/staging-platform.ts';
import { fixtureOciAcquisition } from './fixtures/oci-acquisition.ts';

function fixtureRegistry(slug: string, version: string) {
  const registry = 'https://registry.fixture.test';
  const backend = 'https://registry-backend.fixture.test';
  const mediaType = 'application/vnd.oci.image.manifest.v1+json';
  const configType = 'application/vnd.oci.image.config.v1+json';
  const digest = (body: string) => 'sha256:' + createHash('sha256').update(body).digest('hex');
  const config = JSON.stringify({ architecture: 'amd64', os: 'linux', rootfs: { type: 'layers', diff_ids: [] } });
  const manifest = JSON.stringify({ schemaVersion: 2, mediaType,
    config: { mediaType: configType, digest: digest(config), size: Buffer.byteLength(config) }, layers: [] });
  const namespace = approvedArtifactNamespace(slug, version, [{ service: 'web', digest: digest(manifest) }]);
  const path = '/v2/' + namespace + '/web';
  const read = (url: URL, method?: string) => {
    const item = url.pathname === path + '/manifests/' + digest(manifest) ? { mediaType, body: manifest }
      : url.pathname === path + '/blobs/' + digest(config) ? { mediaType: configType, body: config } : undefined;
    return item ? new Response(method === 'HEAD' ? null : item.body, { headers: {
      'Content-Type': item.mediaType, 'Content-Length': String(Buffer.byteLength(item.body)),
    } }) : new Response(null, { status: 404 });
  };
  return { registry, backend, read, reference: new URL(registry).host + path.slice(3) + '@' + digest(manifest) };
}

const rehearsals = [
  { paid: false, existing: false, name: 'the assembled staging hub keeps a private platform in the normal acquisition flow for one spoke' },
  { paid: true, existing: false, name: 'the sandbox pilot admits only the approved buyer to its private paid release' },
  { paid: false, existing: true, name: 'a private staging update keeps its existing listing public and restricts the new release to one spoke' },
];
for (const { paid, existing, name } of rehearsals) test(name,
  { skip: !process.env.PLATFOLIO_DB_URL }, async t => {
    const database = process.env.PLATFOLIO_DB_URL!;
    const schema = 'preview_platform_' + randomUUID().replaceAll('-', '');
    await applyMigrations({ connectionString: database, schema });
    const store = new PostgresStore({ connectionString: database, schema });
    const previousSchema = process.env.PLATFOLIO_DB_SCHEMA;
    let stop: (() => Promise<void>) | undefined;
    t.after(async () => {
      try { await stop?.(); } finally {
        await store.close();
        await dropSchema(database, schema);
        if (previousSchema === undefined) delete process.env.PLATFOLIO_DB_SCHEMA;
        else process.env.PLATFOLIO_DB_SCHEMA = previousSchema;
      }
    });
    const identity = createIdentityFixture();
    const hub = 'https://preview.fixture.test';
    const secret = randomBytes(32).toString('base64url');
    const intakeKey = randomBytes(32).toString('base64url');
    const owner = await store.resolvePerson({ issuer: identity.issuer, subject: 'preview-owner' });
    assert.ok(owner.ok);
    const ownerId = owner.value.person.id;
    const team = await store.createTeam({ name: 'preview-team' });
    assert.ok(team.ok);
    const teamId = team.value.id;
    const seller = paid ? await store.createTeam({ name: 'preview-seller' }) : team;
    assert.ok(seller.ok);
    const sellerTeamId = seller.value.id;
    assert.ok((await store.putTeamMember({ teamId, personId: ownerId, role: 'owner' })).ok);
    if (paid) assert.ok((await store.putTeamMember({ teamId: sellerTeamId, personId: ownerId, role: 'owner' })).ok);

    async function enroll() {
      const spokeId = randomUUID();
      const intentId = randomUUID();
      const placement = { spokeId, intentId, hubTeamId: teamId, actorId: ownerId, hub };
      const proof = spokeMarketplaceEnrollment(marketplaceEnrollmentPlacement(secret, placement), hub);
      const enrollment = randomUUID();
      assert.ok(await store.issueMarketplaceEnrollment(teamId, spokeId, enrollment, '2099-01-01T00:00:00Z'));
      const credentialDigest = marketplaceCredentialDigest(proof.credential);
      assert.ok(await store.redeemMarketplaceEnrollment(spokeId, enrollment, credentialDigest, new Date().toISOString()));
      return { spokeId, proof, credentialDigest };
    }
    const allowed = await enroll();
    const sibling = await enroll();
    const version = '0.1.0';
    const slug = 'starter-web';
    const currentListing = existing ? await store.createMarketplacePlatform(sellerTeamId,
      { slug, title: 'Starter Web', variant: 'hosted-application' }) : undefined;
    if (currentListing) assert.ok(currentListing.ok);
    const platformId = currentListing?.value.id ?? 'platform-staging-fixture';
    const oci = fixtureRegistry(slug, version);
    const { acquisition } = fixtureOciAcquisition({ platformId, version, image: oci.reference });
    const { descriptorDigest: _, ...original } = acquisition.release;
    assert.ok(original.bundle);
    const source = parse(original.bundle.compose);
    const dependencies = [
      { id: 'database', capability: 'postgresql@1', modes: ['managed'], inputs: [{ service: 'web', input: 'PGHOST', output: 'host' }] },
      { id: 'identity', capability: 'oidc@1', modes: ['shared'], callbackPaths: ['/auth/callback'],
        inputs: [{ service: 'web', input: 'OIDC_ISSUER', output: 'issuer' }] },
      { id: 'storage', capability: 'storage@1', modes: ['shared'], inputs: [{ service: 'web', input: 'REPOSITORY_ID', output: 'repository' }] },
    ];
    source['x-platfolio'] = { dependencies };
    source.services.web.environment = { PGHOST: '${PGHOST}', OIDC_ISSUER: '${OIDC_ISSUER}', REPOSITORY_ID: '${REPOSITORY_ID}' };
    const descriptor = { ...original, installer: retainedPublicationInstaller, bundle: { ...original.bundle, compose: stringify(source),
      offer: paid ? 'maintenance' as const : 'free' as const } };
    const descriptorDigest = marketplacePlatformDescriptorDigest(descriptor);
    const release = {
      platform: { id: platformId, publisherTeamId: sellerTeamId, slug, title: 'Starter Web', variant: 'hosted-application' as const },
      descriptor, sourceCommit: 'a'.repeat(40), summary: 'Private staging candidate',
    };
    if (existing) {
      assert.equal(await store.recoverMarketplaceCatalogRelease({
        ...release, sourceCommit: 'b'.repeat(40), descriptor: { ...descriptor, version: '0.0.1' },
      }), 'created');
    }
    const approval = { buyerTeamId: teamId, sellerTeamId, offerId: randomUUID(), revision: 1, amountMinor: 50 };
    process.env.PLATFOLIO_DB_SCHEMA = schema;
    const env = {
      PLATFOLIO_INSTALLATION_ID: 'platfolio-hub', PLATFOLIO_DEPLOY_PROFILE: 'hub', PLATFOLIO_API_ORIGIN: hub, PLATFOLIO_SITE_ORIGIN: hub, PLATFOLIO_ALLOWED_ORIGINS: hub,
      PLATFOLIO_IDENTITY_ISSUER: identity.issuer, PLATFOLIO_IDENTITY_AUDIENCE: identity.audience,
      PLATFOLIO_IDENTITY_JWKS_URI: identity.issuer + '/certs', PLATFOLIO_HUB_BOOTSTRAP_KEY: secret,
      PLATFOLIO_STAGING_PLATFORM_CANDIDATE: JSON.stringify({ apiOrigin: hub, spokeId: allowed.spokeId, release,
        intakeKeyDigest: createHash('sha256').update(intakeKey).digest('hex') }),
      ...(paid ? { PLATFOLIO_STRIPE_MODE: 'sandbox', PLATFOLIO_STRIPE_ACCOUNT: 'acct_staging',
        PLATFOLIO_STRIPE_KEY: 'sk_test_fixture', PLATFOLIO_STRIPE_WEBHOOK_SECRET: 'whsec_fixture', PLATFOLIO_STRIPE_CHECKOUT: 'paused',
        PLATFOLIO_STRIPE_RELEASE_PILOT: JSON.stringify(approval), PLATFOLIO_DEVELOPMENT_SUBSCRIPTIONS: JSON.stringify({
          projectId: 'platfolio', pilot: { teamId, cutoverMonth: new Date().toISOString().slice(0, 7) },
          prices: [{ stripePriceId: 'price_fixture', unitQuantity: 1, plan: {
            id: 'pilot-priority-credit', title: 'Priority credits', currency: 'USD', amountMinor: 50, monthlyCredits: 1,
          } }],
        }) } : {}),
      HOST: '127.0.0.1', PORT: '0',
    };
    const config = configFromEnv(env);
    if (paid) config.support = { id: 'platfolio', title: 'Platfolio', role: 'hub', team: 'preview-team',
      intakeOrigin: hub, hubOrigin: hub, hubApiOrigin: hub, allowedOrigins: [hub], publisherDigest: 'a'.repeat(64) };
    config.artifacts = { origin: oci.registry, backend: oci.backend, key: secret,
      r2: { origin: 'https://' + 'a'.repeat(32) + '.r2.cloudflarestorage.com', bucket: 'private-preview-fixture' } };
    let imageAvailable = false;
    const request: typeof fetch = async (resource, init) => {
      const url = new URL(String(resource));
      if (url.origin === oci.backend) return imageAvailable ? oci.read(url, init?.method) : new Response(null, { status: 404 });
      assert.equal(url.href, identity.issuer + '/certs');
      return Response.json({ keys: [identity.jwk] });
    };
    const app = await boot(config, request, [productGateway(config, env, request)]);
    stop = () => app.stop();
    const local = 'http://127.0.0.1:' + app.address.port;
    const exactPath = '/api/v2/platforms/' + platformId;
    const body = JSON.stringify({ operation: 'getPlatform', path: { listingId: platformId }, query: {} });
    const bridge = { method: 'POST' as const, path: stagingPlatformBrowsePath, requestKey: randomUUID(), body };
    const browse = (proof: string) => fetch(local + bridge.path, { method: bridge.method, body,
      headers: { Authorization: 'Bearer ' + proof, 'Content-Type': 'application/json', 'Idempotency-Key': bridge.requestKey } });
    const intake = (method: string, credential: string) => fetch(local + stagingPlatformIntakePath,
      { method, headers: { Authorization: 'Bearer ' + credential } });
    assert.equal((await intake('POST', secret)).status, 404);
    assert.equal((await browse(allowed.proof.extensionProof(bridge))).status, 404);
    assert.equal((await intake('PUT', intakeKey)).status, 409);
    const upload = await intake('POST', intakeKey);
    assert.equal(upload.status, 200);
    assert.equal(upload.headers.get('Cache-Control'), 'no-store');
    assert.equal(MarketplaceArtifactGrantSchema.parse(await upload.json()).namespace, `releases/${platformId}/${version}`);
    imageAvailable = true;
    assert.equal((await intake('PUT', intakeKey)).status, 204);
    assert.equal((await fetch(local + exactPath)).status, existing ? 200 : 404);
    const publicCatalog = await (await fetch(local + '/api/v2/platforms')).json() as components['schemas']['ListingPage'];
    assert.equal(publicCatalog.items.length, existing ? 1 : 0);
    assert.equal((await fetch(local + '/api/v1/marketplace/platforms/' + platformId + '/releases')).status, 404);
    const privateRead = await browse(allowed.proof.extensionProof(bridge));
    assert.equal(privateRead.status, 200, await privateRead.clone().text());
    const { latestReleaseId: releaseId } = await privateRead.json() as components['schemas']['Listing'];
    assert.ok(releaseId);
    assert.match(releaseId, /^release-staging-/);
    assert.equal((await fetch(local + exactPath + '/releases/' + releaseId)).status, 404);
    if (existing) {
      const catalog = await store.readMarketplaceCatalogPublications();
      assert.deepEqual(catalog.map(({ descriptor }) => descriptor.version), ['0.0.1']);
      assert.notEqual(publicCatalog.items[0]?.latestReleaseId, releaseId);
    }
    assert.equal((await browse(sibling.proof.extensionProof(bridge))).status, 404);
    assert.equal((await browse(allowed.proof.extensionProof({ ...bridge, body: '{}' }))).status, 404);
    const auth = (subject: string) => ({
      Authorization: 'Bearer ' + signToken(identity, { subject, scope: 'platfolio.user' }),
    });
    assert.equal((await fetch(local + exactPath, { headers: auth('preview-owner') })).status, 200);
    assert.equal((await fetch(local + exactPath + '/releases/' + releaseId, { headers: auth('foreign-person') })).status, 404);
    const acquire = (proof: typeof allowed.proof) => {
      const requestKey = randomUUID();
      return fetch(local + marketplaceAcquisitionPath, { method: 'POST',
        headers: { Authorization: 'Bearer ' + proof.acquisitionProof({ releaseId, requestKey }),
          'Content-Type': 'application/json', 'Idempotency-Key': requestKey },
        body: JSON.stringify({ releaseId }) });
    };
    assert.equal((await acquire(sibling.proof)).status, 404);
    let paidReceiptId: string | undefined;
    if (paid) {
      const quotePath = '/api/v2/teams/' + teamId + '/offers/' + approval.offerId + '/quote';
      const quoted = await fetch(local + quotePath, { headers: auth('preview-owner') });
      assert.equal(quoted.status, 200);
      const quote = await quoted.json() as operations['quoteOffer']['responses'][200]['content']['application/json'];
      assert.equal(quote.initialReleaseId, releaseId);
      assert.equal(quote.price.amountMinor, approval.amountMinor);
      assert.equal(quote.eligibility, 'blocked');
      assert.equal((await fetch(local + quotePath, { headers: auth('foreign-person') })).status, 404);
      assert.equal((await fetch(local + quotePath.replace(teamId, sellerTeamId), { headers: auth('preview-owner') })).status, 404);
      const budgetPath = '/api/v2/teams/' + teamId + '/projects/platfolio/credits';
      const budget = await fetch(local + budgetPath, { headers: auth('preview-owner') });
      assert.equal(budget.status, 200);
      assert.equal((await budget.json() as { freeCredits: number }).freeCredits, 100);
      assert.equal((await fetch(local + budgetPath.replace(teamId, sellerTeamId), { headers: auth('preview-owner') })).status, 404);
      const creditQuote = await fetch(local + quotePath.replace(approval.offerId, 'development-platfolio') + '?paidCreditQuantity=50',
        { headers: auth('preview-owner') });
      assert.equal(creditQuote.status, 200);
      const credits = await creditQuote.json() as operations['quoteOffer']['responses'][200]['content']['application/json'];
      assert.equal(credits.price.amountMinor, 2500);
      assert.equal(credits.eligibility, 'blocked');
      assert.equal((await fetch(local + exactPath + '/offers')).status, 404);
      assert.deepEqual(await store.listMarketplaceOffers(platformId), []);
      assert.equal((await acquire(allowed.proof)).status, 409);

      const input = { offerId: approval.offerId, requestId: randomUUID(), revision: 1, purpose: 'purchase' as const,
        expectedTerms: { price: { amountMinor: approval.amountMinor, currency: 'USD' },
          release: { platformId, version, descriptorDigest } } };
      assert.equal((await store.beginMarketplaceCheckout(teamId, input, ownerId)).ok, false);
      assert.equal((await store.beginMarketplaceCheckoutWithSeller(sellerTeamId, input, ownerId, 'fixture:hub', undefined, approval)).ok, false);
      const scoped = await store.beginMarketplaceCheckoutWithSeller(teamId, input, ownerId, 'fixture:hub', undefined, approval);
      assert.ok(scoped.ok && scoped.value.state === 'order');
      assert.equal(scoped.value.order.payment, 'awaiting-payment');
      const { id: orderId } = scoped.value.order;
      const sessionRef = 'session-' + orderId;
      assert.ok((await store.recordMarketplaceCheckoutSession(teamId, orderId, sessionRef)).ok);
      assert.ok((await store.recordMarketplacePayment(teamId, orderId, { orderId, sessionRef, status: 'paid',
        amountMinor: approval.amountMinor, currency: 'USD', paidAt: new Date().toISOString(), paymentRef: 'payment-' + orderId })).ok);
      const settled = await store.fulfillMarketplaceOrder(teamId, orderId);
      assert.ok(settled.ok && settled.value.fulfillment.state === 'fulfilled');
      paidReceiptId = settled.value.fulfillment.receipt?.id;
      assert.ok(paidReceiptId);
    }
    const acquired = await acquire(allowed.proof);
    assert.equal(acquired.status, 200);
    const receipt = await acquired.json() as components['schemas']['Receipt'];
    if (paid) assert.equal(receipt.id, paidReceiptId);
    assert.equal(receipt.pin.digest, 'sha256:' + marketplacePlatformDescriptorDigest(descriptor));
    assert.deepEqual(await (await acquire(allowed.proof)).json(), receipt);
    assert.equal(await store.findMarketplaceAcquisition(sibling.spokeId, sibling.credentialDigest, receipt.id), undefined);
    const selection = { platformId, version, descriptorDigest };
    assert.equal(await store.hasMarketplaceAcquisition(sibling.spokeId, sibling.credentialDigest, selection), false);
    assert.equal(await store.hasMarketplaceAcquisition(allowed.spokeId, allowed.credentialDigest, selection), true);
    assert.equal(await store.acquireMarketplacePlatformRelease(sibling.spokeId, sibling.credentialDigest, selection), undefined);

    const installedArtifact = await fetch(local + '/api/v1/marketplace/installations/' + allowed.spokeId + '/receipt-artifacts', {
      method: 'POST', headers: { Authorization: 'Bearer ' + allowed.proof.credential, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: receipt.id }),
    });
    assert.equal(installedArtifact.status, 200);
    const artifact = await installedArtifact.json() as { release: { bundle: typeof descriptor.bundle } };
    assert.deepEqual(artifact.release.bundle, descriptor.bundle);
    const installPlan = marketplaceBundleManifest(artifact.release.bundle, descriptor.images, 'hosted-application', version, true);
    assert.deepEqual(installPlan.dependencies, dependencies);
    const pull = ({ spokeId, proof }: typeof allowed) => fetch(local + '/api/v1/marketplace/installations/' + spokeId + '/pulls', {
      method: 'POST', headers: { Authorization: 'Bearer ' + proof.credential, 'Content-Type': 'application/json' },
      body: JSON.stringify(selection),
    });
    assert.equal((await pull(allowed)).status, 200);
    assert.equal((await pull(sibling)).status, 404);
    assert.ok(await store.disconnectMarketplaceInstallation(teamId, allowed.spokeId));
    assert.equal((await browse(allowed.proof.extensionProof(bridge))).status, 404);
  });
