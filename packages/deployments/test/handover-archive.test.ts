import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { strToU8, unzipSync, Zip, zipSync, ZipPassThrough } from 'fflate';
import { createAppHandoverArchive, verifyAppHandoverArchive } from '../src/handover-archive.ts';

const source = {
  '.env.example': '', 'README.md': 'Run on the approved destination.\n', 'compose.yaml': 'services: {}\n',
  'compose.pinned.yaml': 'services: {}\n', 'hosting.json': '{}\n', 'inputs.json': '[]\n',
  'release.json': '{}\n', 'backup.json': '{}\n', 'dns.json': '[]\n',
};
const digest = (bytes: Uint8Array) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');

test('the recipient verifies an exact ZIP using the approved digest and all included files', () => {
  const bundle = createAppHandoverArchive({ ...source, 'publisher-hosting.yaml': 'optional: true\n' });
  assert.equal(bundle.digest, digest(bundle.archive));
  const verified = verifyAppHandoverArchive(bundle.archive, bundle.digest);
  assert.deepEqual(Object.keys(verified).sort(), [...bundle.files, 'SHA256SUMS'].sort());
  assert.deepEqual(verified['compose.yaml'], strToU8(source['compose.yaml']));

  const different = createAppHandoverArchive({ ...source, 'compose.yaml': 'services: changed\n' });
  assert.throws(() => verifyAppHandoverArchive(different.archive, bundle.digest), /approved package digest/);
  assert.throws(() => verifyAppHandoverArchive(strToU8('not a ZIP'), bundle.digest), /approved package digest/);
});

test('a matching archive digest still requires complete checksums and the expected files', () => {
  const bundle = createAppHandoverArchive(source);
  const files = unzipSync(bundle.archive);
  const badChecksum = zipSync({ ...files, 'compose.yaml': strToU8('services: changed\n') });
  assert.throws(() => verifyAppHandoverArchive(badChecksum, digest(badChecksum)), /file checksums/);

  const incomplete = zipSync({ ...files, SHA256SUMS: strToU8('') });
  assert.throws(() => verifyAppHandoverArchive(incomplete, digest(incomplete)), /file checksums/);

  const missingFile = { ...files };
  delete missingFile['backup.json'];
  const missing = zipSync(missingFile);
  assert.throws(() => verifyAppHandoverArchive(missing, digest(missing)), /required files/);

  const extra = zipSync({ ...files, 'handover.dump': strToU8('Unexpected backup contents.') });
  assert.throws(() => verifyAppHandoverArchive(extra, digest(extra)), /unexpected or repeated file/);

  const chunks: Uint8Array[] = [];
  const zip = new Zip((error, bytes) => { assert.ifError(error); chunks.push(bytes); });
  for (const name of ['compose.yaml', 'compose.yaml']) {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    entry.push(strToU8(source['compose.yaml']), true);
  }
  zip.end();
  const duplicate = Buffer.concat(chunks);
  assert.throws(() => verifyAppHandoverArchive(duplicate, digest(duplicate)), /unexpected or repeated file/);
});
