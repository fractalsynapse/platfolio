import { portablePublicationInstaller } from '../packages/contracts/src/marketplace-publication.ts';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { artifactImages, artifactNamespace, loadArtifactGraph, registryAuthorization, requestArtifactBlob, type ArtifactImage } from '../apps/control-plane/src/marketplace-artifacts.ts';
import { MarketplaceAcquisitionReceiptSchema, marketplacePlatformDescriptorDigest, type MarketplaceArtifactGrant, type MarketplacePlatformAcquisition } from '../packages/contracts/src/marketplace-release.ts';

export function marketplaceRetainedNamespace(release: MarketplacePlatformAcquisition['release']) {
  return portablePublicationInstaller(release.installer)
    ? 'upstream/' + createHash('sha256').update(release.platformId).digest('hex').slice(0, 24)
    : artifactNamespace(release.platformId, release.version);
}

export function marketplaceRetainedUpstreamRepository(release: MarketplacePlatformAcquisition['release'], image: string) {
  return marketplaceRetainedNamespace(release) + '/' + createHash('sha256').update(image).digest('hex').slice(0, 24);
}

export function marketplaceRetainedReleaseId(receipt: { id: string; release: { descriptorDigest: string } }) {
  return createHash('sha256').update(JSON.stringify([receipt.id, receipt.release.descriptorDigest])).digest('hex');
}

