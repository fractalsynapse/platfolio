import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { Pool } from 'pg';
import { marketplacePlatformDescriptorDigest } from '../src/marketplace-release.ts';
import type { MarketplaceReleasePin } from '../src/marketplace-release-update.ts';
import { PostgresStore } from '../src/postgres-store.ts';
import { applyMigrations, dropSchema } from '../src/migrations.ts';
import { runStoreConformance, type StoreReport } from '../src/store-conformance.ts';
import { samplePlan } from '../src/conformance.ts';

/**
 * The same suite the memory double passes, against a real database.
 *
 * This is what makes `Store` a seam rather than a rename of the Postgres code path: if the interface had been
 * written around one implementation -- transactions, row ids, a `RETURNING` clause -- the double would not
 * satisfy it and this file would not exist.
 *
 * Gated on PLATFOLIO_DB_URL, and it reports that honestly rather than pretending to have run. CI supplies a
 * postgres service; a developer without one sees "skipped", which is the correct thing for it to say.
 */
const url = process.env.PLATFOLIO_DB_URL ?? '';
// Captured as a definite string so the skip guard is the only place emptiness is reasoned about; inside a
// skipped test Node still typechecks the body, and `string | undefined` reaching SQL is how a driver ends up
// connecting to "undefined".
const dbUrl: string = url;
const summarize = (report: StoreReport): string => report.results.filter((r) => r.status !== 'pass').map((r) => `  - ${r.name}: ${r.status} -- ${r.detail}`).join('\n') || '  (none)';

test('Postgres serializes provider execution across control-plane processes', { skip: !url }, async (t) => {
  const schema = `release_lock_${Date.now().toString(36)}`;
  const first = new PostgresStore({ connectionString: dbUrl, schema, pool: { maxConnections: 1 } });
  const second = new PostgresStore({ connectionString: dbUrl, schema, pool: { maxConnections: 1 } });
  t.after(() => Promise.all([first.close(), second.close()]));
  let ready: () => void = () => {};
  let finish: () => void = () => {};
  const started = new Promise<void>((resolve) => { ready = resolve; });
  const wait = new Promise<void>((resolve) => { finish = resolve; });
  const running = first.withMarketplaceReleaseExecution('same-install', async () => { ready(); await wait; return 'finished'; });
  await started;
  try {
    assert.equal(await second.withMarketplaceReleaseExecution('same-install', async () => assert.fail('shared lock bypassed')), undefined);
    assert.equal(await second.withMarketplaceReleaseExecution('other-install', async () => 'independent'), 'independent');
  } finally { finish(); }
  assert.equal(await running, 'finished');
  assert.equal(await second.withMarketplaceReleaseExecution('same-install', async () => 'reconciled'), 'reconciled');
});

test('commerce pilot migration preserves orders and shares one reservation across processes', { skip: !url }, async t => {
  const schema = `pilot_${Date.now().toString(36)}`;
  const previous = await mkdtemp(join(tmpdir(), 'platfolio-before-pilot-'));
  const dir = resolve(import.meta.dirname, '../../../db/migrations');
  const first = new PostgresStore({ connectionString: dbUrl, schema });
  const second = new PostgresStore({ connectionString: dbUrl, schema });
  t.after(async () => {
    await Promise.all([first.close(), second.close()]);
    await dropSchema(dbUrl, schema);
    await rm(previous, { recursive: true, force: true });
  });
  const files = (await readdir(dir)).filter(file => /^\d+_.*\.sql$/.test(file) && Number(file.slice(0, 3)) < 44);
  await Promise.all(files.map(file => copyFile(join(dir, file), join(previous, file))));
  assert.equal((await applyMigrations({ connectionString: dbUrl, schema, dir: previous })).at.at(-1), 43);
  const seller = await first.createTeam({ name: 'pilot-seller' });
  const buyer = await first.createTeam({ name: 'pilot-buyer' });
  const other = await first.createTeam({ name: 'pilot-other' });
  assert.ok(seller.ok && buyer.ok && other.ok);
  const offerId = randomUUID();
  assert.ok((await first.saveMarketplaceOfferRevision({ id: offerId, sellerTeamId: seller.value.id, revision: 1,
    offer: { kind: 'service', service: 'development-participation', projectId: 'platfolio', title: 'Development',
      available: true, monthlyPriorityCredits: 1, price: { amountMinor: 100, currency: 'USD' } } }, 'fixture')).ok);
  const scope = 'fixture:pilot';
  const orders = await Promise.all([buyer.value, other.value].map(async ({ id }) => {
    const started = await first.beginMarketplaceCheckout(id, { requestId: randomUUID(), offerId, revision: 1, purpose: 'purchase' }, 'fixture', scope);
    assert.ok(started.ok && started.value.state === 'order');
    return started.value.order;
  }));
  assert.deepEqual((await applyMigrations({ connectionString: dbUrl, schema })).applied.map(({ version }) => version), [44]);
  const [one, two] = orders;
  assert.ok(one && two);
  const stores = [first, second] as const;
  const reserved = await Promise.all(orders.map((order, index) => stores[index]!.reserveMarketplacePilotOrder(scope, order.id)));
  assert.equal(reserved.filter(Boolean).length, 1);
  for (const [index, order] of orders.entries()) {
    assert.deepEqual(await second.getMarketplaceOrder(order.buyerTeamId, order.id), { order, providerScope: scope });
    assert.equal(await second.reserveMarketplacePilotOrder(scope, order.id), reserved[index]);
  }
});

