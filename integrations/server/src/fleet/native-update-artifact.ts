import { fetchNativeRunnerAsset, nativePublisherForAsset, runnerDigest, type runnerNativeTrust, type RunnerSchemas } from './server-runner-wire.ts';

export type NativeUpdatePart = 'package' | 'signature';
export const nativeUpdateSize = { package: 134217728, signature: 64 } as const;
type Publishers = NonNullable<ReturnType<typeof runnerNativeTrust>>['publishers'];

export async function readNativeUpdatePart(response: Response, part: NativeUpdatePart) {
  const limit = nativeUpdateSize[part];
  const length = response.headers.get('Content-Length');
  if (!response.ok || !response.body || length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) {
    await response.body?.cancel();
    throw new Error('The reviewed native runner artifact is unavailable');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('The native runner artifact exceeds its size limit');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  if (!size || length !== null && Number(length) !== size || part === 'signature' && size !== limit) {
    throw new Error('The native runner artifact is incomplete');
  }
  return Buffer.concat(chunks, size);
}

/** The storage reader and its authority stay at the owning installation. */
export async function readNativeUpdateArtifact(pkg: RunnerSchemas['ServerRunnerNativePackage'], part: NativeUpdatePart,
  publishers: Publishers, request: typeof fetch) {
  const publisher = nativePublisherForAsset(publishers, pkg.publisherKeyId, pkg.artifact);
  if (!publisher) throw new Error('The native update uses an untrusted publisher or origin');
  const asset = new URL(pkg.artifact + (part === 'signature' ? '.sig' : ''));
  const response = await fetchNativeRunnerAsset(new URL(publisher.origin), asset, AbortSignal.timeout(120_000), request);
  const bytes = await readNativeUpdatePart(response, part);
  if (part === 'package' && runnerDigest(bytes) !== pkg.artifactDigest) throw new Error('The native update digest does not match');
  return bytes;
}
