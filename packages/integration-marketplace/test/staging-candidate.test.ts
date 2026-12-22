import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { packIntegration } from '../../../scripts/integration-release.ts';
import { candidateDigest, configuredStagingCandidates, type CandidateManifest, type StagingCandidatePolicy } from '../src/staging-candidate.ts';

test('candidate intake binds the receipt, attestation, validation run and exact integration bytes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'stage-candidate-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sha = 'a'.repeat(40);
  const packed = await packIntegration('server', '0.0.0-staging.42.1', sha, dir);
  const tarball = await readFile(join(dir, packed.file));
  const scope = { repository: 'platfolio-fixtures/candidate', repositoryId: '2026', sourceRef: 'refs/heads/staging',
    buildWorkflow: '.github/workflows/integration.yml', validationWorkflow: '.github/workflows/integration.yml' };
  const policy: StagingCandidatePolicy = { ...scope, artifactBase: 'https://artifacts.example.invalid/staging/',
    apiOrigin: 'https://hub.example.invalid', installationId: 'stage-hub', teams: ['stage-team'],
    nativePublisherKeyId: 'public-key-fixture', trustedFleets: [] };
  const manifest: CandidateManifest = { ...scope, schemaVersion: 1, receiptId: 'server-42-1',
    package: '@platfolio/server', version: '0.0.0-staging.42.1', installationId: 'stage-hub', teamId: 'stage-team',
    commit: sha, validationRunId: '42', validationAttempt: 1, buildRunId: '42', buildAttempt: 1,
    tarballDigest: packed.tarballDigest, bundleDigest: packed.bundleDigest,
    nativeDescriptorDigest: 'sha256:' + 'b'.repeat(64), proxyDigest: 'sha256:' + 'c'.repeat(64) };
  let bytes = Buffer.from(JSON.stringify(manifest));
  let served: Buffer = tarball;
  let validationCommit = sha;
  let verified = true;
  const calls: string[] = [];
  const fetchFixture: typeof fetch = async target => {
    const url = new URL(String(target));
    calls.push(url.href);
    if (url.origin === 'https://api.github.com') return Response.json({ path: scope.validationWorkflow, head_sha: validationCommit,
      head_branch: 'staging', event: 'push', conclusion: 'success', head_repository: { id: 2026 } });
    if (url.href.endsWith('/candidate.json')) return new Response(new Uint8Array(bytes));
    if (url.href.endsWith('/attestation.json')) return Response.json({});
    if (url.href.endsWith('/package.tgz')) return new Response(new Uint8Array(served));
    return new Response(null, { status: 404 });
  };
  const source = configuredStagingCandidates(policy, fetchFixture, async () => verified);
  const intake = () => source.intake(manifest.receiptId, candidateDigest(bytes));
  const accepted = await intake();
  assert.equal(accepted.artifact.evidence.bundleDigest, packed.bundleDigest);
  assert.equal(accepted.evidence.teamId, 'stage-team');
  await assert.rejects(() => source.intake(manifest.receiptId, 'sha256:' + '0'.repeat(64)), /digest does not match/);
  await assert.rejects(() => source.intake('../outside', candidateDigest(bytes)));
  assert.equal(calls.some(url => url.endsWith('/outside/candidate.json')), false);
  verified = false;
  await assert.rejects(intake, /attestation could not be verified/);
  verified = true;
  validationCommit = 'f'.repeat(40);
  await assert.rejects(intake, /successful staging validation run/);
  validationCommit = sha;
  served = Buffer.from('tampered package bytes');
  await assert.rejects(intake, /tarball digest does not match/);
  bytes = Buffer.from(JSON.stringify({ ...manifest, teamId: 'other-team' }));
  await assert.rejects(intake, /outside the configured/);
});
