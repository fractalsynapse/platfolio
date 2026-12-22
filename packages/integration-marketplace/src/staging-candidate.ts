import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { StagingIntegrationEvidence } from '../../contracts/src/integration-state.ts';
import { inspectIntegrationTarball, integrationTarballIntegrity } from './package-intake.ts';
import { boundedBody } from './response-body.ts';

const gh = promisify(execFile);
const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._~-]{0,159}$/);
const numberId = z.string().regex(/^[1-9][0-9]{0,19}$/);
const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/);
const attempt = z.number().int().positive().max(100_000);
const workflow = z.string().regex(/^\.github\/workflows\/[a-zA-Z0-9_.-]+\.ya?ml$/);
const verifiableSource = {
  repository: z.string().regex(/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/),
  repositoryId: numberId,
  sourceRef: z.string().regex(/^refs\/heads\/[a-zA-Z0-9_./-]+$/).refine(value => value !== 'refs/heads/main'),
  validationWorkflow: workflow,
  buildWorkflow: workflow,
};

export const stagingCandidatePolicy = z.strictObject({
  ...verifiableSource,
  installationId: id,
  teams: z.array(id).min(1).max(100),
  trustedFleets: z.array(id).max(100),
  apiOrigin: z.url(),
  artifactBase: z.url(),
  nativePublisherKeyId: id,
});

export const stagingCandidateStorage = z.strictObject({ endpointUrl: z.url(), bucket: z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/),
  prefix: z.string().regex(/^(?:[a-zA-Z0-9_-]+\/)+$/) });

export const serverCandidateManifest = z.strictObject({
  schemaVersion: z.literal(1),
  ...verifiableSource,
  receiptId: id,
  package: z.literal('@platfolio/server'),
  version: z.string().regex(/^0\.0\.0-staging\.[1-9][0-9]*\.[1-9][0-9]*$/),
  installationId: id,
  teamId: id,
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  validationRunId: numberId,
  validationAttempt: attempt,
  buildRunId: numberId,
  buildAttempt: attempt,
  tarballDigest: digest,
  bundleDigest: digest,
  nativeDescriptorDigest: digest,
  proxyDigest: digest,
});

export type StagingCandidatePolicy = z.infer<typeof stagingCandidatePolicy>;
export type CandidateManifest = z.infer<typeof serverCandidateManifest>;
export const candidateDigest = (bytes: Uint8Array) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
export const candidateVersion = (run: string, attemptNumber: number) => `0.0.0-staging.${run}.${attemptNumber}`;

function artifactOrigin(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search || !url.pathname.endsWith('/')) {
    throw new Error('Configure a staging-only HTTPS artifact directory');
  }
  return url;
}