test('the release-update migration preserves a pre-Phase 3 OCI receipt and applied plan', { skip: !url }, async (t) => {
  const schema = `release_updates_${Date.now().toString(36)}`;
  const before030 = await mkdtemp(join(tmpdir(), 'platfolio-before-release-updates-'));
  const dir = resolve(import.meta.dirname, '../../../db/migrations');
  const store = new PostgresStore({ connectionString: dbUrl, schema });
  t.after(async () => {
    await store.close();
    await dropSchema(dbUrl, schema);
    await rm(before030, { recursive: true, force: true });
  });
  const earlier = (await readdir(dir)).filter((file) => /^\d+_.*\.sql$/.test(file) && Number(file.slice(0, 3)) < 30);
  await Promise.all(earlier.map((file) => copyFile(join(dir, file), join(before030, file))));
  assert.equal((await applyMigrations({ connectionString: dbUrl, schema, dir: before030 })).at.at(-1), 29);
  const team = await store.createTeam({ name: 'existing-buyer' });
  assert.ok(team.ok);
  const instanceId = 'inst-existing-bundle';
  const plan = samplePlan({ instanceId, teamId: team.value.id, provider: 'railway', planHash: 'a'.repeat(64) });
  const descriptor = {
    platformId: 'fixture.portal', version: '1.4.0', installer: 'compose-bundle@1',
    images: [`ghcr.io/acme/api:1.4.0@sha256:${'a'.repeat(64)}`],
    bundle: { compose: 'services: {}', inventory: 'variables: []', offer: 'free' as const },
  };
  const now = new Date().toISOString();
  const receipt = { id: 'existing-receipt', teamId: 'hub-buyer', acquiredAt: now, variant: 'hosted-application' as const,
    release: { ...descriptor, descriptorDigest: marketplacePlatformDescriptorDigest(descriptor) } };
  assert.ok((await store.recordMarketplaceInstall({
    id: instanceId, teamId: team.value.id, name: 'portal', template: descriptor.platformId, provider: plan.provider,
    state: 'pending', desiredPlanHash: plan.planHash, createdAt: now, updatedAt: now,
  }, { receipt, plan })).ok);
  assert.ok((await store.setInstanceEnvironment({ instanceId, environment: 'staging', state: 'live', appliedPlanHash: plan.planHash })).ok);
  const before = await Promise.all([store.getMarketplaceInstall(team.value.id, 'portal'), store.getPlan(instanceId),
    store.getInstanceEnvironment(instanceId, 'staging')]);
  const upgraded = await applyMigrations({ connectionString: dbUrl, schema });
  assert.deepEqual(upgraded.applied.map(({ version }) => version), [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44]);
  assert.deepEqual(await Promise.all([store.getMarketplaceInstall(team.value.id, 'portal'), store.getPlan(instanceId),
    store.getInstanceEnvironment(instanceId, 'staging')]), before);
  assert.equal(await store.getMarketplaceReleasePin(instanceId, 'staging'), undefined, 'migration cannot invent provider evidence');
});

