import { createHash } from 'node:crypto';
import { scopedCursor } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { IntegrationSubmission } from '../../../packages/contracts/src/integration-state.ts';
import type { RuntimeIntegrationManifest } from '../../../packages/contracts/src/runtime-integration.ts';
import { CandidateInvalid, CandidateUnavailable, type configuredStagingCandidates } from '../../../packages/integration-marketplace/src/staging-candidate.ts';
import { admittedFleetRelease } from '../../../integrations/server/src/fleet/admitted-release.ts';
import { runnerDocumentDigest } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { bindOperatorReader } from './operator-reader.ts';
import type { Operator } from './operator.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { publicNativeDistribution } from './server-native-release.ts';

type Model = components['schemas'];
export function candidateCompatibility(manifest: RuntimeIntegrationManifest): Model['StagingIntegrationCandidateCompatibility'] {
  const { sdk, capabilities } = manifest.platfolioIntegration;
  return { sdk, capabilities: capabilities.map(value => value.name),
    permissions: [...new Set(capabilities.flatMap(value => value.permissions.map(permission =>
      (permission.access + ' ' + permission.resource + ' ' + permission.operation).slice(0, 160))))] };
}

export function bindStagingIntegrationCandidates(contract: ProductContract, context: KernelContext,
  installationId: string, source: ReturnType<typeof configuredStagingCandidates>, isAdministrator: (operator: Operator) => Promise<boolean>,
  verifyNative: ((manifest: RuntimeIntegrationManifest) => Promise<boolean>) | undefined,
  acceptsContribution: (manifest: RuntimeIntegrationManifest) => boolean,
  view: (record: IntegrationSubmission) => Model['IntegrationSubmission']) {
  const state = context.store.runtimeIntegrations;
  const permits = async (operator: Operator) => operator.claims.clientId === 'platfolio-web' && await isAdministrator(operator);

  const importCandidate = bindProtectedOperation(contract, context, 'importStagingIntegrationCandidate', async ({ body, headers, operator }) => {
    if (!await permits(operator)) return { status: 403 };
    const input = body as Model['StagingIntegrationCandidateImport'];
    const id = 'staging-' + createHash('sha256').update(input.receiptId).digest('hex');
    const existing = await state.submission(id);
    if (existing) {
      const saved = existing.release.candidate;
      if (!saved || !source.allows(saved)) return { status: 404 };
      return saved.manifestDigest === input.expectedManifestDigest ? { status: 201, body: view(existing) } :
        { status: 409, reason: 'This receipt is already bound to a different manifest.' };
    }
    const intake = await source.intake(input.receiptId, input.expectedManifestDigest).catch((error: unknown) => ({ error }));
    if ('error' in intake) {
      if (intake.error instanceof CandidateUnavailable) return { status: 503, reason: intake.error.message };
      return { status: 422, reason: intake.error instanceof CandidateInvalid ? intake.error.message : 'The staging candidate could not be verified.' };
    }
    if (!(await context.store.getTeam(intake.evidence.teamId)).ok) return { status: 404 };
    const manifest = intake.artifact.evidence.manifest;
    const distribution = manifest.platfolioIntegration.nativeDistribution;
    if (!distribution?.proxyImage || !manifest.platfolioIntegration.productContribution || !acceptsContribution(manifest) ||
        distribution.publisherKeyId !== source.publisherKeyId || distribution.proxyImage.split('@')[1] !== intake.manifest.proxyDigest ||
        runnerDocumentDigest(distribution) !== intake.manifest.nativeDescriptorDigest ||
        !distribution.targets.every(target => [target.artifact, target.launcher].every(url => url.startsWith(intake.directory.href))) ||
        !admittedFleetRelease('candidate', intake.artifact.evidence) || !await verifyNative?.(manifest)) {
      return { status: 422, reason: 'The candidate needs a matching Server contribution, native distribution, proxy pin and trusted publisher.' };
    }
    const release = await state.retain(intake.artifact, intake.evidence).catch(() => undefined);
    if (!release) return { status: 409, reason: 'This package identity or receipt is already bound to different bytes.' };
    const record: IntegrationSubmission = { id, teamId: intake.evidence.teamId, actorId: operator.person.id,
      requestKey: 'staging:' + headers.get('Idempotency-Key'), release, source: intake.manifest.repository,
      notes: 'Staging candidate', proof: 'provenance', submittedAt: new Date().toISOString(), status: 'in_review' };
    const saved = await state.submit(record);
    return saved ? { status: 201, body: view(saved) } : { status: 409 };
  });

  const decide = bindProtectedOperation(contract, context, 'decideStagingIntegrationCandidate', async ({ path, body, headers, operator }) => {
    if (!await permits(operator)) return { status: 403 };
    const id = String(path.submissionId);
    const record = await state.submission(id);
    if (!record?.release.candidate || !source.allows(record.release.candidate)) return { status: 404 };
    const input = body as Model['StagingIntegrationCandidateDecision'];
    if (input.action === 'approve_for_staging') {
      const manifest = record.release.evidence.manifest;
      if (manifest.platfolioIntegration.nativeDistribution?.publisherKeyId !== source.publisherKeyId ||
          !acceptsContribution(manifest) || !await verifyNative?.(manifest)) return { status: 422, reason: 'The native publisher or package is no longer eligible.' };
    }
    const result = await state.decide({ ...input, id, actorId: operator.person.id, requestKey: 'staging:' + headers.get('Idempotency-Key') });
    return result ? { status: 201, body: view(result) } : { status: 409 };
  });

  const reader = bindOperatorReader(contract, context, 'listStagingIntegrationCandidates', async (actor, { path, query }) => {
    const teamId = String(path.teamId);
    if (!source.allows({ installationId: installationId, teamId }) ||
        !(await context.store.getTeamMember(teamId, actor)).ok) return { status: 404 };
    const { cursor, limit = 30 } = query as { cursor?: string; limit?: number };
    const token = scopedCursor(['staging-candidates', installationId, teamId]);
    const rows = await state.admittedCandidates(installationId, teamId, cursor ? token.decode(cursor) : undefined, limit + 1);
    const items = rows.slice(0, limit).flatMap(({ id, evidence, candidate }) => {
      if (!candidate || !source.allows(candidate) || !acceptsContribution(evidence.manifest) ||
          evidence.manifest.platfolioIntegration.nativeDistribution?.publisherKeyId !== source.publisherKeyId) return [];
      const nativeDistribution = publicNativeDistribution(evidence.manifest);
      const { name, version, platfolioIntegration } = evidence.manifest;
      return [{ releaseId: id, package: name, version, bundleDigest: evidence.bundleDigest,
        candidate, candidateCompatibility: candidateCompatibility(evidence.manifest),
        ...(nativeDistribution ? { nativeDistribution } : {}),
        ...(platfolioIntegration.productContribution ? { productContribution: platfolioIntegration.productContribution } : {}),
      }];
    });
    return { status: 200, body: { items, ...(rows.length > limit ? { nextCursor: token.encode(rows[limit - 1]!.id) } : {}) } };
  });
  return { routes: [importCandidate, decide], reader };
}
