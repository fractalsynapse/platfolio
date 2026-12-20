import { readFile, stat, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { runnerDigest } from '../integrations/server/src/fleet/server-runner-wire.ts';
import { signServerWorkspacePayload } from './server-workspace-release.ts';

/** Sign approved installer metadata locally. This command never publishes an artifact. */
const [input, signer, output, address] = process.argv.slice(2);
if (!input || !signer || !output || !address) throw new Error('Pass the reviewed installer JSON, private PEM path, output path and artifact HTTPS address');
const url = new URL(address);
assert(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash);
assert.equal((await stat(signer)).mode & 0o077, 0, 'Protect the release signing key file');
const { bytes, bundle } = signServerWorkspacePayload(await readFile(input), await readFile(signer, 'utf8'));
await writeFile(output, bytes, { flag: 'wx' });
console.log(JSON.stringify({ packageReleaseId: bundle.release, artifact: url.href, profileDigest: bundle.profileDigest,
  installerDigest: runnerDigest(bytes) }));
