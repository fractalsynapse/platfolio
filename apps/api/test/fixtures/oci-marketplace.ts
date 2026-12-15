import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import type { MarketplaceCatalogPublication } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import { createArtifactGateway } from '../../../../packages/deployments/src/artifacts/artifact-gateway.ts';
import { artifactNamespace } from '../../../../packages/deployments/src/artifacts/marketplace-artifacts.ts';
import { copyImage } from '../../../../packages/deployments/src/artifacts/artifact-transfer.ts';
import { fixtureOciAcquisition } from './oci-acquisition.ts';

export function fixtureMarketplaceOci(origin: string, backend: string) {
  const config = { origin, backend, key: randomBytes(32).toString('hex') };
  const gateway = createArtifactGateway(config);
  const start = () => new Promise<void>((done, reject) => {
    gateway.once('error', reject);
    gateway.listen(Number(new URL(origin).port), '127.0.0.1', () => {
      gateway.off('error', reject);
      done();
    });
  });
  const stop = () => new Promise<void>((done) => {
    if (!gateway.listening) return done();
    gateway.close(() => done());
    gateway.closeAllConnections();
  });
  return {
    config,
    start, stop,
    async online(value: boolean) {
      if (value !== gateway.listening) await (value ? start() : stop());
    },
    async publish(store: KernelContext['store'], publisherTeamId: string) {
      const platform = await store.createMarketplacePlatform(publisherTeamId, {
        slug: 'fixture-oci-starter-web', title: 'Starter Web OCI', variant: 'hosted-application',
      });
      assert.ok(platform.ok);
      const records: MarketplaceCatalogPublication[] = [];
      async function publishVersion(version: string, platform: typeof records[number]['platform'],
        recovery: Parameters<typeof fixtureOciAcquisition>[0] = { recovery: true }) {
        const repository = artifactNamespace(platform.id, version) + '/web';
        const configType = 'application/vnd.oci.image.config.v1+json';
        const imageType = 'application/vnd.oci.image.manifest.v1+json';
        const json = (body: object) => Buffer.from(JSON.stringify(body));
        const digest = (body: Buffer) => 'sha256:' + createHash('sha256').update(body).digest('hex');
        const blob = json({ architecture: 'amd64', os: 'linux', rootfs: { type: 'layers', diff_ids: [] },
          config: { Labels: { 'org.opencontainers.image.version': version } } });
        const manifest = json({ schemaVersion: 2, mediaType: imageType,
          config: { mediaType: configType, digest: digest(blob), size: blob.length }, layers: [] });
        const pin = { repo: repository, tag: 'release', digest: digest(manifest) };
        const path = '/v2/' + repository;
        const objects = new Map([
          [path + '/blobs/' + digest(blob), { bytes: blob, mediaType: configType }],
          [path + '/manifests/' + pin.digest, { bytes: manifest, mediaType: imageType }],
        ]);
        await copyImage({ origin }, { origin: backend }, pin, pin, async (request) => {
          const item = objects.get(new URL(String(request)).pathname);
          return item ? new Response(new Uint8Array(item.bytes), { headers: {
            'Content-Type': item.mediaType, 'Content-Length': String(item.bytes.length),
          } }) : new Response(null, { status: 404 });
        });
        const image = new URL(origin).host + '/' + repository + ':release@' + pin.digest;
        const { receipt, acquisition } = fixtureOciAcquisition({
          image, platformId: platform.id, staging: true, requireSecret: true, ...recovery, ...(version === '0.1.0' ? {} : { version }),
        });
        const { descriptorDigest: _, ...descriptor } = acquisition.release;
        assert.equal(await store.publishMarketplacePlatformRelease(publisherTeamId, descriptor), 'created');
        const now = new Date().toISOString();
        records.push({ platform, descriptor, publisher: 'fixture', visibility: 'published',
          summary: 'The Starter Web release from the fixture hub.', firstPublishedAt: now, releaseId: receipt.releaseId,
          publishedAt: now, delivery: 'hub_registry', acquisitions: 0 });
        return { image, platformId: platform.id, version };
      }
      const original = await publishVersion('0.1.0', platform.value);
      const candidate = await publishVersion('0.1.1', platform.value);
      const readPublications = store.readMarketplaceCatalogPublications.bind(store);
      store.readMarketplaceCatalogPublications = async () => [...records, ...await readPublications()];
      let notification: ReturnType<typeof publishVersion> | undefined;
      let schemaUpgrade: ReturnType<typeof publishVersion> | undefined;
      return { ...original, candidate,
        publishNotificationRelease: () => notification ??= publishVersion('0.1.2', platform.value),
        publishSchemaUpgrade: () => schemaUpgrade ??= publishVersion('0.1.4', platform.value,
          { recovery: { schema: 'starter-v2', previousSchema: 'starter-v1' } }),
      };
    },
  };
}
