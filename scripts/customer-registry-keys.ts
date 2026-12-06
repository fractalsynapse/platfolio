import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { link, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { artifactImages, artifactNamespace, type ArtifactImage } from '../apps/control-plane/src/marketplace-artifacts.ts';
import { IssuedPrivateRegistryKeySchema, PrivateRegistryKeySchema, SpokeCiRegistryKeyInputSchema,
  SpokeCiRegistryKeySchema, type PrivateRegistryReleaseStatus } from '../packages/contracts/src/customer-hosting-commands.ts';
import type { MarketplacePlatformAcquisition } from '../packages/contracts/src/marketplace-release.ts';
import { ManagedRegistryCredentialSchema, ManagedRegistryKeyInputSchema, registryTeamNamespace, type ManagedRegistryKey }
  from '../packages/contracts/src/spoke-registry-key.ts';
import { marketplaceRetainedReleaseId } from './customer-marketplace-copy.ts';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
type Key = ReturnType<typeof PrivateRegistryKeySchema.parse>;
type CiKey = ReturnType<typeof SpokeCiRegistryKeyInputSchema.parse>;
type StoredKey = { key?: Key; verifier: string; managed?: ManagedRegistryKey } & (
  { scope: string; namespace: string; images: ArtifactImage[]; repository?: never } |
  { key: Key; repository: string; namespace: string });
type Release = MarketplacePlatformAcquisition;
const deploymentId = /^deploy-[a-f0-9]{64}$/;

export function customerRegistryKeys(directory: string, team: string, status: (receipt: Release) => Promise<PrivateRegistryReleaseStatus>) {
  const root = join(directory, 'registry-keys');
  const teamNamespace = registryTeamNamespace(team);
  const path = (id: string) => join(root, id + '.json');
  const seedPath = join(root, 'deployment-seed');

  async function read(id: string): Promise<StoredKey | undefined> {
    if (!deploymentId.test(id) && !PrivateRegistryKeySchema.shape.id.safeParse(id).success) return;
    try {
      return JSON.parse(await readFile(path(id), 'utf8')) as StoredKey;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  async function records() {
    let files: string[];
    try { files = await readdir(root); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    const keys: StoredKey[] = [];
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const record = await read(file.slice(0, -5));
      if (record?.key) keys.push(record);
    }
    return keys.sort((a, b) => b.key!.createdAt.localeCompare(a.key!.createdAt));
  }

  async function list(receipt: Release) {
    const scope = marketplaceRetainedReleaseId(receipt);
    return (await records()).flatMap((record) =>
        !record.managed && record.repository === undefined && record.scope === scope && record.namespace.startsWith(teamNamespace + '/')
        ? [PrivateRegistryKeySchema.parse(record.key)] : []);
  }

  async function pullScope(receipt: Release) {
    const copy = await status(receipt);
    if (copy.state !== 'ready') return;
    const namespace = teamNamespace + '/' + artifactNamespace(receipt.release.platformId, receipt.release.version);
    const images = artifactImages({ origin: copy.registry }, namespace, copy.images.map(({ retained }) => retained));
    if (images.length) return { scope: marketplaceRetainedReleaseId(receipt), namespace, images };
  }

  async function persist(id: string, record: StoredKey, once = false) {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const temporary = path(randomUUID()) + '.tmp';
    try {
      await writeFile(temporary, JSON.stringify(record), { mode: 0o600, flag: 'wx', flush: true });
      if (once) {
        try { await link(temporary, path(id)); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false; throw error; }
      } else await rename(temporary, path(id));
      return true;
    } finally { await rm(temporary, { force: true }); }
  }

  async function create(receipt: Release, label: string) {
    const access = await pullScope(receipt);
    if (!access) return;
    const { password, ...key } = newKey(label);
    await persist(key.id, { ...access, key, verifier: digest(password) });
    return { ...key, password };
  }

  function newKey(label: string) {
    return IssuedPrivateRegistryKeySchema.parse({
      id: randomUUID(), createdAt: new Date().toISOString(), label, password: randomBytes(32).toString('base64url'),
    });
  }

  function ciRepository(repository: string) {
    return teamNamespace + '/projects/' + SpokeCiRegistryKeyInputSchema.shape.repository.parse(repository);
  }

  function ci(origin: URL) {
    const describe = (key: Key, repository: string) => SpokeCiRegistryKeySchema.parse({
      ...key, repository, image: origin.host + '/' + ciRepository(repository),
    });
    return {
      async list() {
        return (await records()).flatMap((record) =>
          record.managed || record.repository === undefined || record.namespace !== ciRepository(record.repository)
            ? [] : [describe(record.key, record.repository)]);
      },
      async create({ repository, label }: CiKey) {
        const { password, ...key } = newKey(label);
        const description = describe(key, repository);
        await persist(key.id, { key, repository, namespace: ciRepository(repository), verifier: digest(password) });
        return { ...description, password };
      },
      async revoke(id: string) {
        const record = await read(id);
        if (record?.managed || record?.repository === undefined || record.namespace !== ciRepository(record.repository)) return false;
        return remove(id);
      },
    };
  }

  const projects = teamNamespace + '/projects/';
  const managed = {
    async list() {
      return (await records()).flatMap((record) => record.managed && record.namespace.startsWith(teamNamespace + '/')
        ? [record.managed] : []);
    },
    async issue(input: { intent: unknown; requestDigest: string; receipt?: Release }) {
      const intent = ManagedRegistryKeyInputSchema.parse(input.intent);
      const expiresAt = new Date(intent.expiresAt).toISOString();
      if (Date.parse(expiresAt) <= Date.now()) return { status: 422 } as const;
      const hash = digest(teamNamespace + '\u0000' + input.requestDigest);
      const id = [hash.slice(0, 8), hash.slice(8, 12), '4' + hash.slice(13, 16), '8' + hash.slice(17, 20), hash.slice(20, 32)].join('-');
      const token = randomBytes(32).toString('base64url');
      const key = { id, label: 'Registry access', createdAt: new Date().toISOString() };
      let record: StoredKey;
      const { repository, access } = intent;
      const verifier = digest(token);
      if (input.receipt) {
        if (access !== 'pull') return { status: 422 } as const;
        const scope = await pullScope(input.receipt);
        const image = scope?.images.find(({ repo }) => repo === repository);
        if (!scope || !image) return { status: 422 } as const;
        record = { ...scope, images: [image], verifier, key, managed: { id, repository, access, expiresAt } };
      } else {
        if (repository.startsWith('platfolio/') && !repository.startsWith(projects)) return { status: 422 } as const;
        const qualified = repository.startsWith(projects) ? repository : projects + repository;
        if (qualified.length > 255 || qualified === projects) return { status: 422 } as const;
        record = { verifier, key, repository: qualified, namespace: qualified, managed: { id, repository: qualified, access, expiresAt } };
      }
      if (!await persist(id, record, true)) return { status: 409 } as const;
      return { status: 201, credential: ManagedRegistryCredentialSchema.parse({ key: record.managed, username: id, token }) } as const;
    },
    async revoke(id: string) {
      const record = await read(id);
      if (!record?.managed || !record.namespace.startsWith(teamNamespace + '/')) return false;
      if (!record.managed.revokedAt) await persist(id, { ...record, verifier: '', managed: {
        ...record.managed, revokedAt: new Date().toISOString(),
      } });
      return true;
    },
  };

  async function deploymentSeed() {
    try { return await readFile(seedPath); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    await mkdir(root, { recursive: true, mode: 0o700 });
    const temporary = seedPath + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temporary, randomBytes(32), { mode: 0o600, flag: 'wx', flush: true });
      try { await link(temporary, seedPath); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    } finally { await rm(temporary, { force: true }); }
    return readFile(seedPath);
  }

  async function deploymentCredential(access: { scope: string; namespace: string; images: ArtifactImage[] }) {
    const seed = await deploymentSeed();
    if (seed.length !== 32) throw new Error('The spoke registry deployment seed is invalid');
    const key = createHmac('sha256', seed).update(access.namespace).update('\0').update(access.scope).digest();
    const username = 'deploy-' + digest(access.namespace + '/' + access.scope);
    const password = key.toString('base64url');
    await persist(username, { ...access, verifier: digest(password) });
    return { username, password };
  }

  async function deployment(receipt: Release) {
    const access = await pullScope(receipt);
    if (!access) throw new Error('Verify the retained release before granting deployment access');
    return deploymentCredential(access);
  }

  async function buildDeployment(buildId: string, namespace: string, images: ArtifactImage[]) {
    if (!namespace.startsWith(projects) || images.some(({ repo }) => !repo.startsWith(namespace + '/'))) {
      throw new Error('The source images must be in the app registry namespace');
    }
    return deploymentCredential({ scope: 'source-build:' + buildId, namespace, images });
  }

  async function revoke(receipt: Release, id: string) {
    const record = await read(id);
    if (!record?.key || record.managed || record.repository !== undefined || record.scope !== marketplaceRetainedReleaseId(receipt) ||
      !record.namespace.startsWith(teamNamespace + '/')) return false;
    return remove(id);
  }

  async function remove(id: string) {
    try { await unlink(path(id)); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    return true;
  }

  async function authorize(authorization: string | undefined) {
    if (!authorization?.startsWith('Basic ') || authorization.length > 172) return;
    const match = /^([0-9a-f-]{36}|deploy-[a-f0-9]{64}):([a-zA-Z0-9_-]{43})$/.exec(Buffer.from(authorization.slice(6), 'base64').toString('utf8'));
    if (!match) return;
    const record = await read(match[1]!);
    if (!record || !/^[a-f0-9]{64}$/.test(record.verifier) ||
        !timingSafeEqual(Buffer.from(record.verifier, 'hex'), Buffer.from(digest(match[2]!), 'hex'))) return;
    if (record.managed && (record.managed.revokedAt || Date.parse(record.managed.expiresAt) <= Date.now())) return;
    if (record.managed && record.repository !== undefined) {
      if (record.repository.startsWith(projects) && record.repository === record.namespace && record.managed.repository === record.repository) {
        return { operation: 'ci' as const, repository: record.repository, readOnly: record.managed.access === 'pull' };
      }
      return;
    }
    if (record.repository !== undefined) return record.namespace === ciRepository(record.repository)
      ? { operation: 'ci' as const, repository: record.namespace } : undefined;
    if (!record.namespace.startsWith(teamNamespace + '/')) return;
    return { operation: 'pull' as const, namespace: record.namespace, images: record.images };
  }

  return { list, create, revoke, authorize, deployment, buildDeployment, ci, managed };
}
