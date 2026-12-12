import { artifactDigestPattern, inspectArtifactManifest, maxArtifactGraphBytes, maxArtifactManifestBytes,
  readArtifactManifestBytes, type ArtifactDescriptor, type ArtifactManifestPin } from './artifact-manifest.ts';
import { requestArtifactBlob, type ArtifactImage } from './marketplace-artifacts.ts';

async function inspectIntakeObject(backend: string, image: ArtifactImage, digest: string, headers: Headers) {
  const signal = AbortSignal.timeout(12_000);
  const pending: ArtifactManifestPin[] = [{ digest: image.digest }];
  const visited = new Map<string, { size: number; type: string }>();
  const blobs = new Map<string, ArtifactDescriptor>();
  let total = 0;
  while (pending.length) {
    const expected = pending.pop()!;
    if (expected.digest === digest) return { manifest: true, size: expected.size };
    const known = visited.get(expected.digest);
    if (known) {
      if ((expected.size !== undefined && known.size !== expected.size) || (expected.mediaType && known.type !== expected.mediaType)) {
        throw new Error('OCI manifest descriptors disagree');
      }
      continue;
    }
    if (visited.size >= 160 || pending.length > 320) throw new Error('The intake image exceeds OCI graph limits');
    const witness = await requestArtifactBlob(backend, image, expected.digest, { headers, signal });
    if (witness.status === 404) {
      await witness.body?.cancel();
      continue;
    }
    const bytes = await readArtifactManifestBytes(witness, maxArtifactGraphBytes - total);
    total += bytes.length;
    const manifest = inspectArtifactManifest(bytes, expected);
    visited.set(expected.digest, { size: bytes.length, type: manifest.type });
    pending.push(...manifest.manifests);
    for (const blob of manifest.blobs) {
      const previous = blobs.get(blob.digest);
      if (previous && previous.size !== blob.size) throw new Error('OCI blob sizes disagree');
      blobs.set(blob.digest, blob);
    }
    if (blobs.size > 2048) throw new Error('The intake image exceeds OCI graph limits');
  }
  const blob = blobs.get(digest);
  if (blob) return { manifest: false, size: blob.size };
}

export async function allowsArtifactIntake(input: {
  backend: string; image: ArtifactImage; headers: Headers; method: string | undefined; reference: string;
  kind: 'manifests' | 'blobs'; url: URL; contentLength: string | undefined; transferEncoding: string | undefined;
}) {
  const { backend, image, headers, method, reference, kind, url, contentLength, transferEncoding } = input;
  const upload = kind === 'blobs' && /^uploads\/[A-Za-z0-9-]*$/.test(reference);
  const digestParams = url.searchParams.getAll('digest');
  if (method === 'POST') {
    return upload && reference === 'uploads/' && !transferEncoding && (!contentLength || contentLength === '0') &&
      url.search === '';
  }
  const read = method === 'GET' || method === 'HEAD';
  const putBlob = method === 'PUT' && upload && reference !== 'uploads/';
  const putManifest = method === 'PUT' && kind === 'manifests';
  if ((!read || upload) && !putBlob && !putManifest) return false;
  if (putBlob ? digestParams.length !== 1 : url.search !== '') return false;
  const digest = upload ? digestParams[0]! : reference;
  if (!artifactDigestPattern.test(digest)) return false;
  const approved = await inspectIntakeObject(backend, image, digest, headers);
  if (!approved || kind === 'manifests' && !approved.manifest) return false;
  if (read) return true;
  // Intake uses monolithic OCI uploads. The registry independently checks the
  // digest when committing bytes. No tag write or unbounded chunk can pass here.
  if (transferEncoding || !contentLength || !/^\d+$/.test(contentLength)) return false;
  const size = Number(contentLength);
  if (!Number.isSafeInteger(size) || (approved.manifest && (size === 0 || size > maxArtifactManifestBytes))) return false;
  return approved.size === undefined || size === approved.size;
}
