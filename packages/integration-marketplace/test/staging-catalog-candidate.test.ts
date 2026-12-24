import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { admissibleIntegration, memoryIntegrationState } from '../../contracts/src/integration-state.ts';
import { configuredStagingCatalogs } from '../src/staging-catalog-candidate.ts';

test('staging catalog intake binds the exact signed archive to the configured team and run', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'platfolio-catalog-intake-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const repository = 'platfolio-fixtures/library';
  const buildWorkflow = '.github/workflows/integration.yml';
  const version = '1.2.3-staging.42.1';
  const packageName = '@platfolio/library';
  const commit = 'a'.repeat(40);
  await writeFile(join(directory, 'index.mjs'), 'export default () => ({"marketplace-catalog": {handle(){}}});');
  await writeFile(join(directory, 'package.json'), JSON.stringify({
    name: packageName, version, repository: { url: 'git+https://github.com/' + repository + '.git' },
    platfolioIntegration: { format: 1, sdk: '1.0.0', entry: './index.mjs',
      marketplaceCatalog: { kind: 'library', title: 'Library' }, capabilities: [{
        name: 'marketplace-catalog', targets: [{ role: 'hub', process: 'api' }],
        permissions: [{ operation: 'serve-catalog', resource: 'catalog', access: 'execute' }],
      }],
    },
  }));
  const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--json'], { cwd: directory, encoding: 'utf8' }));
  const bytes = await readFile(join(directory, String(filename)));
  const digest = (input: string | Buffer) => 'sha256:' + createHash('sha256').update(input).digest('hex');
  const manifest = JSON.stringify({ format: 1, package: packageName, version, commit, runId: '42', attempt: 1, tarballDigest: digest(bytes) });
  const input = { receiptId: 'catalog-library-42-1', expectedManifestDigest: digest(manifest),
    catalog: { manifest, tarball: bytes.toString('base64') } };
  let successful = false;
  let attested = false;
  const request: typeof fetch = async url => {
    const path = new URL(String(url)).pathname;
    if (path === '/repos/' + repository + '/actions/runs/42/attempts/1') {
      return Response.json({ head_sha: commit, head_branch: 'staging', event: 'workflow_dispatch',
        path: buildWorkflow, conclusion: successful ? 'success' : 'failure', head_repository: { id: 789 } });
    }
    assert.equal(path, '/repos/' + repository + '/attestations/' + digest(manifest));
    return Response.json({ attestations: [{ bundle: {} }] });
  };
  const source = configuredStagingCatalogs({ installationId: 'preview', teamId: 'rehearsal',
    apiOrigin: 'https://preview.example.test', signers: { library: { repository, repositoryId: '789', buildWorkflow } },
  }, request, async (signer, build, signed, _bundle, trigger) => {
    assert.equal(signer.sourceRef, 'refs/heads/staging');
    assert.deepEqual(build, { commit, buildRunId: '42', buildAttempt: 1 });
    assert.equal(digest(signed), input.expectedManifestDigest);
    assert.equal(trigger, 'workflow_dispatch');
    return attested;
  });
  await assert.rejects(source.intake({ ...input, catalog: { ...input.catalog, tarball: 'YWJjZA==' } }), /package bytes/i);
  await assert.rejects(source.intake(input), /successful catalog build/i);
  successful = true;
  await assert.rejects(source.intake(input), /not attested/i);
  attested = true;
  const candidate = await source.intake(input);
  const state = memoryIntegrationState();
  const release = await state.retain(candidate.artifact, candidate.evidence);
  assert.equal(source.allows(candidate.evidence), true);
  assert.equal(source.allows({ ...candidate.evidence, installationId: 'production' }), false);
  assert.equal(admissibleIntegration('hub', { kind: 'workspace' }, release, undefined, true), false);
  assert.equal(admissibleIntegration('hub', { kind: 'team', teamId: 'foreign' }, release, undefined, true), false);
  assert.equal(admissibleIntegration('spoke', { kind: 'team', teamId: 'rehearsal' }, release, undefined, true), false);
  assert.equal(admissibleIntegration('hub', { kind: 'team', teamId: 'rehearsal' }, release, undefined, false), false);
  assert.equal(admissibleIntegration('hub', { kind: 'team', teamId: 'rehearsal' }, release, undefined, true), true);
  assert.deepEqual(await state.catalogPackages(), []);
});
