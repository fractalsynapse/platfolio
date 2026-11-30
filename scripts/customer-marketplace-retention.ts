import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { artifactImages, artifactNamespace, loadArtifactGraph, registryAuthorization, requestArtifactBlob, type ArtifactImage } from '../apps/control-plane/src/marketplace-artifacts.ts';
import { marketplacePlatformDescriptorDigest, type MarketplaceArtifactGrant, type MarketplacePlatformAcquisition } from '../packages/contracts/src/marketplace-release.ts';

export function customerRegistryOrigin(raw: string) {
  const url = new URL(raw);
  if (url.origin !== raw || (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1'))) {
    throw new Error('Use an HTTPS origin for the customer-owned OCI registry');
  }
  return url;
}

type Registry = { origin: string; authorization?: string };

function registryRequest(registry: Registry, path: string, init: RequestInit & { duplex?: 'half' } = {}) {
  const headers = new Headers(init.headers);
  if (registry.authorization) headers.set('authorization', registry.authorization);
  return fetch(registry.origin + path, { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(120_000) });
}

function readGraph(registry: Registry, image: ArtifactImage) {
  const headers = registry.authorization ? new Headers({ authorization: registry.authorization }) : undefined;
  return loadArtifactGraph(registry.origin, image, fetch, headers);
}

export async function verifyCustomerCopy(registry: Registry, image: ArtifactImage) {
  const graph = await readGraph(registry, image);
  for (const [digest, size] of graph.blobs) {
    const headers = registry.authorization ? new Headers({ authorization: registry.authorization }) : undefined;
    const response = await requestArtifactBlob(registry.origin, image, digest, {
      ...(headers ? { headers } : {}), signal: AbortSignal.timeout(120_000),
    });
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      throw new Error('Cannot read a retained image blob from the customer registry');
    }
    const hash = createHash('sha256');
    const reader = response.body.getReader();
    let bytes = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > size) throw new Error('A retained image blob exceeded its descriptor size');
        hash.update(value);
      }
    } finally { await reader.cancel(); }
    if (bytes !== size || `sha256:${hash.digest('hex')}` !== digest) throw new Error('A retained image blob does not match its descriptor');
  }
}

async function copyImage(source: Registry, destination: Registry, from: ArtifactImage, to: ArtifactImage) {
  const graph = await readGraph(source, from);
  const destinationPath = `/v2/${to.repo}`;
  for (const [digest, size] of graph.blobs) {
    const existing = await registryRequest(destination, `${destinationPath}/blobs/${digest}`, { method: 'HEAD' });
    if (existing.ok && existing.headers.get('content-length') === String(size)) continue;
    if (existing.status !== 404) throw new Error('The customer registry did not confirm blob availability');
    const upload = await registryRequest(destination, `${destinationPath}/blobs/uploads/`, { method: 'POST' });
    const location = upload.headers.get('location');
    await upload.body?.cancel();
    if (upload.status !== 202 || !location) throw new Error('The customer registry did not start a blob upload');
    const target = new URL(location, destination.origin);
    if (target.origin !== destination.origin || !target.pathname.startsWith(`${destinationPath}/blobs/uploads/`)) {
      throw new Error('The customer registry returned an unexpected upload location');
    }
    target.searchParams.set('digest', digest);
    const headers = source.authorization ? new Headers({ authorization: source.authorization }) : undefined;
    const blob = await requestArtifactBlob(source.origin, from, digest, {
      ...(headers ? { headers } : {}), signal: AbortSignal.timeout(120_000),
    });
    if (blob.status !== 200 || !blob.body) {
      await blob.body?.cancel();
      throw new Error('A published blob is missing from the marketplace registry');
    }
    const committed = await registryRequest(destination, target.pathname + target.search, {
      method: 'PUT', body: size ? blob.body : null, duplex: 'half',
      headers: { 'content-type': 'application/octet-stream', 'content-length': String(size) },
    });
    if (!size) await blob.body.cancel();
    await committed.body?.cancel();
    if (committed.status !== 201) throw new Error('The customer registry did not accept the pinned blob');
  }

  const copied = new Set<string>();
  async function publish(digest: string) {
    if (copied.has(digest)) return;
    const manifest = graph.manifests.get(digest);
    if (!manifest) throw new Error('An OCI child manifest is missing');
    for (const child of manifest.children) await publish(child);
    // A digest-derived tag keeps the root reachable during registry garbage collection.
    const reference = digest === to.digest ? to.tag : digest;
    const response = await registryRequest(destination, `${destinationPath}/manifests/${reference}`, {
      method: 'PUT', body: manifest.bytes, headers: { 'content-type': manifest.type },
    });
    await response.body?.cancel();
    if (response.status !== 201 || response.headers.get('docker-content-digest') !== digest) throw new Error('The customer registry changed a manifest digest');
    copied.add(digest);
  }
  await publish(to.digest);
}

export function customerMarketplaceRetention(directory: string, ownerTeam: string, registry: Registry) {
  const destination = customerRegistryOrigin(registry.origin);
  const prefix = `platfolio/${createHash('sha256').update(ownerTeam).digest('hex')}`;
  const active = new Map<string, Promise<void>>();
  return async (receipt: MarketplacePlatformAcquisition, grant: MarketplaceArtifactGrant) => {
    const { descriptorDigest, ...descriptor } = receipt.release;
    if (!descriptor.bundle || marketplacePlatformDescriptorDigest(descriptor) !== descriptorDigest ||
        customerRegistryOrigin(grant.registry).origin === destination.origin || grant.namespace !== artifactNamespace(descriptor.platformId, descriptor.version)) {
      throw new Error('Use an acquired OCI release and a separate customer registry');
    }
    const id = createHash('sha256').update(JSON.stringify([receipt.id, descriptorDigest])).digest('hex');
    const prior = active.get(id);
    if (prior) return prior;
    const retaining = (async () => {
      const source = { origin: grant.registry, authorization: registryAuthorization(grant) };
      const images = artifactImages(source, grant.namespace, descriptor.images);
      const mappings = [];
      for (const [index, image] of images.entries()) {
        const copy = { ...image, repo: `${prefix}/${image.repo}`, tag: `sha-${image.digest.slice(7)}` };
        await copyImage(source, registry, image, copy);
        await verifyCustomerCopy(registry, copy);
        mappings.push({ published: descriptor.images[index], retained: `${destination.host}/${copy.repo}:${copy.tag}@${copy.digest}` });
      }
      const retained = join(directory, 'retained-marketplace-releases');
      await mkdir(retained, { recursive: true, mode: 0o700 });
      const temporary = join(retained, randomUUID() + '.tmp');
      try {
        await writeFile(temporary, JSON.stringify({ receipt, registry: registry.origin, images: mappings, verifiedAt: new Date().toISOString() }), {
          mode: 0o600, flag: 'wx', flush: true,
        });
        await rename(temporary, join(retained, id + '.json'));
      } finally { await rm(temporary, { force: true }); }
    })();
    active.set(id, retaining);
    try { await retaining; } finally { active.delete(id); }
  };
}