test('the commerce migrations preserve existing free and maintenance acquisitions and a verified private release pin', { skip: !url }, async (t) => {
  const schema = `offers_${Date.now().toString(36)}`;
  const earlier = await mkdtemp(join(tmpdir(), 'platfolio-before-offers-'));
  const dir = resolve(import.meta.dirname, '../../../db/migrations');
  const store = new PostgresStore({ connectionString: dbUrl, schema });
  const legacy = new Pool({ connectionString: dbUrl });
  t.after(async () => {
    await legacy.end();
    await store.close();
    await dropSchema(dbUrl, schema);
    await rm(earlier, { recursive: true, force: true });
  });
  const files = (await readdir(dir)).filter((file) => /^\d+_.*\.sql$/.test(file) && Number(file.slice(0, 3)) < 33);
  await Promise.all(files.map((file) => copyFile(join(dir, file), join(earlier, file))));
  assert.equal((await applyMigrations({ connectionString: dbUrl, schema, dir: earlier })).at.at(-1), 32);

  const seller = await store.createTeam({ name: 'offers-seller' });
  const buyer = await store.createTeam({ name: 'offers-buyer' });
  const owner = await store.resolvePerson({ issuer: 'https://fixture.example.test', subject: 'owner' });
  assert.ok(seller.ok && buyer.ok && owner.ok);
  const platform = await store.createMarketplacePlatform(seller.value.id, { slug: 'portal', title: 'Portal', variant: 'hosted-application' });
  assert.ok(platform.ok);
  const platformId = platform.value.id;
  const sellerId = seller.value.id;
  const buyerId = buyer.value.id;
  const installationId = randomUUID();
  const registryDigest = '2'.repeat(64);
  const now = new Date().toISOString();
  assert.ok(await store.issueMarketplaceEnrollment(buyer.value.id, installationId, '1'.repeat(64), '2099-01-01T00:00:00Z'));
  assert.ok(await store.redeemMarketplaceEnrollment(installationId, '1'.repeat(64), registryDigest, now));
  assert.ok(await store.setMarketplaceMaintenance(seller.value.id, platform.value.id, buyer.value.id, '2099-01-01T00:00:00Z'));
  async function publish(offer: 'free' | 'maintenance', version: string, imageDigest: string) {
    const descriptor = { platformId, version, installer: 'compose-bundle@1',
      images: [`registry.example.test/portal@sha256:${imageDigest}`], bundle: { compose: 'services: {}', inventory: 'variables: []', offer } };
    assert.equal(await store.publishMarketplacePlatformRelease(sellerId, descriptor), 'created');
    const release = { platformId, version, descriptorDigest: marketplacePlatformDescriptorDigest(descriptor) };
    const requiresMaintenance = offer === 'maintenance';
    // Seed the existing receipt schema before the new hub's acquisition path can see purchased benefits.
    const acquired = { id: randomUUID(), teamId: buyerId, acquiredAt: now };
    await legacy.query(`INSERT INTO "${schema}".marketplace_platform_acquisitions
      (team_id, platform_id, version, descriptor_digest, id, acquired_at) VALUES ($1, $2, $3, $4, $5, $6)`,
    [acquired.teamId, platformId, version, release.descriptorDigest, acquired.id, now]);
    return { release, acquired, requiresMaintenance, receipt: { ...acquired, variant: 'hosted-application' as const, release: { ...descriptor, ...release } } };
  }
  const free = await publish('free', '0.1.0', 'a'.repeat(64));
  const maintained = await publish('maintenance', '0.1.1', 'b'.repeat(64));
  assert.ok(await store.setMarketplaceMaintenance(seller.value.id, platform.value.id, buyer.value.id, '2000-01-01T00:00:00Z'));
  const instanceId = 'inst-offer-upgrade';
  const plan = samplePlan({ instanceId, teamId: buyer.value.id, provider: 'railway', planHash: 'e'.repeat(64) });
  assert.ok((await store.recordMarketplaceInstall({ id: instanceId, teamId: buyer.value.id, name: 'portal', template: platform.value.id,
    provider: plan.provider, state: 'pending', desiredPlanHash: plan.planHash, createdAt: now, updatedAt: now }, { receipt: free.receipt, plan })).ok);
  const stagingPin: MarketplaceReleasePin = { environment: 'staging', release: free.release, receiptId: free.receipt.id,
    planHash: plan.planHash, projectId: 'local-project', verifiedAt: now,
    services: [{ name: 'api', digest: 'sha256:' + 'a'.repeat(64), deploymentId: 'original-deploy' }] };
  const operationId = randomUUID();
  const digest = 'sha256:' + 'b'.repeat(64);
  const nextPlan = { ...plan, planHash: 'f'.repeat(64), environments: plan.environments.map((environment) =>
    ({ ...environment, services: environment.services.map((service) => ({ ...service, digest })) })) };
  assert.ok((await store.recordMarketplaceReleaseUpdate({ previous: stagingPin, idempotencyKey: randomUUID(), requestHash: '1'.repeat(64),
    candidate: { plan: nextPlan, receipt: maintained.receipt }, operation: { id: operationId, instanceId, environment: 'staging', action: 'stage',
      state: 'recorded', requestedBy: owner.value.person.id, requestedAt: now, release: maintained.release, receiptId: maintained.receipt.id } })).ok);
  const activePin = { ...stagingPin, release: maintained.release, receiptId: maintained.receipt.id, planHash: nextPlan.planHash,
    services: [{ name: 'api', digest, deploymentId: 'active-deploy' }] };
  assert.ok((await store.verifyMarketplaceReleaseUpdate(instanceId, operationId, activePin)).ok);
  const original = await store.getMarketplaceInstall(buyer.value.id, 'portal');
  const releasePin = await store.getMarketplaceReleasePin(instanceId, 'staging');
  const published = await store.getMarketplacePublisherRelease(sellerId, platformId, maintained.release.version);
  assert.deepEqual(original?.receipt, free.receipt);
  assert.deepEqual(releasePin, activePin);
  assert.ok(published);
  assert.equal(marketplacePlatformDescriptorDigest(published), maintained.release.descriptorDigest);

  assert.deepEqual((await applyMigrations({ connectionString: dbUrl, schema })).applied.map(({ version }) => version), [33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44]);
  assert.deepEqual(await store.listMarketplaceOffers(platform.value.id), []);
  const newOffer = { id: randomUUID(), sellerTeamId: seller.value.id, revision: 1,
    offer: { kind: 'release', release: maintained.release, title: 'Portal maintenance', maintenanceDays: 30, available: true,
      price: { amountMinor: 1000, currency: 'USD' } } } as const;
  assert.ok((await store.saveMarketplaceOfferRevision(newOffer, owner.value.person.id)).ok);
  assert.deepEqual(await store.listMarketplaceOffers(platform.value.id), [newOffer]);
  assert.deepEqual(await store.getMarketplaceInstall(buyer.value.id, 'portal'), original);
  assert.deepEqual(await store.getMarketplaceReleasePin(instanceId, 'staging'), releasePin);
  assert.deepEqual(await store.getMarketplacePublisherRelease(sellerId, platformId, maintained.release.version), published);
  assert.equal(await store.getMarketplacePublisherRelease(buyer.value.id, platformId, maintained.release.version), undefined);
  const newer = { ...published, version: '0.1.2' };
  assert.equal(await store.publishMarketplacePlatformRelease(sellerId, newer), 'created');
  const newerRelease = { platformId, version: newer.version, descriptorDigest: marketplacePlatformDescriptorDigest(newer) };
  assert.equal(await store.acquireMarketplacePlatformRelease(installationId, registryDigest, newerRelease, true), undefined);
  const checkout = { requestId: randomUUID(), offerId: newOffer.id, revision: 1, purpose: 'purchase' as const };
  assert.deepEqual(await store.beginMarketplaceCheckout(buyerId, checkout, owner.value.person.id),
    { ok: true, value: { state: 'acquired', receipt: maintained.acquired } });
  const renewal = { ...checkout, requestId: randomUUID(), purpose: 'renew-maintenance' as const };
  const started = await store.beginMarketplaceCheckout(buyerId, renewal, owner.value.person.id);
  assert.ok(started.ok && started.value.state === 'order');
  const orderId = started.value.order.id;
  const secondProcess = new PostgresStore({ connectionString: dbUrl, schema });
  try {
    assert.deepEqual(await secondProcess.beginMarketplaceCheckout(buyerId, renewal, owner.value.person.id), started);
    const sessionRef = 'session-' + orderId;
    assert.ok((await secondProcess.recordMarketplaceCheckoutSession(buyerId, orderId, sessionRef)).ok);
    assert.ok((await secondProcess.recordMarketplacePayment(buyerId, orderId, { orderId, sessionRef, status: 'paid', paidAt: now,
      paymentRef: 'payment-' + orderId, amountMinor: 1000, currency: 'USD' })).ok);
    const fulfilled = await secondProcess.fulfillMarketplaceOrder(buyerId, orderId);
    assert.ok(fulfilled.ok && fulfilled.value.fulfillment.state === 'fulfilled');
    assert.deepEqual(fulfilled.value.fulfillment.receipt, maintained.acquired);
  } finally {
    await secondProcess.close();
  }
  assert.deepEqual(await store.getMarketplaceInstall(buyerId, 'portal'), original);
  assert.deepEqual(await store.getMarketplaceReleasePin(instanceId, 'staging'), releasePin);
  for (const { release, acquired, requiresMaintenance } of [free, maintained]) {
    assert.ok(await store.hasMarketplaceAcquisition(installationId, registryDigest, release));
    assert.deepEqual(await store.acquireMarketplacePlatformRelease(installationId, registryDigest, release, requiresMaintenance), acquired);
  }
  const wrongDigest = { ...maintained.release, descriptorDigest: 'c'.repeat(64) };
  assert.equal(await store.hasMarketplaceAcquisition(installationId, registryDigest, wrongDigest), false);
  assert.equal(await store.acquireMarketplacePlatformRelease(installationId, registryDigest, wrongDigest, true), undefined);
  assert.ok(await store.acquireMarketplacePlatformRelease(installationId, registryDigest, newerRelease, true));
});

