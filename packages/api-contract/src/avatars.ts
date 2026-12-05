export const avatarAssetPrefix = '/assets/profile-avatars';
export const avatarLimit = 1024 * 1024;
export const avatarInputTypes = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp' } as const;
export type AvatarInputType = keyof typeof avatarInputTypes;

export function avatarInputType(value: string | null): AvatarInputType | undefined {
  const media = value?.split(';')[0]?.trim().toLowerCase();
  return media && Object.hasOwn(avatarInputTypes, media) ? media as AvatarInputType : undefined;
}

export async function readBoundedBody(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!body) return null;
  const reader = body.getReader();
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return bytes.subarray(0, size);
      if (size + chunk.value.length > bytes.length) {
        await reader.cancel();
        return null;
      }
      bytes.set(chunk.value, size);
      size += chunk.value.length;
    }
  } finally {
    reader.releaseLock();
  }
}
