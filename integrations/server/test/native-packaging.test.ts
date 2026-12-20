import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { renderNativePublisherMigration } from '../runner/packaging/render-native-publisher-migration.ts';
import { runnerDigest, runnerFingerprint, runnerRawKey } from '../src/fleet/server-runner-wire.ts';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('native packages compile both executables for the supported CPU target', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-native-target-'));
  try {
    const bun = join(directory, 'capture-bun');
    await writeFile(bun, '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 });
    await writeFile(join(directory, 'dpkg-deb'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    await writeFile(join(directory, 'sha256sum'), '#!/bin/sh\ncat >/dev/null\n', { mode: 0o700 });
    await writeFile(join(directory, 'tar'), '#!/bin/sh\nprintf "verifier fixture"\n', { mode: 0o700 });
    const build = fileURLToPath(new URL('../runner/packaging/build.sh', import.meta.url));
    const architectureTargets = [['x86_64', 'bun-linux-x64-baseline'], ['arm64', 'bun-linux-arm64']] as const;
    for (const [architecture, target] of architectureTargets) {
      const args = execFileSync('sh', [build, '0.0.0', directory, architecture, 'deb'], {
        encoding: 'utf8', env: { ...process.env, PATH: directory + delimiter + process.env.PATH,
          BUN_BIN: bun, RUNNER_BINARY: '', CLI_BINARY: '', WORKSPACE_VERIFIER_ARCHIVE: join(directory, 'fixture.tar.gz') },
      }).split('\n');
      assert.deepEqual(args.filter(arg => arg.startsWith('integrations/server/src/runner/')), [
        'integrations/server/src/runner/main.ts', 'integrations/server/src/runner/native-cli.ts',
      ]);
      assert.deepEqual(args.filter(arg => arg.startsWith('--target=')), ['--target=' + target, '--target=' + target]);
    }
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});


test('publisher migration binds the exact DEB and replacement key to the reviewed issuer', async () => {
  const key = () => runnerRawKey(generateKeyPairSync('ed25519').publicKey);
  const previous = key();
  const replacement = key();
  const digest = runnerDigest('fixture DEB bytes');
  const version = '0.13.8';
  const api = 'https://staging.example.test';
  const base = 'https://release.example.test/' + version + '/';
  const target = { platform: 'debian-x86_64', artifact: base + 'runner.deb',
    launcher: base + 'runner.sh', launcherDigest: digest, artifactDigest: digest, protocol: 'server-runner-discovery-v1' };
  const distribution = { publisherKeyId: 'ed25519-' + runnerFingerprint(replacement).slice(7), targets: [target] };
  const script = await renderNativePublisherMigration(distribution, version, api, previous, replacement);
  assert.ok(script.includes("package_sha='" + digest.slice(7) + "'"));
  assert.ok(script.includes("issuer_api='" + api + "'"));
  assert.ok(script.includes("package_url='" + target.artifact + "'"));
  const check = { ...distribution, targets: [{ ...target, artifact: target.artifact.replace(version, '0.13.7') }] };
  await assert.rejects(renderNativePublisherMigration(check, version, api, previous, replacement));
  await assert.rejects(renderNativePublisherMigration(distribution, version, api, previous, key()));
});
