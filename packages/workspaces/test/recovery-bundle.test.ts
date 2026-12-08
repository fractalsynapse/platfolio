import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { test } from 'node:test';
import { captureSpokeRecovery, restoreSpokeRecovery, spokeRecoveryParts, verifySpokeRecovery } from '../src/recovery-bundle.ts';

test('the owner can verify and restore all encrypted spoke components before admitting a target', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-recovery-bundle-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const key = randomBytes(32);
  const image = 'sha256:' + 'a'.repeat(64);
  const source = { workspace: 'fixture-workspace', project: 'local-test-source', uncovered: ['apps on separate hosting projects'], images: {
    database: image, identity: image, vault: image, registry: image,
  } };
  const read = (part: string) => ({ stream: Readable.from(['private capture of ' + part]), done: Promise.resolve() });
  const point = await captureSpokeRecovery(directory, source, key, read, async () => {});
  const bundle = join(directory, point.id);
  const sealed = join(bundle, 'vault.enc');
  const contents = await readFile(sealed);
  assert.ok(!contents.includes('private capture of vault'));
  assert.deepEqual(await verifySpokeRecovery(bundle, key), point);
  await assert.rejects(verifySpokeRecovery(bundle, randomBytes(32)), /authentication failed/);
  let admitted = 0;
  const restored: Record<string, string> = {};
  const accept = async () => {
    admitted++;
    return (part: string) => ({ done: Promise.resolve(), stream: new Writable({ write(bytes: Buffer, _encoding, next) {
      restored[part] = (restored[part] ?? '') + bytes.toString();
      next();
    } }) });
  };
  const corrupted = Buffer.from(contents);
  corrupted[0] = corrupted[0]! ^ 1;
  await writeFile(sealed, corrupted);
  await assert.rejects(restoreSpokeRecovery(bundle, key, accept), /verification.*vault/);
  assert.equal(admitted, 0);
  await writeFile(sealed, contents);
  assert.deepEqual(await restoreSpokeRecovery(bundle, key, accept), point);
  assert.equal(admitted, 1);
  assert.deepEqual(restored, Object.fromEntries(spokeRecoveryParts.map((part) => [part, 'private capture of ' + part])));
  await assert.rejects(captureSpokeRecovery(directory, source, key, read, async () => { throw new Error('source changed'); }), /changed/);
  assert.deepEqual(await readdir(directory), [point.id]);
});
