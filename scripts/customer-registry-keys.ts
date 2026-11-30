import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { artifactImages, artifactNamespace, type ArtifactImage } from '../apps/control-plane/src/marketplace-artifacts.ts';
import { IssuedPrivateRegistryKeySchema, PrivateRegistryKeySchema, type PrivateRegistryReleaseStatus } from '../packages/contracts/src/customer-hosting-commands.ts';
import type { MarketplacePlatformAcquisition } from '../packages/contracts/src/marketplace-release.ts';
import { marketplaceRetainedReleaseId } from './customer-marketplace-copy.ts';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
type Key = ReturnType<typeof PrivateRegistryKeySchema.parse>;
type StoredKey = { key: Key; verifier: string; scope: string; namespace: string; images: ArtifactImage[] };
type Release = MarketplacePlatformAcquisition;

export function customerRegistryKeys(directory: string, team: string, status: (receipt: Release) => Promise<PrivateRegistryReleaseStatus>) {
  const root = join(directory, 'registry-keys');
  const teamNamespace = 'platfolio/' + digest(team);
  const path = (id: string) => join(root, id + '.json');

  async function read(id: string): Promise<StoredKey | undefined> {
    if (!PrivateRegistryKeySchema.shape.id.safeParse(id).success) return;
    try {
      return JSON.parse(await readFile(path(id), 'utf8')) as StoredKey;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  async function list(receipt: Release) {
    let files: string[];
    try { files = await readdir(root); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const scope = marketplaceRetainedReleaseId(receipt);
    const keys: Key[] = [];
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const record = await read(file.slice(0, -5));
      if (record?.scope === scope && record.namespace.startsWith(teamNamespace + '/')) {
        keys.push(PrivateRegistryKeySchema.parse(record.key));
      }
    }
    return keys.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async function create(receipt: Release, label: string) {
    const copy = await status(receipt);
    if (copy.state !== 'ready') return;
    const namespace = teamNamespace + '/' + artifactNamespace(receipt.release.platformId, receipt.release.version);
    const images = artifactImages({ origin: copy.registry }, namespace, copy.images.map(({ retained }) => retained));
    if (images.length === 0) return;
    const { password, ...key } = IssuedPrivateRegistryKeySchema.parse({
      id: randomUUID(), createdAt: new Date().toISOString(), label, password: randomBytes(32).toString('base64url'),
    });
    const record: StoredKey = { key, verifier: digest(password), scope: marketplaceRetainedReleaseId(receipt), namespace, images };
    await mkdir(root, { recursive: true, mode: 0o700 });
    const temporary = path(key.id) + '.tmp';
    try {
      await writeFile(temporary, JSON.stringify(record), { mode: 0o600, flag: 'wx', flush: true });
      await rename(temporary, path(key.id));
    } finally { await rm(temporary, { force: true }); }
    return { ...key, password };
  }

  async function revoke(receipt: Release, id: string) {
    const record = await read(id);
    if (!record || record.scope !== marketplaceRetainedReleaseId(receipt) || !record.namespace.startsWith(teamNamespace + '/')) return false;
    try { await unlink(path(id)); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    return true;
  }

  async function authorize(authorization: string | undefined) {
    if (!authorization?.startsWith('Basic ') || authorization.length > 128) return;
    const match = /^([0-9a-f-]{36}):([a-zA-Z0-9_-]{43})$/.exec(Buffer.from(authorization.slice(6), 'base64').toString('utf8'));
    if (!match) return;
    const record = await read(match[1]!);
    if (!record || !record.namespace.startsWith(teamNamespace + '/') || !/^[a-f0-9]{64}$/.test(record.verifier) ||
        !timingSafeEqual(Buffer.from(record.verifier, 'hex'), Buffer.from(digest(match[2]!), 'hex'))) return;
    return { operation: 'pull' as const, namespace: record.namespace, images: record.images };
  }

  return { list, create, revoke, authorize };
}
