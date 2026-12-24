import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { StagingIntegrationEvidence } from '../../contracts/src/integration-state.ts';
import { integrationPackageName, integrationVersion, marketplaceCatalogId } from '../../contracts/src/runtime-integration.ts';
import { inspectIntegrationTarball, integrationTarballIntegrity } from './package-intake.ts';
import { publicOfficialBundles } from './release-provenance.ts';
import { boundedBody } from './response-body.ts';
import { CandidateInvalid, CandidateUnavailable, verifyStagingBuild } from './staging-candidate.ts';

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._~-]{0,159}$/);
const runId = z.string().regex(/^[1-9][0-9]{0,19}$/);
const digest = (bytes: Uint8Array) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const commit = z.string().regex(/^[0-9a-f]{40}$/);
const manifest = z.strictObject({
  format: z.literal(1), package: integrationPackageName, version: integrationVersion, commit,
  runId, attempt: z.number().int().positive().max(100_000),
  tarballDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
});
const successfulRun = z.object({
  head_sha: commit, head_branch: z.literal('staging'), event: z.literal('workflow_dispatch'),
  path: z.string(), conclusion: z.literal('success'), head_repository: z.object({ id: z.number().int().positive() }),
});

export const stagingCatalogPolicy = z.strictObject({
  installationId: id, teamId: id, apiOrigin: z.url().refine(value => value === new URL(value).origin && value.startsWith('https://')),
  signers: z.record(marketplaceCatalogId, z.strictObject({
    repository: z.string().regex(/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/), repositoryId: runId,
    buildWorkflow: z.string().regex(/^\.github\/workflows\/[a-zA-Z0-9_.-]+\.ya?ml$/),
  })),
});

export const catalogArchiveLimit = 1024 * 1024;
export const catalogManifestLimit = 8192;
export const catalogImportBodyLimit = Math.ceil(catalogArchiveLimit / 3) * 4 + catalogManifestLimit * 2 + 1024;
type Import = { receiptId: string; expectedManifestDigest: string; catalog: { manifest: string; tarball: string } };

export function stagingCatalogNamespace(receiptId: string | undefined) {
  return receiptId && /^catalog-([a-z][a-z0-9-]{0,62})-[1-9][0-9]*-[1-9][0-9]*$/.exec(receiptId)?.[1];
}

export function configuredStagingCatalogs(policy: z.infer<typeof stagingCatalogPolicy>, request: typeof fetch = fetch,
  verify = verifyStagingBuild) {
  function allows(evidence: StagingIntegrationEvidence) {
    const catalog = stagingCatalogNamespace(evidence.receiptId);
    return evidence.installationId === policy.installationId && evidence.teamId === policy.teamId &&
      Boolean(catalog && Object.hasOwn(policy.signers, catalog));
  }

  return { policy, allows, async intake(input: Import) {
    const bytes = Buffer.from(input.catalog.manifest);
    const manifestDigest = digest(bytes);
    if (bytes.length > catalogManifestLimit || manifestDigest !== input.expectedManifestDigest) {
      throw new CandidateInvalid('The receipt digest does not match the catalog candidate manifest.');
    }
    const submitted = manifest.parse(JSON.parse(input.catalog.manifest));
    const catalog = submitted.package.slice('@platfolio/'.length);
    const signer = submitted.package.startsWith('@platfolio/') && Object.hasOwn(policy.signers, catalog) && policy.signers[catalog];
    const receiptId = 'catalog-' + catalog + '-' + submitted.runId + '-' + submitted.attempt;
    if (!signer || input.receiptId !== receiptId ||
        !submitted.version.endsWith('-staging.' + submitted.runId + '.' + submitted.attempt)) {
      throw new CandidateInvalid('The staging catalog signer, version or receipt is not allowed.');
    }
    const tarball = Buffer.from(input.catalog.tarball, 'base64');
    if (tarball.length > catalogArchiveLimit || tarball.toString('base64') !== input.catalog.tarball ||
        digest(tarball) !== submitted.tarballDigest) {
      throw new CandidateInvalid('The package bytes do not match the signed catalog manifest.');
    }
    const url = 'https://api.github.com/repos/' + signer.repository + '/actions/runs/' + submitted.runId + '/attempts/' + submitted.attempt;
    const reply = await request(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
    if (!reply.ok) {
      await reply.body?.cancel();
      throw new CandidateUnavailable('Could not read the exact staging build from GitHub.');
    }
    const run = successfulRun.safeParse(JSON.parse((await boundedBody(reply, 1024 * 1024, 'GitHub')).toString())).data;
    if (!run || run.head_sha !== submitted.commit || run.path !== signer.buildWorkflow ||
        String(run.head_repository.id) !== signer.repositoryId) {
      throw new CandidateInvalid('The receipt does not identify a successful catalog build on staging.');
    }
    const attestations = await publicOfficialBundles(request, signer.repository, bytes);
    const build = { commit: submitted.commit, buildRunId: submitted.runId, buildAttempt: submitted.attempt };
    if (!attestations || !await verify({ ...signer, sourceRef: 'refs/heads/staging' }, build, bytes,
      Buffer.from(attestations), 'workflow_dispatch').catch(() => false)) {
      throw new CandidateInvalid('The catalog manifest was not attested by the configured staging workflow.');
    }
    const artifact = await inspectIntegrationTarball({ name: submitted.package, version: submitted.version },
      tarball, integrationTarballIntegrity(tarball));
    const contribution = artifact.evidence.manifest.platfolioIntegration;
    if (!contribution.marketplaceCatalog || contribution.capabilities.length !== 1 ||
        contribution.productContribution || contribution.nativeDistribution ||
        artifact.evidence.repository?.url.replace(/^git\+/, '').replace(/\.git\/?$/, '') !== 'https://github.com/' + signer.repository) {
      throw new CandidateInvalid('Only the configured repository’s Cordis catalog capability can be admitted.');
    }
    const evidence: StagingIntegrationEvidence = {
      channel: 'staging_candidate', receiptId, installationId: policy.installationId, teamId: policy.teamId,
      ...build, validationRunId: submitted.runId, validationAttempt: submitted.attempt,
      manifestDigest, tarballDigest: submitted.tarballDigest,
    };
    return { evidence, artifact, source: 'https://github.com/' + signer.repository };
  } };
}
