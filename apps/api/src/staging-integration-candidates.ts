import { createHash } from 'node:crypto';
import { scopedCursor } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import type { KernelContext } from '@platfolio/kernel';
import type { IntegrationSubmission } from '../../../packages/contracts/src/integration-state.ts';
import type { RuntimeIntegrationManifest } from '../../../packages/contracts/src/runtime-integration.ts';
import { CandidateInvalid, CandidateUnavailable, type configuredStagingCandidates, type StagingDeliveryBuild } from '../../../packages/integration-marketplace/src/staging-candidate.ts';
import { stagingCatalogNamespace, type configuredStagingCatalogs } from '../../../packages/integration-marketplace/src/staging-catalog-candidate.ts';
import { admittedFleetRelease } from '../../../integrations/server/src/fleet/admitted-release.ts';
import { runnerDocumentDigest } from '../../../integrations/server/src/fleet/server-runner-wire.ts';
import { bindOperatorReader } from './operator-reader.ts';
import type { Operator } from './operator.ts';
import { bindProtectedOperation } from './protected-operation.ts';
import { publicNativeDistribution } from './server-native-release.ts';

type Model = components['schemas'];
export const stagingDeliveryActor = 'platfolio-staging-delivery';
const candidateId = (receipt: string) => 'staging-' + createHash('sha256').update(receipt).digest('hex');
type Source = ReturnType<typeof configuredStagingCandidates>;
type CatalogSource = ReturnType<typeof configuredStagingCatalogs>;
type Intake = Awaited<ReturnType<Source['intake']>>;
export function candidateCompatibility(manifest: RuntimeIntegrationManifest): Model['StagingIntegrationCandidateCompatibility'] {
  const { sdk, capabilities } = manifest.platfolioIntegration;
  return { sdk, capabilities: capabilities.map(value => value.name),
    permissions: [...new Set(capabilities.flatMap(value => value.permissions.map(permission =>
      (permission.access + ' ' + permission.resource + ' ' + permission.operation).slice(0, 160))))] };
}

