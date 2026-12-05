import sharp from 'sharp';
import { avatarInputTypes, avatarLimit, type AvatarInputType } from '@platfolio/api-contract/avatars';

export async function normalizeAvatar(bytes: Uint8Array, contentType: AvatarInputType): Promise<Uint8Array | undefined> {
  if (!bytes.length || bytes.length > avatarLimit) return;
  try {
    const image = sharp(bytes, { limitInputPixels: 16_777_216, failOn: 'warning' });
    const metadata = await image.metadata();
    if (metadata.format !== avatarInputTypes[contentType] || (metadata.pages ?? 1) > 1) return;
    const size = Math.min(256, metadata.width, metadata.height);
    // Decode before re-encoding so uploaded metadata and embedded data are never served.
    return await image.autoOrient().resize(size, size, { fit: 'cover' }).webp().toBuffer();
  } catch {
    return;
  }
}
