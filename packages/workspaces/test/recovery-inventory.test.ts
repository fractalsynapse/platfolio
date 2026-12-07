import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { captureSpokeRecovery } from '../src/recovery-bundle.ts';
import { publishRecoveryInventory, recoveryInventoryReader } from '../src/recovery-inventory.ts';
import { spokeRecoveryStatus } from '../src/recovery-status.ts';

test('an owner publishes current verification evidence without disclosing archive contents or paths', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-recovery-inventory-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const workspace = 'owner-workspace';
  const archiveKey = randomBytes(32);
  const keys = generateKeyPairSync('ed25519');
  const signer = join(directory, 'signer');
  const inventory = join(directory, 'inventory.json');
  await writeFile(signer, keys.privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  const publicKey = keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
  const image = 'sha256:' + 'a'.repeat(64);
  const save = (owner: string) => captureSpokeRecovery(directory, {
    workspace: owner, project: 'source-project-internal-name', uncovered: ['Internal mount path'],
    images: { database: image, identity: image, vault: image, registry: image },
  }, archiveKey, () => ({ stream: Readable.from(['Private user data']), done: Promise.resolve() }), async () => {});
  const original = await save(workspace);
  const another = await save(workspace);
  await save('another-workspace');
  const damaged = await save(workspace);
  await writeFile(join(directory, damaged.id, 'vault.enc'), 'invalid');
  const checked = await publishRecoveryInventory(directory, workspace, archiveKey, signer, inventory);
  assert.equal(checked.verified, 2);
  assert.equal(checked.unverified, 2);
  const file = await readFile(inventory, 'utf8');
  for (const stale of ['Private user data', 'Internal mount path', 'source-project-internal-name', image]) assert.ok(!file.includes(stale));

  const read = recoveryInventoryReader(workspace, inventory, publicKey);
  await assert.rejects(recoveryInventoryReader('another-workspace', inventory, publicKey)(new Date()), /authenticity or workspace/);
  await assert.rejects(read(new Date(Date.parse(checked.observedAt) - 1)), /authenticity or workspace/);
  const clock = () => new Date(Date.parse(checked.observedAt) + 2 * 86400_000);
  const service = spokeRecoveryStatus(workspace, inventory, publicKey, clock);
  const initial = await service.list(undefined, 1);
  const firstCursor = initial.body.nextCursor!;
  assert.ok(firstCursor);
  const next = await service.list(firstCursor, 1);
  assert.deepEqual(new Set([...initial.body.items, ...next.body.items].map(({ id }) => id)), new Set([original.id, another.id]));
  assert.equal(initial.body.items[0]?.evidence?.[0]?.freshness, 'stale');
  const covered = await service.status();
  assert.equal(covered.body.policy.enabled, false);
  assert.ok(covered.body.gaps.some(({ code }) => code === 'provider_state_uncertain'));
  assert.equal(covered.body.lastVerifiedAt, checked.observedAt);
  assert.ok(covered.body.potentialDataLossSince);

  const target = { id: randomUUID(), pointId: original.id, project: 'fresh-destination', digest: 'sha256:' + 'f'.repeat(64),
    origin: 'http://127.50.60.70:7010', expiresAt: new Date(Date.now() + 60_000).toISOString() };
  const publishTarget = (override: Partial<typeof target>) => publishRecoveryInventory(directory, workspace, archiveKey, signer, inventory, {
    target: { ...target, ...override },
  });
  await assert.rejects(publishTarget({ origin: 'http://127.outside.test:7010' }));
  await assert.rejects(publishTarget({ pointId: damaged.id }), /failed verification/);
  await publishTarget({});
  const fresh = spokeRecoveryStatus(workspace, inventory, publicKey);
  assert.deepEqual((await fresh.handoff(original.id, target.id))?.target, target);
  assert.equal(await fresh.handoff(another.id, target.id), undefined);
  assert.equal(await service.handoff(original.id, target.id), undefined, 'an expired target does not invalidate the backup inventory');

  await writeFile(inventory, file.replace(original.id, damaged.id));
  await assert.rejects(read(new Date()), /authenticity or workspace/);
  assert.deepEqual((await service.list(undefined, 1)).body.items, []);
  assert.equal((await service.status()).body.lastVerifiedAt, undefined);
});
