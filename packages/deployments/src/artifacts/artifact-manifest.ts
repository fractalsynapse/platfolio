import { createHash } from 'node:crypto';

export const artifactDigestPattern = /^sha256:[a-f0-9]{64}$/;
export const maxArtifactManifestBytes = 4 * 1024 * 1024;
export const maxArtifactGraphBytes = 32 * 1024 * 1024;
const indexes = new Set(['application/vnd.oci.image.index.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json']);
const manifests = new Set(['application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.v2+json']);
export const artifactManifestAccept = [...indexes, ...manifests].join(', ');

export interface ArtifactManifestPin {
  digest: string;
  size?: number;
  mediaType?: string;
}

export interface ArtifactDescriptor extends ArtifactManifestPin {
  size: number;
}

function descriptor(raw: unknown): ArtifactDescriptor {
  if (!raw || typeof raw !== 'object') throw new Error('OCI descriptors must reference digest-addressed content in this registry');
  const { digest, size, urls, mediaType } = raw as Record<string, unknown>;
  if (typeof digest !== 'string' || !artifactDigestPattern.test(digest) ||
      typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 || urls !== undefined) {
    throw new Error('OCI descriptors must reference digest-addressed content in this registry');
  }
  return { digest, size, ...(typeof mediaType === 'string' ? { mediaType } : {}) };
}

export async function readArtifactManifestBytes(response: Response, limit: number) {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error('A pinned OCI manifest is missing');
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > Math.min(limit, maxArtifactManifestBytes)) throw new Error('The OCI manifest exceeds release graph limits');
      chunks.push(Buffer.from(value));
    }
  } finally { await reader.cancel(); }
  return Buffer.concat(chunks, size);
}

export function inspectArtifactManifest(bytes: Buffer, expected: ArtifactManifestPin, mediaType?: string) {
  if ((expected.size !== undefined && bytes.length !== expected.size) ||
      'sha256:' + createHash('sha256').update(bytes).digest('hex') !== expected.digest) {
    throw new Error('An OCI manifest did not match its descriptor');
  }
  const document = JSON.parse(bytes.toString('utf8')) as {
    schemaVersion?: number; mediaType?: string; manifests?: unknown[]; config?: unknown; layers?: unknown[];
  };
  if (document?.schemaVersion !== 2) throw new Error('Unsupported OCI manifest version');
  const type = mediaType ?? document.mediaType ?? expected.mediaType ?? '';
  if (expected.mediaType && type !== expected.mediaType) throw new Error('An OCI manifest did not match its media type');
  if (indexes.has(type) && Array.isArray(document.manifests) && document.manifests.length) {
    return { type, manifests: document.manifests.map(descriptor), blobs: [] };
  }
  if (manifests.has(type) && document.config && Array.isArray(document.layers)) {
    return { type, manifests: [], blobs: [document.config, ...document.layers].map(descriptor) };
  }
  throw new Error('Unsupported OCI image manifest');
}
