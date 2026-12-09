import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { MemoryStore } from '../src/memory-store.ts';
import { marketplacePlatformDescriptorDigest, type RetainedCatalogRelease } from '../src/marketplace-release.ts';
import { applyMigrations, dropSchema } from '../src/migrations.ts';
import { PostgresStore } from '../src/postgres-store.ts';

const db = process.env.PLATFOLIO_DB_URL;
for (const driver of ['memory', 'postgres'] as const) {
  test(`catalog recovery preserves visibility and the exact release across retries and rejects a different publisher or pin (${driver})`,
    { skip: driver === 'postgres' && !db }, async (t) => {
      const schema = 'catalog_recovery_' + randomUUID().replaceAll('-', '');
      const postgres = driver === 'postgres' ? { connectionString: db!, schema } : undefined;
      if (postgres) await applyMigrations(postgres);
      const store = postgres ? new PostgresStore(postgres) : new MemoryStore();
      const second = postgres ? new PostgresStore(postgres) : store;
      t.after(async () => {
        await Promise.all([store.close(), ...(second === store ? [] : [second.close()])]);
        if (postgres) await dropSchema(postgres.connectionString, schema);
      });
      const publisher = await store.createTeam({ name: 'catalog-publisher' });
      const other = await store.createTeam({ name: 'other-publisher' });
      assert.ok(publisher.ok && other.ok);
      const id = 'platform-retained';
      const image = `registry.fixture.test/releases/${id}/0.1.1/web:release@sha256:${'a'.repeat(64)}`;
      const publication: RetainedCatalogRelease = {
        platform: { id, publisherTeamId: publisher.value.id, slug: 'retained', title: 'Retained', variant: 'hosted-application' },
        descriptor: { platformId: id, version: '0.1.1', installer: 'compose-bundle@1', images: [image],
          bundle: { compose: 'services: {}', inventory: 'variables: []', offer: 'free',
            deployment: { configuration: 'platform: {}', services: { web: image } } } },
        summary: 'Reviewed publication', sourceCommit: 'a'.repeat(40),
      };
      assert.equal(await store.recoverMarketplaceCatalogRelease({ ...publication, platform: {
        ...publication.platform, publisherTeamId: 'absent',
      } }), 'not-found');
      assert.deepEqual(await store.readMarketplaceCatalogPublications(), []);

      // Across two writers, only one release becomes public and audited.
      const responses = await Promise.all([store, second].map((writer) => writer.recoverMarketplaceCatalogRelease(publication)));
      assert.deepEqual(responses.sort(), ['created', 'existing']);
      const [baseline] = await store.readMarketplaceCatalogPublications();
      assert.ok(baseline);
      assert.equal(baseline.visibility, 'published');
      assert.equal(baseline.delivery, 'hub_registry');
      assert.equal(baseline.platform.publisherTeamId, publisher.value.id);
      assert.equal(marketplacePlatformDescriptorDigest(baseline.descriptor), marketplacePlatformDescriptorDigest(publication.descriptor));
      assert.equal(await second.recoverMarketplaceCatalogRelease({ ...publication, platform: {
        ...publication.platform, publisherTeamId: other.value.id,
      } }), 'conflict');
      assert.equal(await second.recoverMarketplaceCatalogRelease({
        ...publication, descriptor: { ...publication.descriptor, images: [image.replace(/a{64}$/, 'b'.repeat(64))] },
      }), 'conflict');
      assert.deepEqual(await second.readMarketplaceCatalogPublications(), [baseline]);
      assert.equal((await second.recentAudit()).filter(({ action }) => action === 'marketplace.platform.recover-publication').length, 1);

      const unlistedId = 'platform-unlisted';
      const unlisted = { ...publication, platform: { ...publication.platform, id: unlistedId, slug: 'unlisted' },
        descriptor: { ...publication.descriptor, platformId: unlistedId }, visibility: 'unlisted' as const };
      assert.equal(await store.recoverMarketplaceCatalogRelease(unlisted), 'created');
      assert.equal(await second.recoverMarketplaceCatalogRelease({ ...unlisted, visibility: undefined }), 'existing');
      const retained = (await store.readMarketplaceCatalogPublications()).find(({ platform }) => platform.id === unlistedId);
      assert.equal(retained?.visibility, 'unlisted');
      assert.equal(retained?.descriptor.version, publication.descriptor.version);
    });
}
