import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { approvedArtifactCoordinates, portablePublicationInstaller, publicArtifactRepository } from '../packages/contracts/src/marketplace-publication.ts';
import { artifactImages, artifactNamespace, registryAuthorization } from '../apps/control-plane/src/marketplace-artifacts.ts';
import { MarketplaceAcquisitionReceiptSchema, marketplacePlatformDescriptorDigest, type MarketplaceArtifactGrant, type MarketplacePlatformAcquisition } from '../packages/contracts/src/marketplace-release.ts';
import { matchesMarketplaceRelease } from '../packages/contracts/src/marketplace-install.ts';
import { registryTeamNamespace } from '../packages/contracts/src/spoke-registry-key.ts';
import { PrivateRegistryReleaseStatusSchema, type HostingTarget, type PrivateRegistryReleaseStatus } from '../packages/contracts/src/customer-hosting-commands.ts';
import { copyImage, verifyCustomerCopy, type Registry } from '../apps/control-plane/src/artifact-transfer.ts';
import { parseSourceImage, imageRegistryPull } from './customer-source-images.ts';
import { marketplaceLayoutReader, marketplaceRetainedNamespace, marketplaceRetainedReleaseId, marketplaceRetainedUpstreamRepository } from './customer-marketplace-copy.ts';

export { copyImage, verifyCustomerCopy, type Registry };

export function customerRegistryOrigin(raw: string, privateBackend = false) {
  const url = new URL(raw);
  const privateHttp = url.protocol === 'http:' && (url.hostname === '127.0.0.1' ||
    (privateBackend && /^[a-z0-9-]+\.railway\.internal$/.test(url.hostname)));
  if (url.origin !== raw || (url.protocol !== 'https:' && !privateHttp)) {
    throw new Error('Use an HTTPS origin for the customer-owned OCI registry');
  }
  return url;
}

export function customerMarketplaceRetention(directory: string, ownerTeam: string, registry: Registry,
  savedLayout?: (receipt: MarketplacePlatformAcquisition) => Promise<string | undefined>) {
  const destination = customerRegistryOrigin(registry.origin, true);
  const prefix = registryTeamNamespace(ownerTeam);
  const active = new Map<string, Promise<void>>();
  const failed = new Set<string>();
  const retained = join(directory, 'retained-marketplace-releases');
  const record = (id: string) => join(retained, id + '.json');

  function copies(receipt: MarketplacePlatformAcquisition) {
    const portable = portablePublicationInstaller(receipt.release.installer);
    const namespace = marketplaceRetainedNamespace(receipt.release);
    const images = portable ? receipt.release.images.map((reference) => {
      const approved = approvedArtifactCoordinates(reference);
      if (approved) return approved.image;
      const image = parseSourceImage(reference);
      if (!image?.digest || reference !== image.repository + '@' + image.digest ||
          !publicArtifactRepository.test(image.repository)) {
        throw new Error('Use the acquired public upstream image repository and digest.');
      }
      return { ...image, digest: image.digest };
    }) : artifactImages({ origin: releaseOrigin(receipt) }, namespace, receipt.release.images);
    return images.map((image, index) => {
      const published = receipt.release.images[index]!;
      const approved = portable ? approvedArtifactCoordinates(published) : undefined;
      const publicImage = portable && !approved ? parseSourceImage(published) : undefined;
      const path = portable ? marketplaceRetainedUpstreamRepository(receipt.release, published) : image.repo;
      const copy = { ...image, repo: `${prefix}/${path}`, tag: `sha-${image.digest.slice(7)}` };
      return { image, copy, publicImage, approved, mapping: { published,
        retained: `${destination.host}/${copy.repo}:${copy.tag}@${copy.digest}` } };
    });
  }

  function releaseOrigin(receipt: MarketplacePlatformAcquisition) {
    return new URL('https://' + receipt.release.images[0]?.split('/')[0]).origin;
  }

  async function verifyCopies(receipt: MarketplacePlatformAcquisition) {
    for (const { copy } of copies(receipt)) await verifyCustomerCopy(registry, copy);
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
      const expected = copies(receipt).map(({ mapping }) => mapping);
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
    const images = copies(receipt);
    const missing: typeof images = [];
    // The worker journal is a record of verification. Every image can be verified again
    // from the receipt and private registry, including after an interrupted transfer.
    for (const entry of images) {
      const verified = await verifyCustomerCopy(registry, entry.copy).then(() => true, () => false);
      if (!verified) missing.push(entry);
    }
    if (!missing.length) return saveVerification(receipt, id, images.map(({ mapping }) => mapping));

    if (portablePublicationInstaller(descriptor.installer)) {
      const grant = missing.some(({ approved }) => approved) ? await pull() : undefined;
      const origin = grant && customerRegistryOrigin(grant.registry);
      if (origin?.origin === destination.origin || missing.some(({ approved }) => approved &&
        (approved.host !== origin?.host || approved.namespace !== grant?.namespace))) {
        throw new Error('Use a grant for this exact release and a separate customer registry');
      }
      for (const { image, copy, publicImage, approved } of missing) {
        if (approved && grant) {
          await copyImage({ origin: grant.registry, authorization: registryAuthorization(grant) }, registry, image, copy);
        } else {
          const upstream = publicImage && await imageRegistryPull(publicImage);
          if (!upstream) throw new Error('The public image is no longer available.');
          await copyImage(upstream.source, registry, image, copy, upstream.request);
        }
        await verifyCustomerCopy(registry, copy);
      }
    } else {
      const layout = await savedLayout?.(receipt);
      const grant = layout ? undefined : await pull();
      const published = new URL(releaseOrigin(receipt));
      const origin = grant ? customerRegistryOrigin(grant.registry) : published;
      if (grant && (origin.origin === destination.origin || origin.host !== published.host ||
          grant.namespace !== artifactNamespace(descriptor.platformId, descriptor.version))) {
        throw new Error('Use a grant for this release and a separate customer registry');
      }
      const source = { origin: origin.origin, ...(grant ? { authorization: registryAuthorization(grant) } : {}) };
      for (const { image, copy } of missing) {
        await copyImage(source, registry, image, copy, layout ? await marketplaceLayoutReader(layout, image) : fetch);
        await verifyCustomerCopy(registry, copy);
      }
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
