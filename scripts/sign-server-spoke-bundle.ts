import { createPrivateKey, sign, createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import type { Bundle } from '../integrations/server/src/runner/compose.ts';

/** Sign approved installer metadata locally. This command never publishes an artifact. */
const [input, signer, output, address] = process.argv.slice(2);
if (!input || !signer || !output || !address) throw new Error('Pass the reviewed installer JSON, private PEM path, output path and artifact HTTPS address');
const url = new URL(address);
assert(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash);
assert.equal((await stat(signer)).mode & 0o077, 0, 'Protect the release signing key file');
const payload = await readFile(input);
const bundle = JSON.parse(payload.toString('utf8')) as Bundle;
assert.equal(bundle.format, 1);
assert.equal(bundle.pin.releaseId, bundle.release);
assert.match(bundle.profileDigest, /^sha256:[0-9a-f]{64}$/);
assert(Object.keys(bundle.images).length === 6);
for (const name of ['api', 'site', 'identity', 'database', 'openbao', 'registry'] as const) {
  assert.match(bundle.images[name], /^[a-z0-9_.:/-]+@sha256:[0-9a-f]{64}$/);
}
for (const name of ['api', 'site', 'identity'] as const) {
  const reviewed = bundle.pin.images?.find(item => item.service === name || item.service === name + '-staging');
  assert(reviewed && bundle.images[name].endsWith('@' + reviewed.digest), 'Use the reviewed ' + name + ' image');
}
const key = createPrivateKey(await readFile(signer));
assert.equal(key.asymmetricKeyType, 'ed25519');
const bytes = JSON.stringify({ payload: payload.toString('base64url'), signature: sign(null, payload, key).toString('base64url') });
await writeFile(output, bytes, { flag: 'wx' });
console.log(JSON.stringify({ packageReleaseId: bundle.release, artifact: url.href, profileDigest: bundle.profileDigest,
  installerDigest: 'sha256:' + createHash('sha256').update(bytes).digest('hex') }));
