import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createWriteStream, constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Writable, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { SpokeRecoveryIndexSchema, SpokeRecoveryManifestSchema } from '../../contracts/src/spoke-recovery-bundle.ts';

export const spokeRecoveryParts = ['database', 'identity', 'vault', 'registry', 'worker'] as const;
export type SpokeRecoveryPart = typeof spokeRecoveryParts[number];
type Index = ReturnType<typeof SpokeRecoveryIndexSchema.parse>;
export type SpokeRecoverySource = Pick<Index, 'workspace' | 'project' | 'images' | 'uncovered'>;
type Component = Index['archives'][SpokeRecoveryPart];
type ReadArchive = (part: SpokeRecoveryPart) => { stream: Readable; done: Promise<void> };
type WriteArchive = (part: SpokeRecoveryPart) => { stream: Writable; done: Promise<void> };
const format = 'platfolio-spoke-recovery-v1' as const;
const manifestFile = 'manifest.json';

function keyFor(key: Buffer, context: string) {
  if (key.length !== 32) throw new Error('Recovery needs a 32-byte owner key');
  return Buffer.from(hkdfSync('sha256', key, '', format + ':' + context, 32));
}

function sign(index: Index, key: Buffer) {
  return createHmac('sha256', keyFor(key, 'manifest')).update(JSON.stringify(index)).digest();
}

function archivePath(directory: string, part: SpokeRecoveryPart) {
  return join(directory, part + '.enc');
}

export async function loadSpokeRecoveryKey(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.mode & 0o077 || stat.size !== 32) {
      throw new Error('Use a private binary recovery key file with exactly 32 bytes');
    }
    return await file.readFile();
  } finally { await file.close(); }
}

export async function captureSpokeRecovery(directory: string, source: SpokeRecoverySource, key: Buffer,
  readArchive: ReadArchive, confirmSource: () => Promise<void>) {
  const id = randomUUID();
  const encryptionKey = keyFor(key, id);
  await mkdir(directory, { mode: 0o700, recursive: true });
  const custody = await lstat(directory);
  if (!custody.isDirectory() || custody.mode & 0o077) throw new Error('Choose an owner-only recovery directory');
  const partial = await mkdtemp(join(directory, '.pending-'));
  const archives: Partial<Index['archives']> = {};
  try {
    for (const part of spokeRecoveryParts) {
      const path = archivePath(partial, part);
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce).setAAD(Buffer.from(part));
      const copy = readArchive(part);
      await Promise.all([pipeline(copy.stream, cipher, createWriteStream(path, { flags: 'wx', mode: 0o600 })), copy.done]);
      archives[part] = { nonce: nonce.toString('hex'), tag: cipher.getAuthTag().toString('hex'), size: (await lstat(path)).size };
    }
    await confirmSource();
    const index = SpokeRecoveryIndexSchema.parse({ format, id, ...source, createdAt: new Date().toISOString(), archives });
    await writeFile(join(partial, manifestFile), JSON.stringify({ index, authentication: sign(index, key).toString('hex') }) + '\n', { mode: 0o600, flag: 'wx' });
    await rename(partial, join(directory, id));
    return index;
  } catch (error) {
    await rm(partial, { recursive: true, force: true });
    throw error;
  }
}

export async function readSpokeRecoveryIndex(directory: string, key: Buffer) {
  const path = join(directory, manifestFile);
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 16_384) throw new Error('Invalid recovery manifest file');
    const { index, authentication } = SpokeRecoveryManifestSchema.parse(JSON.parse(await file.readFile('utf8')));
    if (!timingSafeEqual(sign(index, key), Buffer.from(authentication, 'hex'))) throw new Error('Recovery manifest authentication failed');
    return index;
  } finally { await file.close(); }
}

async function decrypt(directory: string, name: SpokeRecoveryPart, member: Component, encryptionKey: Buffer, sink: Writable) {
  const path = archivePath(directory, name);
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size !== member.size) throw new Error('Unexpected recovery archive size');
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(member.nonce, 'hex'))
        .setAAD(Buffer.from(name)).setAuthTag(Buffer.from(member.tag, 'hex'));
      await pipeline(file.createReadStream({ autoClose: false }), decipher, sink);
    } finally { await file.close(); }
  } catch {
    sink.destroy();
    throw new Error('Recovery archive verification or restore failed for ' + name);
  }
}

export async function verifySpokeRecovery(directory: string, key: Buffer) {
  const index = await readSpokeRecoveryIndex(directory, key);
  const encryptionKey = keyFor(key, index.id);
  for (const part of spokeRecoveryParts) {
    await decrypt(directory, part, index.archives[part], encryptionKey, new Writable({ write(_chunk, _encoding, callback) { callback(); } }));
  }
  return index;
}

export async function restoreSpokeRecovery(directory: string, key: Buffer, accept: (index: Index) => Promise<WriteArchive>) {
  const index = await verifySpokeRecovery(directory, key);
  const encryptionKey = keyFor(key, index.id);
  const writeArchive = await accept(index);
  for (const part of spokeRecoveryParts) {
    const copy = writeArchive(part);
    // The source was authenticated before admitting this fresh target. A failed apply leaves it stopped.
    await Promise.all([decrypt(directory, part, index.archives[part], encryptionKey, copy.stream), copy.done]);
  }
  return index;
}

export function recoveryPathOutside(directory: string, candidate: string) {
  let current = candidate;
  for (;;) {
    if (current === directory) return false;
    const parent = dirname(current);
    if (parent === current) return true;
    current = parent;
  }
}