async function githubAttestation(policy: StagingCandidatePolicy, manifest: CandidateManifest, bytes: Buffer, bundle: Buffer) {
  const dir = await mkdtemp(join(tmpdir(), 'platfolio-staging-candidate-'));
  try {
    const subject = join(dir, 'candidate.json');
    const statement = join(dir, 'attestation.json');
    await Promise.all([writeFile(subject, bytes, { mode: 0o600 }), writeFile(statement, bundle, { mode: 0o600 })]);
    const result = await gh('gh', ['attestation', 'verify', subject, '--bundle', statement,
      '--repo', policy.repository, '--signer-workflow', policy.repository + '/' + policy.buildWorkflow,
      '--source-ref', policy.sourceRef, '--source-digest', manifest.commit, '--deny-self-hosted-runners',
      '--predicate-type', 'https://slsa.dev/provenance/v1', '--format', 'json'],
    { cwd: dir, env: { PATH: process.env.PATH, GH_CONFIG_DIR: dir, GH_NO_UPDATE_NOTIFIER: '1' }, timeout: 20_000, maxBuffer: 1024 * 1024 });
    const verified: unknown = JSON.parse(result.stdout);
    const build = 'https://github.com/' + policy.repository + '/actions/runs/' + manifest.buildRunId + '/attempts/' + manifest.buildAttempt;
    return Array.isArray(verified) && verified.some(item =>
      item?.verificationResult?.signature?.certificate?.sourceRepositoryIdentifier === policy.repositoryId &&
      item?.verificationResult?.signature?.certificate?.runInvocationURI === build &&
      item?.verificationResult?.signature?.certificate?.buildTrigger === 'push');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

class CandidateInvalid extends Error {}
class CandidateUnavailable extends Error {}
export { CandidateInvalid, CandidateUnavailable };

export function configuredStagingCandidates(policy: StagingCandidatePolicy, request: typeof fetch = fetch,
  attest = githubAttestation) {
  const base = artifactOrigin(policy.artifactBase);
  const allows = (evidence: Pick<StagingIntegrationEvidence, 'installationId' | 'teamId'>) =>
    evidence.installationId === policy.installationId && policy.teams.includes(evidence.teamId);

  async function get(url: URL, max: number) {
    const reply = await request(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
    if (!reply.ok) {
      await reply.body?.cancel();
      throw new CandidateUnavailable('The configured candidate source did not return the artifact.');
    }
    return boundedBody(reply, max, 'staging integration candidate');
  }

  async function confirmValidation(manifest: CandidateManifest) {
    const endpoint = new URL('https://api.github.com/repos/' + policy.repository +
      '/actions/runs/' + manifest.validationRunId + '/attempts/' + manifest.validationAttempt);
    const parsed = z.object({ head_sha: z.string(), path: z.string(), event: z.string(),
      head_branch: z.string(), conclusion: z.string(), head_repository: z.object({ id: z.number().int() }) })
      .safeParse(JSON.parse((await get(endpoint, 1024 * 1024)).toString()));
    const run = parsed.data;
    if (!run || run.head_sha !== manifest.commit || run.path !== policy.validationWorkflow || run.event !== 'push' ||
        'refs/heads/' + run.head_branch !== policy.sourceRef || run.conclusion !== 'success' ||
        String(run.head_repository.id) !== policy.repositoryId) {
      throw new CandidateInvalid('The receipt does not identify a successful staging validation run for this commit.');
    }
  }

  return {
    allows,
    publisherKeyId: policy.nativePublisherKeyId,
    trustedFleets: policy.trustedFleets,
    async intake(receiptId: string, expectedManifestDigest: string) {
      // Use a validated opaque single segment and a configured HTTPS origin.
      const directory = new URL(id.parse(receiptId) + '/', base);
      const bytes = await get(new URL('candidate.json', directory), 64 * 1024);
      if (candidateDigest(bytes) !== expectedManifestDigest) throw new CandidateInvalid('Manifest digest does not match.');
      const manifest = serverCandidateManifest.parse(JSON.parse(bytes.toString()));
      if (manifest.receiptId !== receiptId || !allows(manifest) || manifest.repository !== policy.repository ||
          manifest.repositoryId !== policy.repositoryId || manifest.sourceRef !== policy.sourceRef ||
          manifest.buildWorkflow !== policy.buildWorkflow || manifest.validationWorkflow !== policy.validationWorkflow ||
          manifest.version !== candidateVersion(manifest.buildRunId, manifest.buildAttempt)) {
        throw new CandidateInvalid('The receipt is outside the configured staging candidate policy.');
      }
      const attestation = await get(new URL('attestation.json', directory), 1024 * 1024);
      if (!await attest(policy, manifest, bytes, attestation).catch(() => false)) {
        throw new CandidateInvalid('The candidate build attestation could not be verified.');
      }
      await confirmValidation(manifest);
      const tarball = await get(new URL('package.tgz', directory), 16 * 1024 * 1024);
      if (candidateDigest(tarball) !== manifest.tarballDigest) throw new CandidateInvalid('Package tarball digest does not match.');
      const artifact = await inspectIntegrationTarball({ name: manifest.package, version: manifest.version },
        tarball, integrationTarballIntegrity(tarball));
      if (artifact.evidence.bundleDigest !== manifest.bundleDigest) throw new CandidateInvalid('Runnable bundle digest does not match.');
      const { installationId, teamId, commit, validationRunId, validationAttempt, buildRunId, buildAttempt, tarballDigest } = manifest;
      const evidence: StagingIntegrationEvidence = { channel: 'staging_candidate', receiptId, installationId, teamId, commit,
        validationRunId, validationAttempt, buildRunId, buildAttempt, manifestDigest: expectedManifestDigest, tarballDigest };
      return { artifact, evidence, manifest, directory };
    },
  };
}
