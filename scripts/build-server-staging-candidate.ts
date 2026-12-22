import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { serverRunnerBuildVersion } from '../integrations/server/src/fleet/admitted-release.ts';
import { runnerDocumentDigest } from '../integrations/server/src/fleet/server-runner-wire.ts';
import { serverNativeDistribution } from '../packages/contracts/src/runtime-integration.ts';
import { candidateDigest, candidateVersion, serverCandidateManifest, stagingCandidatePolicy } from '../packages/integration-marketplace/src/staging-candidate.ts';
import { packIntegration } from './integration-release.ts';

const [outputArg, signer] = process.argv.slice(2);
const env = process.env;
if (!outputArg || !signer) throw new Error('Use a new build directory and a protected native signing key file');
const policy = stagingCandidatePolicy.parse(JSON.parse(env.PLATFOLIO_STAGING_INTEGRATION_POLICY ?? '{}'));
const attempt = Number(env.GITHUB_RUN_ATTEMPT);
const run = env.GITHUB_RUN_ID ?? '';
const teamId = env.PLATFOLIO_STAGING_CANDIDATE_TEAM ?? '';
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!/^[1-9][0-9]{0,19}$/.test(run) || !Number.isSafeInteger(attempt) || attempt < 1 || attempt > 100_000 ||
    env.GITHUB_EVENT_NAME !== 'push' || env.GITHUB_REPOSITORY !== policy.repository ||
    env.GITHUB_REPOSITORY_ID !== policy.repositoryId || env.GITHUB_REF !== policy.sourceRef ||
    env.GITHUB_SHA !== commit || !policy.teams.includes(teamId)) {
  throw new Error('Build one staging candidate on the protected, validated source ref and target team.');
}
const output = resolve(outputArg);
const receiptId = 'server-' + run + '-' + attempt;
const version = candidateVersion(run, attempt);
const base = new URL(policy.artifactBase);
if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || !base.pathname.endsWith('/')) {
  throw new Error('Set the immutable staging-only artifact directory.');
}
const work = join(output, 'native-build');
const assets = join(output, receiptId);
await mkdir(output, { mode: 0o700 });
for (const arch of ['x86_64', 'arm64']) {
  const binaryVersion = serverRunnerBuildVersion(version);
  const nativeBuild = ['integrations/server/runner/packaging/build.sh', binaryVersion, work, arch];
  execFileSync('sh', [...nativeBuild, 'deb'], { stdio: 'inherit' });
  const extracted = join(work, arch);
  execFileSync('dpkg-deb', ['--extract', join(work, 'platfolio-server-runner-' + arch + '.deb'), extracted]);
  execFileSync('sh', [...nativeBuild, 'rpm'], { stdio: 'inherit',
    env: { ...env, RUNNER_BINARY: join(extracted, 'usr/bin/platfolio-server-runner') } });
}
execFileSync(process.execPath, ['--import', 'tsx', 'scripts/sign-server-runner-distribution.ts', work, signer,
  assets, new URL(receiptId + '/', base).href, '--staging-admission'], { stdio: 'inherit' });
const native = serverNativeDistribution.parse(JSON.parse(await readFile(join(assets, 'server-native-distribution.json'), 'utf8')));
if (native.publisherKeyId !== policy.nativePublisherKeyId || !native.proxyImage) throw new Error('Signer or proxy pin does not match the staging policy');
const packed = await packIntegration('server', version, commit, output, native);
await copyFile(join(output, packed.file), join(assets, 'package.tgz'));
const manifest = serverCandidateManifest.parse({
  schemaVersion: 1, repository: policy.repository, repositoryId: policy.repositoryId, sourceRef: policy.sourceRef,
  validationWorkflow: policy.validationWorkflow, buildWorkflow: policy.buildWorkflow, receiptId,
  package: '@platfolio/server', version, installationId: policy.installationId, teamId, commit,
  validationRunId: run, validationAttempt: attempt, buildRunId: run, buildAttempt: attempt,
  tarballDigest: packed.tarballDigest, bundleDigest: packed.bundleDigest,
  nativeDescriptorDigest: runnerDocumentDigest(native), proxyDigest: native.proxyImage.split('@')[1],
});
const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
await writeFile(join(assets, 'candidate.json'), bytes, { flag: 'wx' });
if (env.GITHUB_OUTPUT) await writeFile(env.GITHUB_OUTPUT, 'receipt=' + receiptId + '\nasset-path=' + assets +
  '\nmanifest-digest=' + candidateDigest(bytes) + '\n', { flag: 'a' });
