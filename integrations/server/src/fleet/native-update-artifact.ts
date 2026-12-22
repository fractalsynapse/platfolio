import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { streamedNativeDigest } from './native-admission.ts';
import { fetchNativeRunnerAsset, nativePublisherForAsset, type runnerNativeTrust, type RunnerSchemas } from './server-runner-wire.ts';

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
export async function stageNativeUpdateArtifact(pkg: RunnerSchemas['ServerRunnerNativePackage'], part: NativeUpdatePart,
  publishers: Publishers, request: typeof fetch) {
  const publisher = nativePublisherForAsset(publishers, pkg.publisherKeyId, pkg.artifact);
  if (!publisher) throw new Error('The native update uses an untrusted publisher or origin');
  const asset = new URL(pkg.artifact + (part === 'signature' ? '.sig' : ''));
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-native-update-'));
  try {
    const path = join(directory, 'asset');
    const file = await open(path, 'wx+', 0o600);
    try {
      // The runtime is Linux. Unlink immediately so cancellation, crashes and
      // discarded grants cannot leave private packages on disk.
      await rm(path);
      const response = await fetchNativeRunnerAsset(new URL(publisher.origin), asset, AbortSignal.timeout(120_000), request);
      const digest = await streamedNativeDigest(response, nativeUpdateSize[part], chunk => file.writeFile(chunk));
      const { size } = await file.stat();
      if (!digest || part === 'signature' && size !== nativeUpdateSize.signature) throw new Error('The native runner artifact is incomplete');
      if (part === 'package' && digest !== pkg.artifactDigest) throw new Error('The native update digest does not match');
      return { size, stream: () => Readable.toWeb(file.createReadStream({ start: 0 }), {
        strategy: { highWaterMark: 64 * 1024, size: (chunk: Uint8Array) => chunk.byteLength },
      }) as ReadableStream<Uint8Array>,
        close: () => file.close() };
    } catch (error) {
      await file.close();
      throw error;
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