test('the Postgres Store satisfies the same conformance suite as the double', { skip: url ? false : 'PLATFOLIO_DB_URL is not set -- run docker compose up -d postgres && pnpm run db:migrate' }, async () => {
  // A scratch schema, migrated from the same files production uses, torn down afterwards. Conformance asserts
  // counts and ordering, so it must not share a schema with a previous run or with the app.
  const schema = `conform_${Date.now().toString(36)}`;
  const store = () => new PostgresStore({ connectionString: dbUrl, schema });
  const migrations = await applyMigrations({ connectionString: dbUrl, schema });
  assert.ok(migrations.at.length >= 1, 'the suite is meaningless against an unmigrated schema');

  const report = await runStoreConformance(store);
  await dropSchema(dbUrl, schema);
  assert.equal(report.driver, 'postgres');
  assert.equal(report.ok, true, `postgres conformance:\n${summarize(report)}`);
  assert.ok(report.passed >= 16, `expected the full case list, got ${String(report.passed)} of ${String(report.results.length)}`);
});

test('a closed Postgres store stops reporting healthy', { skip: url ? false : 'no PLATFOLIO_DB_URL' }, async () => {
  const store = new PostgresStore({ connectionString: dbUrl });
  assert.equal(await store.ping(), true, 'ping must confirm the migrations ledger, not just a socket');
  await store.close();
  assert.equal(await store.ping(), false);
  assert.equal(store.describe().schemaReady, false, 'describe() must not keep claiming readiness after close()');
});