export function customerMarketplaceCopy(directory: string) {
  const active = new Set<string>();
  const failed = new Set<string>();
  const root = join(directory, 'marketplace-copies');

  function path(receipt: MarketplacePlatformAcquisition) {
    return join(root, marketplaceRetainedReleaseId(receipt));
  }

  async function status(receipt: MarketplacePlatformAcquisition) {
    const destination = path(receipt);
    if (active.has(destination)) return { state: 'copying' } as const;
    try {
      const verifiedAt = await readFile(join(destination, 'verified-at'), 'utf8');
      return { state: 'saved', verifiedAt } as const;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    return { state: failed.has(destination) ? 'failed' : 'available' } as const;
  }

  async function start(receipt: MarketplacePlatformAcquisition, pull: () => Promise<MarketplaceArtifactGrant>) {
    const destination = path(receipt);
    const previous = await status(receipt);
    if (previous.state === 'saved' || active.has(destination)) return previous.state === 'saved' ? previous : { state: 'copying' } as const;
    // A single copy at a time prevents concurrent transfers from exhausting the same volume.
    if (active.size) return { state: 'failed' } as const;
    active.add(destination);
    failed.delete(destination);
    void retain(receipt, pull, destination).catch(() => {
      if (failed.size >= 128) failed.delete(failed.values().next().value!);
      failed.add(destination);
    }).finally(() => active.delete(destination));
    return { state: 'copying' } as const;
  }

  async function retain(receipt: MarketplacePlatformAcquisition, pull: () => Promise<MarketplaceArtifactGrant>, destination: string) {
    const { descriptorDigest, ...release } = receipt.release;
    if (!release.bundle || marketplacePlatformDescriptorDigest(release) !== descriptorDigest) {
      throw new Error('The acquisition does not contain a pinned OCI bundle');
    }
    await mkdir(root, { recursive: true, mode: 0o700 });
    // The single worker may have stopped in the middle of a transfer.
    for (const entry of await readdir(root)) {
      if (/^\.pending-[0-9a-f-]{36}$/.test(entry)) await rm(join(root, entry), { recursive: true, force: true });
    }
    const grant = await pull();
    const namespace = artifactNamespace(release.platformId, release.version);
    if (grant.namespace !== namespace) throw new Error('Registry grant did not match this release');
    const headers = new Headers({ authorization: registryAuthorization(grant) });
    const images = artifactImages({ origin: grant.registry }, namespace, release.images);
    const temporary = join(root, '.pending-' + randomUUID());
    const blobs = join(temporary, 'blobs', 'sha256');
    await mkdir(blobs, { recursive: true, mode: 0o700 });
    try {
      const copied = new Set<string>();
      const manifests = [];
      for (const [index, image] of images.entries()) {
        const graph = await loadArtifactGraph(grant.registry, image, fetch, headers);
        const required = [...graph.blobs].reduce((bytes, [digest, size]) => bytes + (copied.has(digest) ? 0 : size), 0);
        const disk = await statfs(root);
        if (required > disk.bavail * disk.bsize - 100 * 1024 * 1024) throw new Error('The private storage volume has insufficient space');

        for (const [digest, size] of graph.blobs) {
          if (copied.has(digest)) continue;
          const response = await requestArtifactBlob(grant.registry, image, digest, { headers, signal: AbortSignal.timeout(120_000) });
          if (!response.ok || !response.body) {
            await response.body?.cancel();
            throw new Error('A published blob is unavailable');
          }
          let bytes = 0;
          const file = join(blobs, digest.slice(7));
          await pipeline(Readable.from(response.body), new Transform({
            transform(chunk: Buffer, _encoding, done) {
              bytes += chunk.byteLength;
              done(bytes > size ? new Error('A published blob exceeded its descriptor') : null, chunk);
            },
          }), createWriteStream(file, { flags: 'wx', mode: 0o600, flush: true }));
          if (bytes !== size) throw new Error('A published blob was incomplete');
          await verify(file, digest);
          copied.add(digest);
        }
        for (const [digest, { bytes }] of graph.manifests) {
          if (copied.has(digest)) continue;
          const file = join(blobs, digest.slice(7));
          await writeFile(file, bytes, { flag: 'wx', mode: 0o600, flush: true });
          await verify(file, digest);
          copied.add(digest);
        }
        const imageRoot = graph.manifests.get(image.digest)!;
        manifests.push({ mediaType: imageRoot.type, digest: image.digest, size: imageRoot.bytes.byteLength,
          annotations: { 'org.opencontainers.image.ref.name': release.images[index]!.split('@')[0] } });
      }
      await writeFile(join(temporary, 'index.json'), JSON.stringify({ schemaVersion: 2, manifests }), { flush: true });
      await writeFile(join(temporary, 'oci-layout'), JSON.stringify({ imageLayoutVersion: '1.0.0' }), { flush: true });
      await writeFile(join(temporary, 'receipt.json'), JSON.stringify(receipt), { flush: true });
      await writeFile(join(temporary, 'verified-at'), new Date().toISOString(), { flush: true });
      await rename(temporary, destination);
    } finally {
      await rm(temporary, { force: true, recursive: true });
    }
  }

  async function savedLayout(receipt: MarketplacePlatformAcquisition) {
    if ((await status(receipt)).state !== 'saved') return undefined;
    const directory = path(receipt);
    const stored = MarketplaceAcquisitionReceiptSchema.parse(JSON.parse(await readFile(join(directory, 'receipt.json'), 'utf8')));
    const { descriptorDigest, ...descriptor } = stored.release;
    if (stored.id !== receipt.id || stored.teamId !== receipt.teamId || descriptorDigest !== receipt.release.descriptorDigest ||
        marketplacePlatformDescriptorDigest(descriptor) !== descriptorDigest) {
      throw new Error('The saved layout does not match the acquired release');
    }
    return directory;
  }

  return { status, start, savedLayout };
}

export async function marketplaceLayoutReader(directory: string, image: ArtifactImage) {
  type Reference = { digest: string; mediaType: string };
  const index = JSON.parse(await readFile(join(directory, 'index.json'), 'utf8')) as { manifests: Reference[] };
  const root = index.manifests.find(({ digest }) => digest === image.digest);
  if (!root) throw new Error('The saved layout is missing the acquired manifest');
  const types = new Map([[root.digest, root.mediaType]]);
  const prefix = '/v2/' + image.repo + '/';
  const request: typeof fetch = async (input, init) => {
    const { pathname } = new URL(String(input));
    const match = /^(manifests|blobs)\/sha256:([a-f0-9]{64})$/.exec(pathname.slice(prefix.length));
    if (!pathname.startsWith(prefix) || !match) return new Response(null, { status: 404 });
    const [, kind, hex] = match;
    const file = join(directory, 'blobs', 'sha256', hex!);
    const size = (await stat(file)).size;
    if (kind === 'blobs') {
      const headers = { 'content-length': String(size) };
      if (init?.method === 'HEAD') return new Response(null, { headers });
      return new Response(Readable.toWeb(createReadStream(file)) as NonNullable<Response['body']>, { headers });
    }
    const mediaType = types.get('sha256:' + hex);
    if (!mediaType || size > 4 * 1024 * 1024) throw new Error('The saved layout contains an invalid manifest');
    const bytes = await readFile(file);
    const document = JSON.parse(bytes.toString('utf8')) as { manifests?: Reference[] };
    for (const child of document.manifests ?? []) types.set(child.digest, child.mediaType);
    return new Response(bytes, { headers: { 'content-type': mediaType } });
  };
  return request;
}

async function verify(file: string, expected: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if ('sha256:' + hash.digest('hex') !== expected) throw new Error('A saved OCI object does not match its descriptor');
}
