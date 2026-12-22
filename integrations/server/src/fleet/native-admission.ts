import { createHash } from 'node:crypto';
import { z } from 'zod';

const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const filename = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/);

export const nativeAdmissionFilename = 'server-native-admission.json';
export const nativeAdmissionEvidence = z.strictObject({
  purpose: z.literal('platfolio.server.native-admission.v1'),
  descriptorDigest: digest,
  assets: z.record(filename, z.strictObject({ digest, signatureDigest: digest })),
});

/** The staged package and its detached signature are verified in the signing workflow. */
export async function streamedNativeDigest(response: Response, limit: number, write?: (bytes: Uint8Array) => Promise<void>) {
  const length = response.headers.get('content-length');
  if (!response.ok || !response.body || length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) {
    await response.body?.cancel();
    return;
  }
  const hash = createHash('sha256');
  let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) return;
      hash.update(value);
      if (write) await write(value);
    }
    if (size && (length === null || size === Number(length))) return 'sha256:' + hash.digest('hex');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
