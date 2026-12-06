import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { artifactImages, artifactNamespace, loadArtifactGraph, registryAuthorization, requestArtifactBlob, type ArtifactImage } from '../apps/control-plane/src/marketplace-artifacts.ts';
import { MarketplaceAcquisitionReceiptSchema, marketplacePlatformDescriptorDigest, type MarketplaceArtifactGrant, type MarketplacePlatformAcquisition } from '../packages/contracts/src/marketplace-release.ts';
import { matchesMarketplaceRelease } from '../packages/contracts/src/marketplace-install.ts';
import { registryTeamNamespace } from '../packages/contracts/src/spoke-registry-key.ts';
import { PrivateRegistryReleaseStatusSchema, type HostingTarget, type PrivateRegistryReleaseStatus } from '../packages/contracts/src/customer-hosting-commands.ts';
import { marketplaceLayoutReader, marketplaceRetainedReleaseId } from './customer-marketplace-copy.ts';

export function customerRegistryOrigin(raw: string, privateBackend = false) {
  const url = new URL(raw);
  const privateHttp = url.protocol === 'http:' && (url.hostname === '127.0.0.1' ||
    (privateBackend && /^[a-z0-9-]+\.railway\.internal$/.test(url.hostname)));
  if (url.origin !== raw || (url.protocol !== 'https:' && !privateHttp)) {
    throw new Error('Use an HTTPS origin for the customer-owned OCI registry');
  }
  return url;
}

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
  const graph = await readGraph(registry, image, request);
  for (const [digest, size] of graph.blobs) {
    const headers = registry.authorization ? new Headers({ authorization: registry.authorization }) : undefined;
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

export async function copyImage(source: Registry, destination: Registry, from: ArtifactImage, to: ArtifactImage, request = fetch) {
  const destinationPath = `/v2/${to.repo}`;
  const headers = source.authorization ? new Headers({ authorization: source.authorization }) : undefined;
  const destinationHeaders = destination.authorization ? new Headers({ authorization: destination.authorization }) : undefined;
  const graph = await loadArtifactGraph(source.origin, from, request, headers);
  for (const [digest, size] of graph.blobs) {
    const existing = await requestArtifactBlob(destination.origin, to, digest, {
      method: 'HEAD', ...(destinationHeaders ? { headers: destinationHeaders } : {}), signal: AbortSignal.timeout(120_000),
    });
    await existing.body?.cancel();
    if (existing.ok && existing.headers.get('content-length') === String(size)) continue;
    if (existing.status !== 404) throw new Error('The destination registry did not confirm blob availability');
    const upload = await registryRequest(destination, `${destinationPath}/blobs/uploads/`, { method: 'POST' });
    const location = upload.headers.get('location');
    await upload.body?.cancel();
    if (upload.status !== 202 || !location) throw new Error('The destination registry did not start a blob upload');
    const target = new URL(location, destination.origin);
    if (target.origin !== destination.origin || !target.pathname.startsWith(`${destinationPath}/blobs/uploads/`)) {
      throw new Error('The customer registry returned an unexpected upload location');
    }
    target.searchParams.set('digest', digest);
    const blob = await requestArtifactBlob(source.origin, from, digest, {
      ...(headers ? { headers } : {}), signal: AbortSignal.timeout(120_000),
    }, request);
    if (blob.status !== 200 || !blob.body) {
      await blob.body?.cancel();
      throw new Error('A required blob is missing from the source registry');
    }
    const committed = await registryRequest(destination, target.pathname + target.search, {
      method: 'PUT', body: size ? blob.body : null, duplex: 'half',
      headers: { 'content-type': 'application/octet-stream', 'content-length': String(size) },
    });
    if (!size) await blob.body.cancel();
    await committed.body?.cancel();
    if (committed.status !== 201) throw new Error('The destination registry did not accept the pinned blob');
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
    if (response.status !== 201 || response.headers.get('docker-content-digest') !== digest) throw new Error('The destination registry changed a manifest digest');
    copied.add(digest);
  }
  await publish(to.digest);
}

export function customerMarketplaceRetention(directory: string, ownerTeam: string, registry: Registry,
  savedLayout?: (receipt: MarketplacePlatformAcquisition) => Promise<string | undefined>) {
  const destination = customerRegistryOrigin(registry.origin, true);
  const prefix = registryTeamNamespace(ownerTeam);
  const active = new Map<string, Promise<void>>();
  const failed = new Set<string>();
  const retained = join(directory, 'retained-marketplace-releases');
  const record = (id: string) => join(retained, id + '.json');

  function copies(receipt: MarketplacePlatformAcquisition, origin: string) {
    const namespace = artifactNamespace(receipt.release.platformId, receipt.release.version);
    return artifactImages({ origin }, namespace, receipt.release.images).map((image, index) => {
      const copy = { ...image, repo: `${prefix}/${image.repo}`, tag: `sha-${image.digest.slice(7)}` };
      return { image, copy, mapping: { published: receipt.release.images[index]!,
        retained: `${destination.host}/${copy.repo}:${copy.tag}@${copy.digest}` } };
    });
  }

  function releaseOrigin(receipt: MarketplacePlatformAcquisition) {
    return new URL('https://' + receipt.release.images[0]?.split('/')[0]).origin;
  }

  async function verifyCopies(receipt: MarketplacePlatformAcquisition) {
    for (const { copy } of copies(receipt, releaseOrigin(receipt))) await verifyCustomerCopy(registry, copy);
  }

  async function status(receipt: MarketplacePlatformAcquisition): Promise<PrivateRegistryReleaseStatus> {
    const id = marketplaceRetainedReleaseId(receipt);
    if (active.has(id)) return { state: 'syncing' };
    if (failed.has(id)) return { state: 'failed' };
    return savedStatus(receipt, id);
  }

  async function savedStatus(receipt: MarketplacePlatformAcquisition, id: string): Promise<PrivateRegistryReleaseStatus> {
    try {
      const { registry: origin, verifiedAt, images } = JSON.parse(await readFile(record(id), 'utf8'));
      if (origin !== registry.origin) return { state: 'available' };
      const parsed = PrivateRegistryReleaseStatusSchema.parse({ state: 'ready', registry: origin, verifiedAt, images });
      const expected = copies(receipt, releaseOrigin(receipt)).map(({ mapping }) => mapping);
      if (parsed.state !== 'ready' || parsed.images.length !== expected.length ||
          parsed.images.some(({ published, retained }, index) =>
            expected[index]?.published !== published || expected[index]?.retained !== retained)) return { state: 'failed' };
      return parsed;
    } catch (error) {
      return { state: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'available' : 'failed' };
    }
  }

  function retain(receipt: MarketplacePlatformAcquisition, pull: () => Promise<MarketplaceArtifactGrant>) {
    const id = marketplaceRetainedReleaseId(receipt);
    const prior = active.get(id);
    if (prior) return prior;
    failed.delete(id);
    const syncing = mirror(receipt, id, pull).catch((error: unknown) => {
      if (failed.size >= 128) failed.delete(failed.values().next().value!);
      failed.add(id);
      throw error;
    }).finally(() => active.delete(id));
    active.set(id, syncing);
    return syncing;
  }

  async function mirror(receipt: MarketplacePlatformAcquisition, id: string, pull: () => Promise<MarketplaceArtifactGrant>) {
    const { descriptorDigest, ...descriptor } = receipt.release;
    if (!descriptor.bundle || marketplacePlatformDescriptorDigest(descriptor) !== descriptorDigest) {
      throw new Error('Use an acquired OCI release with its original descriptor digest');
    }
    const saved = await savedStatus(receipt, id);
    if (saved.state === 'ready' && await verifyCopies(receipt).then(() => true, () => false)) {
      return saveVerification(receipt, id, saved.images);
    }
    const layout = await savedLayout?.(receipt);
    const grant = layout ? undefined : await pull();
    if (grant && (customerRegistryOrigin(grant.registry).origin === destination.origin ||
        grant.namespace !== artifactNamespace(descriptor.platformId, descriptor.version))) {
      throw new Error('Use a grant for this release and a separate customer registry');
    }
    const origin = grant?.registry ?? releaseOrigin(receipt);
    const source = { origin, ...(grant ? { authorization: registryAuthorization(grant) } : {}) };
    const images = copies(receipt, origin);
    for (const { image, copy } of images) {
      await copyImage(source, registry, image, copy, layout ? await marketplaceLayoutReader(layout, image) : fetch);
      await verifyCustomerCopy(registry, copy);
    }
    await saveVerification(receipt, id, images.map(({ mapping }) => mapping));
  }

  async function saveVerification(receipt: MarketplacePlatformAcquisition, id: string,
    images: { published: string; retained: string }[]) {
    await mkdir(retained, { recursive: true, mode: 0o700 });
    const temporary = join(retained, randomUUID() + '.tmp');
    try {
      await writeFile(temporary, JSON.stringify({ receipt, registry: registry.origin, images,
        verifiedAt: new Date().toISOString() }), { mode: 0o600, flag: 'wx', flush: true });
      await rename(temporary, record(id));
    } finally { await rm(temporary, { force: true }); }
  }

  function start(receipt: MarketplacePlatformAcquisition, pull: () => Promise<MarketplaceArtifactGrant>) {
    void retain(receipt, pull).catch(() => undefined);
    return { state: 'syncing' } as const;
  }

  async function deploymentCopy({ selection, receiptId, images }: NonNullable<HostingTarget['artifact']>) {
    if (!receiptId) return;
    const id = marketplaceRetainedReleaseId({ id: receiptId, release: selection });
    let saved: string;
    try { saved = await readFile(record(id), 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    const receipt = MarketplaceAcquisitionReceiptSchema.parse(JSON.parse(saved).receipt);
    const { descriptorDigest, ...descriptor } = receipt.release;
    if (receipt.id !== receiptId || !matchesMarketplaceRelease(receipt.release, selection) ||
        marketplacePlatformDescriptorDigest(descriptor) !== descriptorDigest ||
        images.length !== descriptor.images.length || images.some((image, index) => image !== descriptor.images[index])) {
      throw new Error('The retained copy did not match the deployment receipt');
    }
    const copy = await status(receipt);
    if (copy.state !== 'ready') throw new Error('Verify the retained release before deploying it');
    return { receipt, images: copy.images };
  }

  async function recoveryCopy(artifact: NonNullable<HostingTarget['artifact']>) {
    const retainedCopy = await deploymentCopy(artifact);
    if (retainedCopy) await verifyCopies(retainedCopy.receipt);
    return retainedCopy;
  }

  return { retain, status, start, deploymentCopy, recoveryCopy };
}
