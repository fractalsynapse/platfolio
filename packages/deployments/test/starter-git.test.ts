import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { createStarterGit } from '../src/starter-git.ts';

const git = promisify(execFile);
const date = '2026-12-05T22:00:00.000Z';
const content = 'services:\r\n  web:\r\n    build: .\r\n';
const digest = 'sha256:' + createHash('sha256').update(content).digest('hex');

test('the starter handoff copies the reviewed tree into a new root and refuses a changed destination', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'platfolio-git-handoff-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source');
  const target = join(root, 'target');
  const occupied = join(root, 'occupied');
  await mkdir(join(source, '.github', 'workflows'), { recursive: true });
  const gitAt = (cwd: string, args: string[]) => git('git', ['-C', cwd, ...args], {
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 'fixture',
      GIT_AUTHOR_EMAIL: 'tester@example.test', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'tester@example.test' },
  });
  await gitAt(source, ['init', '-q', '-b', 'main']);
  await writeFile(join(source, 'compose.yaml'), content);
  await writeFile(join(source, 'compose.first.yaml'), '# first\n');
  await writeFile(join(source, 'compose.second.yaml'), '# second\n');
  await writeFile(join(source, 'environment.yaml'), 'variables: {}\n');
  await symlink('compose.yaml', join(source, 'linked-compose.yaml'));
  await writeFile(join(source, '.github', 'workflows', 'build.yaml'), 'name: Build\n');
  await gitAt(source, ['add', '.']);
  await gitAt(source, ['commit', '-qm', 'Released source']);
  const commit = (await gitAt(source, ['rev-parse', 'HEAD'])).stdout.trim();
  await writeFile(join(source, 'compose.yaml'), '# unpublished change\n' + content);
  await gitAt(source, ['commit', '-qam', 'After the release']);
  await gitAt(root, ['init', '-q', '--bare', 'target']);
  await gitAt(root, ['clone', '-q', '--bare', 'source', 'occupied']);
  const snapshot = createStarterGit({ fixtureFileRemotes: true });
  const released = { source: pathToFileURL(source).href, commit, composePath: 'compose.yaml', composeDigest: digest, reviewedAt: date };
  const prepared = await snapshot.inspect(released);
  assert.deepEqual(prepared.workflows, ['.github/workflows/build.yaml']);
  assert.equal(prepared.compose, content);
  const materials = await snapshot.readMaterials({ ...released,
    overrides: ['compose.second.yaml', 'compose.first.yaml'], inventory: 'environment.yaml' });
  assert.deepEqual(materials.inputs.map(({ path }) => path),
    ['compose.yaml', 'compose.second.yaml', 'compose.first.yaml', 'environment.yaml']);
  assert.equal(materials.inputs[0]?.digest, digest);
  assert.deepEqual(materials.workflows.map(({ path }) => path), prepared.workflows);
  await assert.rejects(snapshot.readMaterials({ ...released, overrides: ['compose.yaml'] }), /distinct starter file paths/);
  await assert.rejects(snapshot.readMaterials({ ...released, overrides: ['linked-compose.yaml'] }), /regular files/);
  await assert.rejects(snapshot.readMaterials({ ...released, overrides: ['../compose.yaml'] }), /distinct starter file paths/);
  await assert.rejects(snapshot.inspect({ ...released, composeDigest: 'sha256:' + '0'.repeat(64) }), /Compose file.*digest/);
  const destination = { url: pathToFileURL(target).href, branch: 'main' };
  const result = await snapshot.publish(released, prepared, destination);
  assert.equal(result.commit, prepared.commit);
  assert.deepEqual(await snapshot.publish(released, prepared, destination), result);
  assert.equal((await gitAt(target, ['show', 'refs/heads/main:compose.yaml'])).stdout, content);
  assert.equal((await gitAt(target, ['rev-list', '--count', 'refs/heads/main'])).stdout.trim(), '1');
  await assert.rejects(snapshot.publish(released, prepared, { url: pathToFileURL(occupied).href, branch: 'main' }), /branch already has commits/);
  assert.notEqual((await gitAt(occupied, ['rev-parse', 'refs/heads/main'])).stdout.trim(), prepared.commit);
});
