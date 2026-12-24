import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { packIntegration } from '../../../scripts/integration-release.ts';
import { stagingArtifactReader, stagingR2Base } from '../src/staging-artifact-read.ts';
import { candidateDigest, configuredStagingCandidates, stagingCandidatePolicy, type CandidateManifest, type StagingCandidatePolicy } from '../src/staging-candidate.ts';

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

test('the staging read grant signs only a GET for an object under its exact private directory', async () => {
  const endpointUrl = 'https://' + 'a'.repeat(32) + '.r2.cloudflarestorage.com';
  const base = stagingR2Base({ endpointUrl, bucket: 'candidate-bucket', prefix: 'artifacts/' });
  const calls: { url: string; headers: Headers; redirect: RequestInit['redirect'] }[] = [];
  const request: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers), redirect: init?.redirect });
    return new Response('artifact');
  };
  const read = stagingArtifactReader(base, 'b'.repeat(32), 'c'.repeat(64), request);
  const candidate = new URL('server-42-1/platfolio-server-runner-x86_64.deb.sig', base);
  assert.equal(await (await read(candidate)).text(), 'artifact');
  assert.equal(calls[0]?.redirect, 'error');
  assert.match(calls[0]?.headers.get('authorization') ?? '', /^AWS4-HMAC-SHA256 Credential=b{32}\/\d{8}\/auto\/s3\/aws4_request,/);
  assert.match(calls[0]?.headers.get('x-amz-date') ?? '', /^\d{8}T\d{6}Z$/);
  for (const outside of [endpointUrl + '/neighbor-bucket/artifacts/server-42-1/candidate.json',
    endpointUrl + '/candidate-bucket/artifacts-other/server-42-1/candidate.json', 'https://api.github.com/repos/fixture']) {
    await read(outside);
    assert.equal(calls.at(-1)?.headers.has('authorization'), false);
  }
  assert.throws(() => read(candidate, { method: 'PUT' }), /exact staging candidate artifact/);
  assert.throws(() => read(new URL(candidate.href + '?redirect=other')), /exact R2 S3 object/);
  assert.throws(() => read(new URL('server-42-1/nested/package.tgz', base)), /exact staging candidate artifact/);
  assert.throws(() => stagingArtifactReader(base, 'b'.repeat(32), undefined, request), /read-only grant/);
  assert.equal(calls.length, 4);
});

test('automatic delivery checks the completed staging attempt, branch head and signed workspace inventory', async () => {
  const sha = 'a'.repeat(40);
  const repository = 'platfolio-fixtures/candidate';
  const workflow = '.github/workflows/integration.yml';
  const policy = stagingCandidatePolicy.parse({ repository, repositoryId: '2026', sourceRef: 'refs/heads/staging',
    buildWorkflow: workflow, validationWorkflow: workflow, artifactBase: 'https://artifacts.example.invalid/staging/',
    apiOrigin: 'https://hub.example.invalid', installationId: 'stage-hub', teams: ['stage-team'],
    nativePublisherKeyId: 'public-key-fixture', trustedFleets: ['stage-fleet'],
    delivery: { teamId: 'stage-team', fleetId: 'stage-fleet', spokeId: 'fixture-spoke', workspaceSite: 'https://spoke.example.test' } });
  assert.equal(stagingCandidatePolicy.safeParse({ ...policy, sourceRef: 'refs/heads/release' }).success, false);
  assert.equal(stagingCandidatePolicy.safeParse({ ...policy, delivery: { ...policy.delivery, fleetId: 'other-fleet' } }).success, false);
  const digest = 'sha256:' + 'c'.repeat(64);
  const installer = { packageReleaseId: 'spoke-fixture', profileDigest: digest, provenance: { sourceRef: policy.sourceRef },
    artifact: 'https://raw.githubusercontent.com/' + repository + '/' + sha + '/manifests/spoke-fixture.json' };
  const pin = { sourceCommit: sha, digest };
  const bytes = Buffer.from(JSON.stringify({ sourceRef: policy.sourceRef, attestation: {},
    payload: Buffer.from(JSON.stringify({ release: installer.packageReleaseId, profileDigest: digest, pin })).toString('base64url') }));
  let conclusion = 'success';
  let buildRepository = 2026;
  let head = sha;
  let verified = true;
  const request: typeof fetch = async target => {
    const url = new URL(String(target));
    if (url.pathname.endsWith('/integration.yml/runs')) return Response.json({ workflow_runs: [{
      id: 42, run_attempt: 1, head_sha: sha, path: workflow, event: 'push', head_branch: 'staging',
      status: 'completed', conclusion, head_repository: { id: buildRepository },
    }] });
    if (url.pathname.endsWith('/heads/staging')) return Response.json({ ref: policy.sourceRef, object: { sha: head } });
    if (url.pathname.endsWith('/jobs')) return Response.json({ jobs: [{ name: 'Deploy staging', conclusion: 'success' }] });
    if (url.href === installer.artifact) return new Response(new Uint8Array(bytes));
    throw new Error('Unexpected source');
  };
  const source = configuredStagingCandidates(policy, request, async (_policy, evidence) =>
    verified && evidence.commit === sha && evidence.buildRunId === '42' && evidence.buildAttempt === 1).delivery!;
  const build = (await source.latest())!;
  assert.equal(build.receiptId, 'server-42-1');
  assert.equal(await source.current(build), true);
  assert.equal(await source.workspaceRequired(build), true);
  const pinned = { ...installer, installerDigest: candidateDigest(bytes) };
  await source.workspace(build, pinned, pin);
  verified = false;
  await assert.rejects(() => source.workspace(build, pinned, pin), /does not attest/);
  await assert.rejects(() => source.workspace(build, { ...pinned, artifact: 'https://other.example/manifest.json' }, pin), /outside/);
  head = 'b'.repeat(40);
  assert.equal(await source.current(build), false);
  conclusion = 'failure';
  assert.equal(await source.latest(), undefined);
  conclusion = 'success';
  buildRepository++;
  assert.equal(await source.latest(), undefined);
});
