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

// Linked images are fetched by the browser only. Reject credentials and active
// formats, and use the same strict decoder for profile and workspace uploads.
export async function workspaceLogo(input: string | null): Promise<string | null | undefined> {
  if (input === null) return null;
  if (input.startsWith('https://') && input.length <= 2048) {
    const url = URL.parse(input);
    return url && !url.username && !url.password && url.href.length <= 2048 ? url.href : undefined;
  }
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(input);
  if (!match) return;
  const bytes = Buffer.from(match[2]!, 'base64');
  if (bytes.toString('base64') !== match[2]) return;
  const image = await normalizeAvatar(bytes, match[1] as AvatarInputType);
  return image ? 'data:image/webp;base64,' + Buffer.from(image).toString('base64') : undefined;
}
