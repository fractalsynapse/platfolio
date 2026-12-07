import { createPrivateKey, createPublicKey, randomUUID, sign, verify } from 'node:crypto';
import { constants } from 'node:fs';
import { open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { SpokeRecoveryIndexSchema, SpokeRecoveryInventoryEnvelopeSchema, SpokeRecoveryInventorySchema }
  from '../../contracts/src/spoke-recovery-bundle.ts';
import { verifySpokeRecovery } from './recovery-bundle.ts';

const maxSize = 512 * 1024;
const pointId = SpokeRecoveryIndexSchema.shape.id;
export type RecoveryInventory = ReturnType<typeof SpokeRecoveryInventorySchema.parse>;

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

export async function publishRecoveryInventory(directory: string, workspace: string, archiveKey: Buffer, signingKey: string, output: string) {
  const credential = await readBounded(signingKey, 8192, true);
  const signer = (() => { try { return createPrivateKey(credential); } finally { credential.fill(0); } })();
  if (signer.asymmetricKeyType !== 'ed25519') throw new Error('Use a private Ed25519 inventory signing key');
  const candidates = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && pointId.safeParse(entry.name).success);
  if (candidates.length > 1000) throw new Error('Keep at most 1000 points in the selected recovery store');
  const points: RecoveryInventory['points'] = [];
  let unverifiedCount = 0;
  for (const candidate of candidates) {
    try {
      const point = await verifySpokeRecovery(join(directory, candidate.name), archiveKey);
      if (point.id !== candidate.name || point.workspace !== workspace) throw new Error('Recovery point scope differs');
      points.push({ id: point.id, capturedAt: point.createdAt, uncoveredCount: point.uncovered.length });
    } catch { unverifiedCount++; }
  }
  points.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt) || a.id.localeCompare(b.id));
  const inventory = SpokeRecoveryInventorySchema.parse({ format: 'platfolio-spoke-recovery-inventory-v1', workspace,
    observedAt: new Date().toISOString(), unverifiedCount, points });
  const signature = sign(null, Buffer.from(JSON.stringify(inventory)), signer).toString('hex');
  const partial = join(dirname(output), '.pending-inventory-' + randomUUID());
  try {
    await writeFile(partial, JSON.stringify({ inventory, signature }) + '\n', { mode: 0o640, flag: 'wx' });
    await rename(partial, output);
  } finally { await rm(partial, { force: true }); }
  return { observedAt: inventory.observedAt, verified: points.length, unverified: unverifiedCount };
}

export function recoveryInventoryReader(workspace: string, path: string, publicKey: string) {
  const verifier = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
  if (verifier.asymmetricKeyType !== 'ed25519') throw new Error('Use an Ed25519 inventory verification key');
  return async (now: Date) => {
    const { inventory, signature } = SpokeRecoveryInventoryEnvelopeSchema.parse(JSON.parse((await readBounded(path, maxSize)).toString('utf8')));
    const time = Date.parse(inventory.observedAt);
    if (inventory.workspace !== workspace || time > now.getTime() ||
        inventory.points.some((point) => Date.parse(point.capturedAt) > time) ||
        !verify(null, Buffer.from(JSON.stringify(inventory)), verifier, Buffer.from(signature, 'hex'))) {
      throw new Error('Inventory authenticity or workspace does not match');
    }
    return inventory;
  };
}