test('readiness distinguishes an unreachable database from a half-migrated schema', { skip: url ? false : 'no PLATFOLIO_DB_URL' }, async () => {
  const bad = new PostgresStore({ connectionString: `${dbUrl.replace(/\/.*$/, '')}/does_not_exist` });
  assert.equal(await bad.ping(), false, 'a missing database must not read as ready');
  await bad.close();
});

test('the platform catalog migration leaves existing release pins and legacy publication intact', { skip: url ? false : 'no PLATFOLIO_DB_URL' }, async (context) => {
  const schema = `catalog_${Date.now().toString(36)}`;
  const before024 = await mkdtemp(join(tmpdir(), 'platfolio-before-platforms-'));
  const migrationDir = resolve(import.meta.dirname, '../../../db/migrations');
  const store = new PostgresStore({ connectionString: dbUrl, schema });
  context.after(async () => {
    await store.close();
    await dropSchema(dbUrl, schema);
    await rm(before024, { recursive: true, force: true });
  });
  const oldFiles = (await readdir(migrationDir)).filter((file) => /^\d+_.*\.sql$/.test(file) && Number(file.slice(0, 3)) <= 23);
  await Promise.all(oldFiles.map((file) => copyFile(join(migrationDir, file), join(before024, file))));
  assert.equal((await applyMigrations({ connectionString: dbUrl, schema, dir: before024 })).at.at(-1), 23);

  const identity = { template: 'shared-identity', version: '1.2.3', revision: 'a'.repeat(40),
    installer: 'shared-identity@1', image: `keycloak/keycloak:1.2.3@sha256:${'b'.repeat(64)}` } as const;
  assert.equal(await store.publishMarketplaceRelease(identity), 'created');
  assert.deepEqual(await store.listMarketplaceReleases(), [identity]);

  const upgraded = await applyMigrations({ connectionString: dbUrl, schema });
  assert.ok(upgraded.applied.some(({ version }) => version === 24));
  assert.deepEqual(await store.listMarketplaceReleases(), [identity]);
  assert.deepEqual(await store.listMarketplacePlatformAliases(), [
    { id: 'platfolio.shared-identity', variant: 'shared-service', legacyTemplate: 'shared-identity' },
    { id: 'platfolio.starter-web', variant: 'starter-template', legacyTemplate: 'starter-web' },
    { id: 'platfolio.starter-worker', variant: 'starter-template', legacyTemplate: 'starter-worker' },
  ]);
  const next = { ...identity, version: '1.2.4', revision: 'c'.repeat(40) };
  assert.equal(await store.publishMarketplaceRelease(next), 'created');
  assert.equal(await store.publishMarketplaceRelease(identity), 'existing');
  assert.equal(await store.publishMarketplaceRelease({ ...identity, revision: next.revision }), 'conflict');
  assert.deepEqual((await store.listMarketplaceReleases()).sort((a, b) => a.version.localeCompare(b.version)), [identity, next]);
});

