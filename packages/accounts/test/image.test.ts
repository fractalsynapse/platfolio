import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { normalizeAvatar } from '../src/image.ts';

test('avatars have bounded decoded size and no uploaded metadata', async () => {
  const input = await sharp({
    create: { width: 400, height: 200, channels: 3, background: '#254582' },
  }).withExif({ IFD0: { Artist: 'Private fixture metadata' } }).png().toBuffer();
  const webp = await normalizeAvatar(input, 'image/png');
  assert.ok(webp);
  const metadata = await sharp(webp).metadata();
  assert.equal(metadata.format, 'webp');
  assert.equal(metadata.width, metadata.height);
  assert.ok(metadata.width <= 256);
  assert.equal(metadata.exif, undefined);
  assert.equal(await normalizeAvatar(input, 'image/jpeg'), undefined);
  assert.equal(await normalizeAvatar(Buffer.from('<svg/>'), 'image/png'), undefined);
  assert.equal(await normalizeAvatar(Buffer.alloc(1_048_577), 'image/png'), undefined);
});
