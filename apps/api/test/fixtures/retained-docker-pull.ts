import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);

export async function verifyRetainedDockerPull(directory: string, file: string, origin: string) {
  const { username, token, reference } = JSON.parse(await readFile(file, 'utf8')) as Record<string, string>;
  const host = new URL(origin).host;
  assert.ok(username && token && reference && reference.startsWith(host + '/'));
  await rm(file);
  const config = join(directory, 'registry-docker-config');
  await mkdir(config, { mode: 0o700 });
  const docker = (...args: string[]) => execute('docker', ['--config', config, ...args], { timeout: 60_000 });
  try {
    await assert.rejects(docker('image', 'inspect', reference), 'The test pull must start without this image');
    const login = spawn('docker', ['--config', config, 'login', host, '--username', username, '--password-stdin'],
      { stdio: ['pipe', 'ignore', 'ignore'] });
    const complete = new Promise<number | null>((done, reject) => { login.once('error', reject); login.once('close', done); });
    login.stdin.end(token + '\n');
    assert.equal(await complete, 0, 'Docker login against the spoke registry failed');
    await docker('pull', '--platform', 'linux/amd64', reference);
    const readBack = await docker('image', 'inspect', '--format', '{{json .RepoDigests}}', reference);
    assert.ok((JSON.parse(readBack.stdout) as string[]).includes(reference), 'The pulled image digest must match the saved receipt');
  } finally {
    await docker('image', 'remove', reference).catch(() => undefined);
    await rm(config, { recursive: true, force: true });
  }
}