export function bindStagingIntegrationCandidates(contract: ProductContract, context: KernelContext,
  installationId: string, source: Source | undefined, catalogs: CatalogSource | undefined, isAdministrator: (operator: Operator) => Promise<boolean>,
  verifyNative: ((manifest: RuntimeIntegrationManifest) => Promise<boolean>) | undefined,
  acceptsContribution: (manifest: RuntimeIntegrationManifest) => boolean,
  view: (record: IntegrationSubmission) => Model['IntegrationSubmission'],
  deliveryStatus?: (teamId: string, receiptId: string) => Promise<Model['StagingDeliveryRehearsal'] | undefined>) {
  const state = context.store.runtimeIntegrations;
  const permits = async (operator: Operator) => operator.claims.clientId === 'platfolio-web' && await isAdministrator(operator);
  const allows = (evidence: NonNullable<IntegrationSubmission['release']['candidate']>) =>
    stagingCatalogNamespace(evidence.receiptId) ? catalogs?.allows(evidence) : source?.allows(evidence);

  async function eligible(intake: Intake) {
    const manifest = intake.artifact.evidence.manifest;
    const distribution = manifest.platfolioIntegration.nativeDistribution;
    return Boolean(!stagingCatalogNamespace(intake.evidence.receiptId) && distribution?.proxyImage && manifest.platfolioIntegration.productContribution && acceptsContribution(manifest) &&
      distribution.publisherKeyId === source?.publisherKeyId && distribution.proxyImage.split('@')[1] === intake.manifest.proxyDigest &&
      runnerDocumentDigest(distribution) === intake.manifest.nativeDescriptorDigest &&
      distribution.targets.every(target => [target.artifact, target.launcher].every(url => url.startsWith(intake.directory.href))) &&
      admittedFleetRelease('candidate', intake.artifact.evidence) && await verifyNative?.(manifest));
  }

  async function retain(intake: Pick<Intake, 'artifact' | 'evidence'>, repository: string, actorId: string, requestKey: string) {
    const release = await state.retain(intake.artifact, intake.evidence).catch(() => undefined);
    if (!release) return;
    const id = candidateId(intake.evidence.receiptId);
    const existing = await state.submission(id);
    if (existing) return existing.release.id === release.id ? existing : undefined;
    const record: IntegrationSubmission = { id, teamId: intake.evidence.teamId, actorId,
      requestKey, release, source: repository,
      notes: 'Staging candidate', proof: 'provenance', submittedAt: new Date().toISOString(), status: 'in_review' };
    return state.submit(record);
  }

  const importCandidate = bindProtectedOperation(contract, context, 'importStagingIntegrationCandidate', async ({ body, headers, operator }) => {
    if (!await permits(operator)) return { status: 403 };
    const input = body as Model['StagingIntegrationCandidateImport'];
    const existing = await state.submission(candidateId(input.receiptId));
    if (existing) {
      const saved = existing.release.candidate;
      if (!saved || !allows(saved)) return { status: 404 };
      const sameBytes = !input.catalog || (Boolean(stagingCatalogNamespace(saved.receiptId)) &&
        'sha256:' + createHash('sha256').update(input.catalog.manifest).digest('hex') === saved.manifestDigest &&
        'sha256:' + createHash('sha256').update(Buffer.from(input.catalog.tarball, 'base64')).digest('hex') === saved.tarballDigest);
      return sameBytes && saved.manifestDigest === input.expectedManifestDigest ? { status: 201, body: view(existing) } :
        { status: 409, reason: 'This receipt is already bound to a different manifest or package.' };
    }
    if (input.catalog) {
      if (!catalogs) return { status: 404 };
      const intake = await catalogs.intake({ ...input, catalog: input.catalog }).catch((error: unknown) => ({ error }));
      if ('error' in intake) {
        if (intake.error instanceof CandidateUnavailable) return { status: 503, reason: intake.error.message };
        return { status: 422, reason: intake.error instanceof CandidateInvalid ? intake.error.message : 'The catalog candidate could not be verified.' };
      }
      if (!(await context.store.getTeam(intake.evidence.teamId)).ok) return { status: 404 };
      const saved = await retain(intake, intake.source, operator.person.id, 'staging:' + headers.get('Idempotency-Key'));
      return saved ? { status: 201, body: view(saved) } : { status: 409 };
    }
    if (!source) return { status: 404 };
    const intake = await source.intake(input.receiptId, input.expectedManifestDigest).catch((error: unknown) => ({ error }));
    if ('error' in intake) {
      if (intake.error instanceof CandidateUnavailable) return { status: 503, reason: intake.error.message };
      return { status: 422, reason: intake.error instanceof CandidateInvalid ? intake.error.message : 'The staging candidate could not be verified.' };
    }
    if (!(await context.store.getTeam(intake.evidence.teamId)).ok) return { status: 404 };
    if (!await eligible(intake)) {
      return { status: 422, reason: 'The candidate needs a matching Server contribution, native distribution, proxy pin and trusted publisher.' };
    }
    const saved = await retain(intake, intake.manifest.repository, operator.person.id, 'staging:' + headers.get('Idempotency-Key'));
    return saved ? { status: 201, body: view(saved) } : { status: 409 };
  });

  const decide = bindProtectedOperation(contract, context, 'decideStagingIntegrationCandidate', async ({ path, body, headers, operator }) => {
    if (!await permits(operator)) return { status: 403 };
    const id = String(path.submissionId);
    const record = await state.submission(id);
    if (!record?.release.candidate || !allows(record.release.candidate)) return { status: 404 };
    const input = body as Model['StagingIntegrationCandidateDecision'];
    if (input.action === 'approve_for_staging' && !stagingCatalogNamespace(record.release.candidate.receiptId)) {
      const manifest = record.release.evidence.manifest;
      if (!source || manifest.platfolioIntegration.nativeDistribution?.publisherKeyId !== source.publisherKeyId ||
          !acceptsContribution(manifest) || !await verifyNative?.(manifest)) return { status: 422, reason: 'The native publisher or package is no longer eligible.' };
    }
    const result = await state.decide({ ...input, id, actorId: operator.person.id, requestKey: 'staging:' + headers.get('Idempotency-Key') });
    return result ? { status: 201, body: view(result) } : { status: 409 };
  });

  const reader = bindOperatorReader(contract, context, 'listStagingIntegrationCandidates', async (actor, { path, query }) => {
    const teamId = String(path.teamId);
    if (!(source?.allows({ installationId, teamId }) || catalogs?.policy.teamId === teamId) ||
        !(await context.store.getTeamMember(teamId, actor)).ok) return { status: 404 };
    const { cursor, limit = 30 } = query as { cursor?: string; limit?: number };
    const token = scopedCursor(['staging-candidates', installationId, teamId]);
    const rows = await state.admittedCandidates(installationId, teamId, cursor ? token.decode(cursor) : undefined, limit + 1);
    const items = (await Promise.all(rows.slice(0, limit).map(async ({ id, evidence, candidate }) => {
      if (!candidate || !allows(candidate) || !acceptsContribution(evidence.manifest) ||
          !stagingCatalogNamespace(candidate.receiptId) && (!source || evidence.manifest.platfolioIntegration.nativeDistribution?.publisherKeyId !== source.publisherKeyId)) return;
      const nativeDistribution = publicNativeDistribution(evidence.manifest);
      const { name, version, platfolioIntegration } = evidence.manifest;
      const delivery = stagingCatalogNamespace(candidate.receiptId) ? undefined : await deliveryStatus?.(teamId, candidate.receiptId);
      return { releaseId: id, package: name, version, bundleDigest: evidence.bundleDigest,
        candidate, candidateCompatibility: candidateCompatibility(evidence.manifest),
        ...(delivery ? { delivery } : {}),
        ...(nativeDistribution ? { nativeDistribution } : {}),
        ...(platfolioIntegration.productContribution ? { productContribution: platfolioIntegration.productContribution } : {}),
      };
    }))).filter(item => item !== undefined);
    return { status: 200, body: { items, ...(rows.length > limit ? { nextCursor: token.encode(rows[limit - 1]!.id) } : {}) } };
  });
  return { importCandidate, decide, reader,
    delivery: source?.delivery && {
      async prepare(build: StagingDeliveryBuild) {
        const intake = await source.delivery!.intake(build);
        const [capability, extra] = intake.artifact.evidence.manifest.platfolioIntegration.capabilities;
        const permission = capability?.permissions[0];
        if (extra || capability?.name !== 'installation' || capability.permissions.length !== 1 ||
            permission?.resource !== 'server-runner' || permission.operation !== 'manage-installation' ||
            permission.access !== 'write' || capability.targets.some(target => target.process !== 'api') ||
            !(await context.store.getTeam(intake.evidence.teamId)).ok || !await eligible(intake)) {
          throw new CandidateInvalid('The signed Server candidate exceeds the staging delivery policy or failed native verification.');
        }
        return retain(intake, intake.manifest.repository, stagingDeliveryActor, build.receiptId);
      },
      async admit(record: IntegrationSubmission) {
        if (record.status === 'admitted') return true;
        const evidence = record.release.candidate;
        if (record.status !== 'in_review' || !evidence || evidence.teamId !== source.delivery!.target.teamId) return false;
        return Boolean(await state.decide({ id: record.id, actorId: stagingDeliveryActor, requestKey: evidence.receiptId,
          expectedStatus: 'in_review', expectedManifestDigest: evidence.manifestDigest, action: 'approve_for_staging',
          reason: 'Admitted from the verified staging workflow for the configured rehearsal fleet.' }));
      },
    },
  };
}
