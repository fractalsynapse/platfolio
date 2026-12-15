import { artifactDigestPattern, inspectArtifactManifest, maxArtifactGraphBytes, maxArtifactManifestBytes,
  readArtifactManifestBytes, type ArtifactDescriptor, type ArtifactManifestPin } from './artifact-manifest.ts';
import { requestArtifactBlob, type ArtifactImage } from './marketplace-artifacts.ts';

type IntakeWitness = ReturnType<typeof inspectArtifactManifest> & { size: number };

function intakeWitnesses(backend: string, headers: Headers) {
  const entries = new Map<string, IntakeWitness>();
  let bytesUsed = 0;
  return async (image: ArtifactImage, expected: ArtifactManifestPin, limit: number, signal: AbortSignal) => {
    const key = image.repo + '@' + expected.digest;
    const cached = entries.get(key);
    if (cached) {
      if (cached.size > limit || (expected.size !== undefined && cached.size !== expected.size) ||
          (expected.mediaType && cached.type !== expected.mediaType)) throw new Error('OCI manifest descriptors disagree');
      return cached;
    }
    const response = await requestArtifactBlob(backend, image, expected.digest, { headers, signal });
    if (response.status === 404) {
      await response.body?.cancel();
      return undefined;
    }
    const bytes = await readArtifactManifestBytes(response, limit);
    const witness = { ...inspectArtifactManifest(bytes, expected), size: bytes.length };
    // OCI witnesses are immutable within their intake repository. Admission can reuse
    // a verified witness, while finalization still reads the complete stored graph.
    if (!entries.has(key)) {
      while (bytesUsed + witness.size > maxArtifactGraphBytes || entries.size >= 512) {
        const oldest = entries.keys().next().value!;
        bytesUsed -= entries.get(oldest)!.size;
        entries.delete(oldest);
      }
      entries.set(key, witness);
      bytesUsed += witness.size;
    }
    return witness;
  };
}

async function inspectIntakeObject(readWitness: ReturnType<typeof intakeWitnesses>, image: ArtifactImage, digest: string) {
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
    const manifest = await readWitness(image, expected, maxArtifactGraphBytes - total, signal);
    if (!manifest) continue;
    total += manifest.size;
    visited.set(expected.digest, { size: manifest.size, type: manifest.type });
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

type IntakeRequest = {
  image: ArtifactImage; method: string | undefined; reference: string; kind: 'manifests' | 'blobs';
  url: URL; contentLength: string | undefined; transferEncoding: string | undefined;
};

export function bindArtifactIntake(backend: string, headers: Headers) {
  const readWitness = intakeWitnesses(backend, headers);
  return (input: IntakeRequest) => allowsArtifactIntake(readWitness, input);
}

async function allowsArtifactIntake(readWitness: ReturnType<typeof intakeWitnesses>, input: IntakeRequest) {
  const { image, method, reference, kind, url, contentLength, transferEncoding } = input;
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
  const approved = await inspectIntakeObject(readWitness, image, digest);
  if (!approved || kind === 'manifests' && !approved.manifest) return false;
  if (read) return true;
  // Intake uses monolithic OCI uploads. The registry independently checks the
  // digest when committing bytes. No tag write or unbounded chunk can pass here.
  if (transferEncoding || !contentLength || !/^\d+$/.test(contentLength)) return false;
  const size = Number(contentLength);
  if (!Number.isSafeInteger(size) || (approved.manifest && (size === 0 || size > maxArtifactManifestBytes))) return false;
  return approved.size === undefined || size === approved.size;
}
