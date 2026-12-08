import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { MarketplaceCatalogPublication } from '@platfolio/contracts';
import type { KernelContext } from '@platfolio/kernel';
import { createArtifactGateway } from '../../../control-plane/src/artifact-gateway.ts';
import { artifactNamespace } from '../../../control-plane/src/marketplace-artifacts.ts';
import { fixtureOciAcquisition } from './oci-acquisition.ts';

export function fixtureMarketplaceOci(origin: string, backend: string) {
  const config = { origin, backend, key: randomBytes(32).toString('hex') };
  let online = true;
  const content = new Map<string, { body: Buffer; type: string }>();
  const registry = createServer((request, response) => {
    if (!online) { response.writeHead(503).end(); return; }
    const found = content.get(request.url ?? '');
    if (!found || !['GET', 'HEAD'].includes(request.method ?? '')) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': found.type, 'content-length': found.body.byteLength });
    response.end(request.method === 'HEAD' ? undefined : found.body);
  });
  const gateway = createArtifactGateway(config);
  const start = (server: Server, address: string) => new Promise<void>((done, reject) => {
    server.once('error', reject);
    server.listen(Number(new URL(address).port), '127.0.0.1', done);
  });
  const stop = (server: Server) => new Promise<void>((done) => {
    server.close(() => done());
    server.closeAllConnections();
  });
  return {
    config,
    online(value: boolean) { online = value; },
    async start() { await Promise.all([start(registry, backend), start(gateway, origin)]); },
    async stop() { await Promise.all([stop(registry), stop(gateway)]); },
    async publish(store: KernelContext['store'], publisherTeamId: string) {
      const platform = await store.createMarketplacePlatform(publisherTeamId, {
        slug: 'fixture-oci-starter-web', title: 'Starter Web OCI', variant: 'hosted-application',
      });
      assert.ok(platform.ok);
      const records: MarketplaceCatalogPublication[] = [];
      async function publishVersion(version: string, platform: typeof records[number]['platform']) {
        const repository = artifactNamespace(platform.id, version) + '/web';
        const configType = 'application/vnd.oci.image.config.v1+json';
        const imageType = 'application/vnd.oci.image.manifest.v1+json';
        const json = (body: object) => Buffer.from(JSON.stringify(body));
        const digest = (body: Buffer) => 'sha256:' + createHash('sha256').update(body).digest('hex');
        const blob = json({ architecture: 'amd64', os: 'linux', rootfs: { type: 'layers', diff_ids: [] },
          config: { Labels: { 'org.opencontainers.image.version': version } } });
        const manifest = json({ schemaVersion: 2, mediaType: imageType,
          config: { mediaType: configType, digest: digest(blob), size: blob.length }, layers: [] });
        content.set('/v2/' + repository + '/blobs/' + digest(blob), { body: blob, type: configType });
        content.set('/v2/' + repository + '/manifests/' + digest(manifest), { body: manifest, type: imageType });
        const image = new URL(origin).host + '/' + repository + ':release@' + digest(manifest);
        const { receipt, acquisition } = fixtureOciAcquisition({
          image, platformId: platform.id, staging: true, requireSecret: true, recovery: true, ...(version === '0.1.0' ? {} : { version }),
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
      store.readMarketplaceCatalogPublications = async () => records;
      let notification: ReturnType<typeof publishVersion> | undefined;
      return { ...original, candidate, publishNotificationRelease: () => notification ??= publishVersion('0.1.2', platform.value) };
    },
  };
}
