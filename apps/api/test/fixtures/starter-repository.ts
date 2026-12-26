import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { KernelContext } from '@platfolio/kernel';
import { githubFixtureCreatedRepo, githubFixtureRepo } from '../../../control-plane/test/fixtures-github-connection.ts';
import { draftCompose } from './compose-draft.ts';

const execute = promisify(execFile);
const sourceRepo = 'platfolio-fixtures/starter-template';
const workflow = '.github/workflows/build.yaml';
const workflowText = 'name: Build\non: workflow_dispatch\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: docker compose config --quiet\n';

export async function starterRepositoryFixture(directory: string, store: KernelContext['store'], teamId: string) {
  const source = join(directory, 'starter-source');
  const target = join(directory, 'starter-target');
  const organizationTarget = join(directory, 'organization-starter-target');
  const bin = join(directory, 'starter-bin');
  const env = { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'owner@fixture.test', GIT_COMMITTER_NAME: 'Fixture',
    GIT_COMMITTER_EMAIL: 'owner@fixture.test' };
  const { stdout: realGit } = await execute('which', ['git'], { env });
  const git = async (cwd: string, ...args: string[]) => (await execute(realGit.trim(), args, { cwd, env })).stdout;
  await mkdir(join(source, '.github', 'workflows'), { recursive: true });
  await mkdir(bin);
  await Promise.all([writeFile(join(source, 'compose.yaml'), draftCompose), writeFile(join(source, workflow), workflowText)]);
  await git(source, 'init', '-q', '-b', 'main');
  await git(source, 'add', '.');
  await git(source, 'commit', '-qm', 'Released starter');
  const commit = (await git(source, 'rev-parse', 'HEAD')).trim();
  await git(directory, 'init', '-q', '--bare', target);
  await git(directory, 'init', '-q', '--bare', organizationTarget);
  // Exercise the real Git adapter against bare repositories without accessing GitHub.
  const remotes = Object.fromEntries([[sourceRepo, source], [githubFixtureRepo, target], [githubFixtureCreatedRepo, organizationTarget]]
    .map(([repo, path]) => ['https://github.com/' + repo + '.git', pathToFileURL(path!).href]));
  await writeFile(join(bin, 'git'), '#!' + process.execPath + '\n' +
    'const { spawnSync } = require("node:child_process");\n' +
    'const remotes = ' + JSON.stringify(remotes) + ';\n' +
    'const args = process.argv.slice(2).map((arg) => {\n' +
    '  if (arg.startsWith("https://") && !remotes[arg]) process.exit(2);\n' +
    '  return remotes[arg] || arg;\n' +
    '});\n' +
    'const child = spawnSync(' + JSON.stringify(realGit.trim()) + ', args, { stdio: "inherit" });\n' +
    'process.exit(child.status ?? 2);\n', { mode: 0o700 });
  const platform = await store.createMarketplacePlatform(teamId, {
    slug: 'fixture-source-starter', title: 'Starter Web source', variant: 'starter-template',
  });
  assert.ok(platform.ok);
  const descriptor = { platformId: platform.value.id, version: '0.1.0',
    source: { repo: sourceRepo, revision: commit }, installer: 'compose-source@1' as const, images: [] };
  assert.equal(await store.publishMarketplacePlatformRelease(teamId, descriptor), 'created');
  const now = new Date().toISOString();
  const publications = store.readMarketplaceCatalogPublications.bind(store);
  store.readMarketplaceCatalogPublications = async () => [...await publications(), {
    platform: platform.value, descriptor, visibility: 'published', publisher: 'fixture', summary: 'Start with source and CI.',
    releaseId: 'fixture-source-starter-0.1.0', firstPublishedAt: now, publishedAt: now, delivery: 'source',
    composeDigest: 'sha256:' + createHash('sha256').update(draftCompose).digest('hex'), acquisitions: 0,
  }];
  return {
    path: bin + ':' + process.env.PATH,
    async verify() {
      const ref = 'refs/heads/main';
      for (const repo of [target, organizationTarget]) {
        assert.equal((await git(repo, 'rev-parse', ref + '^{tree}')).trim(), (await git(source, 'rev-parse', commit + '^{tree}')).trim());
        assert.equal(await git(repo, 'show', ref + ':compose.yaml'), draftCompose);
        assert.equal(await git(repo, 'show', ref + ':' + workflow), workflowText);
        assert.equal((await git(repo, 'rev-list', '--count', ref)).trim(), '1');
      }
    },
  };
}
