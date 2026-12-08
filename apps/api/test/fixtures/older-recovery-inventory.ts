import { createPrivateKey, sign } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { SpokeRecoveryInventoryEnvelopeSchema, SpokeRecoveryInventorySchema }
  from '../../../../packages/contracts/src/spoke-recovery-bundle.ts';

/** Exercise an overdue capture without advancing the host clock or editing an archive. */
export async function writeOlderRecoveryInventory(source: { inventory: string; secret: string }, output: string) {
  const { inventory } = SpokeRecoveryInventoryEnvelopeSchema.parse(JSON.parse(await readFile(source.inventory, 'utf8')));
  if (!inventory.points.length) throw new Error('Publish the fixture recovery copy first');
  const { target: _target, ...status } = inventory;
  const older = SpokeRecoveryInventorySchema.parse({ ...status, points: inventory.points.map((point) => ({
    ...point, capturedAt: new Date(Date.parse(point.capturedAt) - 60 * 60_000).toISOString(),
  })) });
  const secret = await readFile(source.secret);
  try {
    const signature = sign(null, Buffer.from(JSON.stringify(older)), createPrivateKey(secret)).toString('hex');
    await writeFile(output, JSON.stringify({ inventory: older, signature }), { mode: 0o640 });
  } finally { secret.fill(0); }
}
