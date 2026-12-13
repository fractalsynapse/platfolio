import { createHash } from 'node:crypto';
import { loadArtifactGraph, loadArtifactManifestGraph, requestArtifactBlob, type ArtifactImage } from './marketplace-artifacts.ts';

export type Registry = { origin: string; authorization?: string };

function registryRequest(registry: Registry, path: string, init: RequestInit & { duplex?: 'half' } = {}) {
  const headers = new Headers(init.headers);
  if (registry.authorization) headers.set('authorization', registry.authorization);
  return fetch(registry.origin + path, { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(120_000) });
}

function readGraph(registry: Registry, image: ArtifactImage, request = fetch) {
  const headers = registry.authorization ? new Headers({ authorization: registry.authorization }) : undefined;
  return loadArtifactGraph(registry.origin, image, request, headers);
}

export async function verifyCustomerCopy(registry: Registry, image: ArtifactImage, timeout?: AbortSignal, request = fetch) {
  const headers = registry.authorization ? new Headers({ authorization: registry.authorization }) : undefined;
  const graph = await loadArtifactManifestGraph(registry.origin, image, request, headers, timeout);
  for (const [digest, size] of graph.blobs) {
    const response = await requestArtifactBlob(registry.origin, image, digest, {
      ...(headers ? { headers } : {}), signal: timeout ?? AbortSignal.timeout(120_000),
    }, request);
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
  return graph.manifests.get(image.digest)!.type;
}

type BlobMount = { from: string; digest: string };

function openBlobUpload(destination: Registry, path: string): Promise<URL>;
function openBlobUpload(destination: Registry, path: string, mount: BlobMount | undefined): Promise<URL | undefined>;
async function openBlobUpload(destination: Registry, path: string, mount?: BlobMount) {
  const query = mount ? '?' + new URLSearchParams({ mount: mount.digest, from: mount.from }) : '';
  const upload = await registryRequest(destination, `${path}/blobs/uploads/${query}`, { method: 'POST' });
  const location = upload.headers.get('location');
  await upload.body?.cancel();
  if (mount && upload.status === 201) {
    const accepted = upload.headers.get('docker-content-digest');
    if (accepted && accepted !== mount.digest) throw new Error('The destination registry changed a mounted blob digest');
    return;
  }
  if (upload.status !== 202 || !location) throw new Error('The destination registry did not start a blob upload');
  const target = new URL(location, destination.origin);
  if (target.origin !== destination.origin || !target.pathname.startsWith(`${path}/blobs/uploads/`)) {
    throw new Error('The customer registry returned an unexpected upload location');
  }
  return target;
}

async function commitBlobUpload(destination: Registry, target: URL, digest: string, size: number, body: NonNullable<RequestInit['body']> | null) {
  target.searchParams.set('digest', digest);
  const committed = await registryRequest(destination, target.pathname + target.search, {
    method: 'PUT', body, duplex: 'half',
    headers: { 'content-type': 'application/octet-stream', 'content-length': String(size) },
  });
  await committed.body?.cancel();
  if (committed.status !== 201) throw new Error('The destination registry did not accept the pinned blob');
}

export function copyImage(source: Registry, destination: Registry, from: ArtifactImage, to: ArtifactImage, request = fetch) {
  return copyPinnedImage(source, destination, from, to, request, 'copy');
}

export function copyIntakeImage(source: Registry, destination: Registry, from: ArtifactImage, to: ArtifactImage, request = fetch) {
  return copyPinnedImage(source, destination, from, { ...to, tag: to.digest }, request, 'upload-intake');
}

export function promoteIntakeImage(backend: Registry, from: ArtifactImage, to: ArtifactImage) {
  return copyPinnedImage(backend, backend, from, to, fetch, 'promote-intake');
}

async function copyPinnedImage(source: Registry, destination: Registry, from: ArtifactImage, to: ArtifactImage,
  request: typeof fetch, mode: 'copy' | 'upload-intake' | 'promote-intake') {
  if (from.digest !== to.digest) throw new Error('The destination image digest must match the source image digest');
  // The same approved operation may retry after completing its upload. Finalization still verifies every byte.
  if (mode === 'upload-intake' && await readGraph(destination, to, request).then(() => true, () => false)) return;
  const destinationPath = `/v2/${to.repo}`;
  const headers = source.authorization ? new Headers({ authorization: source.authorization }) : undefined;
  const destinationHeaders = destination.authorization ? new Headers({ authorization: destination.authorization }) : undefined;
  // Each missing blob is read by digest and checked when the destination commits it.
  const graph = await loadArtifactManifestGraph(source.origin, from, request, headers);
  if (mode === 'upload-intake') {
    // The graph reader inserts each parent before the descendants it discovers.
    for (const [digest, manifest] of graph.manifests) {
      const upload = await openBlobUpload(destination, destinationPath);
      await commitBlobUpload(destination, upload, digest, manifest.bytes.length, new Uint8Array(manifest.bytes));
    }
  }
  for (const [digest, size] of graph.blobs) {
    const existing = await requestArtifactBlob(destination.origin, to, digest, {
      method: 'HEAD', ...(destinationHeaders ? { headers: destinationHeaders } : {}), signal: AbortSignal.timeout(120_000),
    });
    await existing.body?.cancel();
    if (existing.ok && existing.headers.get('content-length') === String(size)) continue;
    if (existing.status !== 404) throw new Error('The destination registry did not confirm blob availability');
    const mount = mode === 'promote-intake' ? { from: from.repo, digest } : undefined;
    const target = await openBlobUpload(destination, destinationPath, mount);
    if (!target) continue;
    const blob = await requestArtifactBlob(source.origin, from, digest, {
      ...(headers ? { headers } : {}), signal: AbortSignal.timeout(120_000),
    }, request);
    if (blob.status !== 200 || !blob.body) {
      await blob.body?.cancel();
      throw new Error('A required blob is missing from the source registry');
    }
    if (!size) await blob.body.cancel();
    await commitBlobUpload(destination, target, digest, size, size ? blob.body : null);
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
      method: 'PUT', body: new Uint8Array(manifest.bytes), headers: { 'content-type': manifest.type },
    });
    await response.body?.cancel();
    if (response.status !== 201 || response.headers.get('docker-content-digest') !== digest) throw new Error('The destination registry changed a manifest digest');
    copied.add(digest);
  }
  await publish(to.digest);
}
