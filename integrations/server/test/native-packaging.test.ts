import assert from 'node:assert/strict';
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
