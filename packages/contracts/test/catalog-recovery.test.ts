import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';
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

      if (postgres) {
        // Hold the new visibility uncommitted until the purchase reads the locked listing.
        const buyer = await store.createTeam({ name: 'visibility-racing-buyer' });
        assert.ok(buyer.ok);
        const spoke = randomUUID();
        const enrollment = randomUUID();
        const registryDigest = 'f'.repeat(64);
        assert.ok(await store.issueMarketplaceEnrollment(buyer.value.id, spoke, enrollment, '2099-01-01T00:00:00Z'));
        assert.ok(await store.redeemMarketplaceEnrollment(spoke, enrollment, registryDigest, new Date().toISOString()));
        const exact = { platformId: id, version: publication.descriptor.version,
          descriptorDigest: marketplacePlatformDescriptorDigest(publication.descriptor) };
        const pool = new Pool({ connectionString: postgres.connectionString });
        const connection = await pool.connect();
        let committed = false;
        let admission: ReturnType<typeof store.acquireMarketplacePlatformRelease> | undefined;
        try {
          await connection.query('BEGIN');
          await connection.query(`UPDATE "${schema}".marketplace_listing_metadata SET visibility = 'retired' WHERE platform_id = $1`, [id]);
          admission = store.acquireMarketplacePlatformRelease(spoke, registryDigest, exact);
          let waiting = false;
          for (let attempt = 0; attempt < 80 && !waiting; attempt++) {
            await connection.query('SELECT pg_stat_clear_snapshot()');
            const result = await connection.query(`SELECT 1 FROM pg_stat_activity
              WHERE pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND strpos(query, $1) > 0`, [schema]);
            waiting = result.rowCount === 1;
            if (!waiting) await delay(25);
          }
          assert.ok(waiting, 'fresh admission must wait for the listing change to commit');
          await connection.query('COMMIT');
          committed = true;
          assert.equal(await admission, undefined);
        } finally {
          if (!committed) await connection.query('ROLLBACK');
          connection.release();
          await admission;
          await pool.end();
        }
      }
    });
}