test('Postgres scopes publishing and atomically records one acquisition per team and release', { skip: url ? false : 'no PLATFOLIO_DB_URL' }, async (context) => {
  const schema = `acquisitions_${Date.now().toString(36)}`;
  const store = new PostgresStore({ connectionString: dbUrl, schema });
  context.after(async () => {
    await store.close();
    await dropSchema(dbUrl, schema);
  });
  await applyMigrations({ connectionString: dbUrl, schema });
  const seller = await store.createTeam({ name: 'publisher' });
  const buyer = await store.createTeam({ name: 'buyer' });
  assert.ok(seller.ok && buyer.ok);
  const platformInput = { slug: 'private-portal', title: 'Private portal', variant: 'hosted-application' } as const;
  const platform = await store.createMarketplacePlatform(seller.value.id, platformInput);
  assert.ok(platform.ok);
  assert.equal((await store.createMarketplacePlatform(seller.value.id, platformInput)).ok, false);
  assert.equal((await store.createMarketplacePlatform(buyer.value.id, platformInput)).ok, true);
  assert.equal(await store.getMarketplacePublisherPlatform(buyer.value.id, platform.value.id), undefined);
  assert.deepEqual(await store.listMarketplacePublishedPlatformReleases(), []);

  const descriptor = {
    platformId: platform.value.id, version: '1.0.0', installer: 'compose-image@1',
    source: { repo: 'platfolio-fixtures/portal', revision: 'a'.repeat(40) },
    images: [`registry.example.test/portal@sha256:${'b'.repeat(64)}`],
  };
  assert.equal(await store.publishMarketplacePlatformRelease(buyer.value.id, descriptor), 'not-found');
  const publications = await Promise.all([1, 2].map(() => store.publishMarketplacePlatformRelease(seller.value.id, descriptor)));
  assert.deepEqual(publications.sort(), ['created', 'existing']);
  const changed = { ...descriptor, source: { ...descriptor.source, revision: 'c'.repeat(40) } };
  assert.equal(await store.publishMarketplacePlatformRelease(seller.value.id, changed), 'conflict');
  assert.deepEqual(await store.listMarketplacePublishedPlatformReleases(), [{ platform: platform.value, descriptor }]);

  const id = '8d870c59-45c0-4c26-9e4a-e57a7fdf6971';
  const expiry = '2026-11-28T00:00:00Z';
  const code = '1'.repeat(64);
  const grant = '2'.repeat(64);
  assert.equal(await store.issueMarketplaceEnrollment(buyer.value.id, id, code, expiry), true);
  const claim = { platformId: descriptor.platformId, version: descriptor.version, descriptorDigest: marketplacePlatformDescriptorDigest(descriptor) };
  assert.equal(await store.acquireMarketplacePlatformRelease(id, grant, claim), undefined);
  assert.equal(await store.redeemMarketplaceEnrollment(id, code, grant, '2026-11-27T00:00:00Z'), true);
  const [first, second] = await Promise.all([1, 2].map(() => store.acquireMarketplacePlatformRelease(id, grant, claim)));
  assert.equal(first?.teamId, buyer.value.id);
  assert.deepEqual(first, second);
  assert.equal(await store.acquireMarketplacePlatformRelease(id, code, claim), undefined);
  assert.equal(await store.acquireMarketplacePlatformRelease(id, grant, { ...claim, descriptorDigest: 'c'.repeat(64) }), undefined);
  assert.equal(await store.disconnectMarketplaceInstallation(buyer.value.id, id), true);
  assert.equal(await store.acquireMarketplacePlatformRelease(id, grant, claim), undefined);
});
