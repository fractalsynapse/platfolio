import { createPrivateKey, createPublicKey, randomUUID, sign, verify } from 'node:crypto';
import { constants } from 'node:fs';
import { open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { SpokeRecoveryIndexSchema, SpokeRecoveryInventoryEnvelopeSchema, SpokeRecoveryInventorySchema, spokeRecoveryInventoryLimit }
  from '../../contracts/src/spoke-recovery-bundle.ts';
import { readSpokeRecoveryIndex, verifySpokeRecovery } from './recovery-bundle.ts';

const maxSize = 1024 * 1024;
const pointId = SpokeRecoveryIndexSchema.shape.id;
export type RecoveryInventory = ReturnType<typeof SpokeRecoveryInventorySchema.parse>;
export type RecoveryTarget = NonNullable<RecoveryInventory['target']>;

async function readBounded(path: string, limit: number, privateFile = false) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > limit || (privateFile && (stat.mode & 0o077))) {
      throw new Error('Use a regular recovery file with the required permissions and size');
    }
    const data = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await file.read(data, 0, data.length, 0);
    if (bytesRead !== stat.size) throw new Error('Recovery file changed during read');
    return data.subarray(0, bytesRead);
  } finally { await file.close(); }
}

async function readSigningKey(signingKey: string) {
  const credential = await readBounded(signingKey, 8192, true);
  const signer = (() => { try { return createPrivateKey(credential); } finally { credential.fill(0); } })();
  if (signer.asymmetricKeyType !== 'ed25519') throw new Error('Use a private Ed25519 inventory signing key');
  return signer;
}

export async function ownerInventoryReader(workspace: string, output: string, signingKey: string) {
  const signer = await readSigningKey(signingKey);
  return recoveryInventoryReader(workspace, output, createPublicKey(signer).export({ format: 'der', type: 'spki' }).toString('base64'));
}

async function candidatesIn(directory: string) {
  return (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && pointId.safeParse(entry.name).success).map(({ name }) => name);
}

export async function listSpokeRecoveryEntries(directory: string, workspace: string, key: Buffer) {
  const points = [];
  for (const id of await candidatesIn(directory)) {
    const point = await readSpokeRecoveryIndex(join(directory, id), key).catch(() => undefined);
    if (point?.id === id && point.workspace === workspace) points.push(point);
  }
  return points.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

export async function recoverUnpublishedPoint(directory: string, workspace: string, key: Buffer, now: Date, cadence: number) {
  const candidates = await candidatesIn(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const cutoff = now.getTime() - cadence * 60_000;
  for (const id of candidates) {
    const path = join(directory, id);
    const index = await readSpokeRecoveryIndex(path, key).catch(() => undefined);
    if (index?.workspace !== workspace || index.id !== id || Date.parse(index.createdAt) <= cutoff || Date.parse(index.createdAt) > now.getTime()) continue;
    const checked = await verifySpokeRecovery(path, key).catch(() => undefined);
    if (checked?.id === id && checked.workspace === workspace) return checked;
  }
}

export async function publishRecoveryInventory(directory: string, workspace: string, archiveKey: Buffer, signingKey: string, output: string,
  options?: { verifiedPoint?: string; expiry?: () => Promise<number | undefined>; target?: RecoveryTarget }) {
  const signer = await readSigningKey(signingKey);
  const points: RecoveryInventory['points'] = [];
  let unverifiedCount = 0;
  for (const id of await candidatesIn(directory)) {
    try {
      const point = await verifySpokeRecovery(join(directory, id), archiveKey);
      if (point.id !== id || point.workspace !== workspace) throw new Error('Recovery point scope differs');
      points.push({ id: point.id, capturedAt: point.createdAt, uncoveredCount: point.uncovered.length });
    } catch { unverifiedCount++; }
  }
  points.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt) || a.id.localeCompare(b.id));
  const requested = options?.verifiedPoint ?? options?.target?.pointId;
  if (requested && !points.some(({ id }) => id === requested)) {
    throw new Error('The new recovery copy failed verification');
  }
  const expireBefore = await options?.expiry?.();
  const expired = expireBefore !== undefined ? points.filter(({ id, capturedAt }) =>
    id !== requested && Date.parse(capturedAt) < expireBefore) : [];
  const expiredIds = new Set(expired.map(({ id }) => id));
  const retained = points.filter(({ id }) => !expiredIds.has(id)).slice(0, spokeRecoveryInventoryLimit);
  if (options?.target && (!retained.some(({ id }) => id === options.target?.pointId) ||
    Date.parse(options.target.expiresAt) <= Date.now())) throw new Error('The reviewed recovery target expired or its point is unavailable');
  const inventory = SpokeRecoveryInventorySchema.parse({ format: 'platfolio-spoke-recovery-inventory-v1', workspace,
    observedAt: new Date().toISOString(), unverifiedCount, points: retained, ...(options?.target ? { target: options.target } : {}) });
  const signature = sign(null, Buffer.from(JSON.stringify(inventory)), signer).toString('hex');
  const partial = join(dirname(output), '.pending-inventory-' + randomUUID());
  try {
    await writeFile(partial, JSON.stringify({ inventory, signature }) + '\n', { mode: 0o640, flag: 'wx' });
    await rename(partial, output);
  } finally { await rm(partial, { force: true }); }
  for (const point of expired) await rm(join(directory, point.id), { recursive: true });
  return { observedAt: inventory.observedAt, verified: retained.length, unverified: unverifiedCount };
}

export function recoveryInventoryReader(workspace: string, path: string, publicKey: string) {
  const verifier = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
  if (verifier.asymmetricKeyType !== 'ed25519') throw new Error('Use an Ed25519 inventory verification key');
  return async (now: Date) => {
    const { inventory, signature } = SpokeRecoveryInventoryEnvelopeSchema.parse(JSON.parse((await readBounded(path, maxSize)).toString('utf8')));
    const time = Date.parse(inventory.observedAt);
    if (inventory.workspace !== workspace || time > now.getTime() ||
        inventory.points.some((point) => Date.parse(point.capturedAt) > time) || (inventory.target &&
          (!inventory.points.some(({ id }) => id === inventory.target?.pointId) ||
            Date.parse(inventory.target.expiresAt) - time > 30 * 60_000)) ||
        !verify(null, Buffer.from(JSON.stringify(inventory)), verifier, Buffer.from(signature, 'hex'))) {
      throw new Error('Inventory authenticity or workspace does not match');
    }
    return inventory;
  };
}
