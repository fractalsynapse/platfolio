import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { marketplacePlatformDescriptorDigest } from '../src/marketplace-release.ts';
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
  assert.deepEqual(upgraded.applied.map(({ version }) => version), [30, 31, 32]);
  assert.deepEqual(await Promise.all([store.getMarketplaceInstall(team.value.id, 'portal'), store.getPlan(instanceId),
    store.getInstanceEnvironment(instanceId, 'staging')]), before);
  assert.equal(await store.getMarketplaceReleasePin(instanceId, 'staging'), undefined, 'migration cannot invent provider evidence');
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
