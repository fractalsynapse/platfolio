import assert from 'node:assert/strict';
import test from 'node:test';
import { readPublicSourceRelease, type SourceReleaseSelection } from '../../../packages/deployments/src/github-source-release.ts';

const selection: SourceReleaseSelection = {
  repository: 'platfolio-fixtures/starter', repositoryId: 42, commit: '3'.repeat(40), tag: '0.1.0',
  composePath: 'compose.yaml', overrides: ['compose.prod.yaml'], profiles: ['web'],
};
const build = '.github/workflows/build.yaml';
const second = '.github/workflows/release.yaml';
const workflow = Buffer.from([
  'run-name: Platfolio build ${{ inputs.build_id }}',
  'on:', '  workflow_dispatch:', '    inputs:',
  '      build_id: { required: true, type: string }',
  '      source_commit: { required: true, type: string }',
].join('\n'));

test('public starter evidence binds the numeric repository, exact tag, files, and eligible workflow', async () => {
  const publicRepo = { id: selection.repositoryId, full_name: selection.repository, visibility: 'public', private: false };
  let repo = publicRepo;
  let commit = selection.commit;
  let reads = 0;
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(new Headers(init?.headers).has('authorization'), false);
    assert.equal(init?.redirect, 'error');
    if (url.pathname === '/repos/' + selection.repository) return Response.json(repo);
    assert.equal(url.pathname, '/repos/' + selection.repository + '/git/ref/tags/' + selection.tag);
    return Response.json({ ref: 'refs/tags/' + selection.tag, object: { type: 'commit', sha: commit } });
  };
  const item = (path: string, bytes = workflow) => ({ path, digest: 'sha256:' + 'a'.repeat(64), bytes });
  const git = {
    async readMaterials(input: { commit: string; overrides: string[] }) {
      assert.equal(input.commit, selection.commit);
      assert.deepEqual(input.overrides, selection.overrides);
      reads++;
      return { inputs: [item(selection.composePath), item(selection.overrides[0]!)],
        workflows: [item(build), item(second, Buffer.from('name: Review only'))] };
    },
  };
  const evidence = await readPublicSourceRelease(selection, request, git);
  assert.equal(evidence?.publicationWorkflow, build);
  assert.equal(evidence?.compose.path, selection.composePath);
  assert.deepEqual(evidence?.overrides.map(({ path }) => path), selection.overrides);
  assert.deepEqual(evidence?.workflows.map(({ path }) => path), [build, second]);
  assert.equal(evidence?.workflows.some((file) => 'bytes' in file), false);
  assert.equal(await readPublicSourceRelease({ ...selection, publicationWorkflow: second }, request, git), undefined);
  repo = { ...publicRepo, id: 43 };
  assert.equal(await readPublicSourceRelease(selection, request, git), undefined);
  repo = publicRepo;
  commit = '4'.repeat(40);
  assert.equal(await readPublicSourceRelease(selection, request, git), undefined);
  assert.equal(reads, 2);
});
