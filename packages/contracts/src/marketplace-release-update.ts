import { z } from 'zod';
import { MarketplacePlatformAcquisitionInputSchema } from './marketplace-release.ts';
import { VerifiedMarketplaceInstallSchema, matchesMarketplaceRelease } from './marketplace-install.ts';
import { ServicePlanSchema } from './infra.ts';
import { InstallationLaunchInputSchema } from './installation-provider.ts';

const selection = MarketplacePlatformAcquisitionInputSchema;
const environment = InstallationLaunchInputSchema.shape.environments.element;
const request = z.object({ idempotencyKey: z.uuid(), expectedRelease: selection }).strict();

export const MarketplaceStageReleaseInputSchema = request.extend({ release: selection });
export const MarketplacePromoteReleaseInputSchema = request.extend({ stagingOperationId: z.uuid() });
export const MarketplaceRestoreReleaseInputSchema = request.extend({
  release: selection, environment, checkpointId: z.uuid(),
});

export const ImageSwitchPinSchema = z.object({
  environment,
  planHash: z.string().regex(/^[a-f0-9]{64}$/),
  projectId: z.string().min(1),
  verifiedAt: z.iso.datetime(),
  services: z.array(z.object({
    name: ServicePlanSchema.shape.name,
    digest: ServicePlanSchema.shape.digest,
    deploymentId: z.string().min(1),
  }).strict()).min(1),
}).strict();
export type ImageSwitchPin = z.infer<typeof ImageSwitchPinSchema>;

const { environment: pinEnvironment, ...imageEvidence } = ImageSwitchPinSchema.shape;
export const MarketplaceReleasePinSchema = z.object({
  environment: pinEnvironment,
  release: selection,
  receiptId: z.string().min(1),
  ...imageEvidence,
  recovery: z.object({ checkpointId: z.uuid(), volumeInstanceId: z.string().min(1).max(128) }).strict().optional(),
}).strict();
export type MarketplaceReleasePin = z.infer<typeof MarketplaceReleasePinSchema>;

export const MarketplaceReleaseUpdateSchema = z.object({
  id: z.uuid(),
  instanceId: z.string().min(1),
  environment,
  action: z.enum(['stage', 'promote', 'restore']),
  state: z.enum(['recorded', 'verified']),
  cancelledAt: z.iso.datetime().optional(),
  requestedBy: z.string().min(1),
  requestedAt: z.iso.datetime(),
  release: selection,
  receiptId: z.string().min(1),
  stagingOperationId: z.uuid().optional(),
  checkpointId: z.uuid().optional(),
  restoreVolumeInstanceId: z.string().min(1).max(128).optional(),
  evidence: MarketplaceReleasePinSchema.optional(),
}).strict();

export const MarketplaceReleaseUpdateStatusSchema = z.object({
  operation: MarketplaceReleaseUpdateSchema,
  active: MarketplaceReleasePinSchema.optional(),
}).strict();

export const StagingMarketplaceReleaseSchema = z.object({
  installed: selection,
  active: MarketplaceReleasePinSchema.optional(),
  operation: MarketplaceReleaseUpdateSchema.optional(),
  rollback: selection.optional(),
  recovery: MarketplaceReleaseUpdateSchema.optional(),
  production: z.object({
    active: MarketplaceReleasePinSchema.optional(),
    operation: MarketplaceReleaseUpdateSchema.optional(),
  }).strict().optional(),
}).strict();

export const releaseSwitchBlockers = {
  'rollback-changed': 'The selected environment changed since its last verified deployment.',
  'rollback-unhealthy': 'The restored images have not passed health checks.',
  'rollback-recovery-required': 'Verify the current data schema or select a compatible recovery checkpoint in Lifecycle.',
  'existing-volume-changed': 'A selected disk no longer owns its reviewed mount. Check the original attachment before retrying.',
  'staging-unhealthy': 'Staging has not passed the health check. Check the app and verify the saved operation again.',
  'staging-changed': 'Staging no longer runs the verified deployment. Verify the release in staging again before promotion.',
  'production-changed': 'The production deployment changed since its last verified pin. Review the running deployment before retrying.',
  'production-configuration': 'A production service is missing required configuration. Open Configuration to check its variables, then retry.',
  'production-unhealthy': 'The new production deployment did not pass its health check. Check the app before retrying verification. The last verified pin is still shown.',
} as const;

export class ReleaseSwitchBlocked extends Error {
  readonly code: keyof typeof releaseSwitchBlockers;
  constructor(code: keyof typeof releaseSwitchBlockers) {
    super(releaseSwitchBlockers[code]);
    this.code = code;
  }
}

export const MarketplaceReleaseUpdateRecordSchema = z.object({
  operation: MarketplaceReleaseUpdateSchema,
  idempotencyKey: z.uuid(),
  requestHash: z.string().regex(/^[a-f0-9]{64}$/),
  previous: MarketplaceReleasePinSchema,
  candidate: VerifiedMarketplaceInstallSchema,
}).strict();
export type MarketplaceReleaseUpdateRecord = z.infer<typeof MarketplaceReleaseUpdateRecordSchema>;

/** Only receipt, validated plan, and observed deployment metadata are kept with an operation. */
export function releaseUpdateConflict(record: MarketplaceReleaseUpdateRecord, active?: MarketplaceReleasePin): string | undefined {
  const { operation, previous, candidate } = record;
  if (operation.state !== 'recorded' || operation.evidence || operation.cancelledAt ||
      operation.environment !== previous.environment ||
      ((operation.action === 'stage' || operation.action === 'restore' && !operation.checkpointId) && operation.environment !== 'staging') ||
      (operation.action === 'promote' && operation.environment !== 'production') ||
      (operation.action === 'promote') !== Boolean(operation.stagingOperationId) ||
      (operation.action !== 'restore' && Boolean(operation.checkpointId))) {
    return 'Record a new release request for the verified environment.';
  }
  if (!candidate.plan || candidate.plan.instanceId !== operation.instanceId ||
      !candidate.receipt.release.bundle || candidate.receipt.variant === 'starter-template' ||
      candidate.receipt.id !== operation.receiptId ||
      !matchesMarketplaceRelease(candidate.receipt.release, operation.release) ||
      operation.release.platformId !== previous.release.platformId) {
    return 'Select an acquired OCI release of the installed platform.';
  }
  if (active && (!matchesMarketplaceRelease(active.release, previous.release) || active.planHash !== previous.planHash ||
      active.projectId !== previous.projectId)) return 'The active release changed. Refresh the environment and retry.';
}

export function releaseEvidenceMatches(record: MarketplaceReleaseUpdateRecord, evidence: MarketplaceReleasePin): boolean {
  const { operation, candidate, previous } = record;
  const services = candidate.plan?.environments.find(({ name }) => name === operation.environment)?.services;
  return evidence.environment === operation.environment && evidence.projectId === previous.projectId &&
    operation.checkpointId === evidence.recovery?.checkpointId &&
    evidence.receiptId === operation.receiptId && candidate.plan?.planHash === evidence.planHash &&
    matchesMarketplaceRelease(evidence.release, operation.release) &&
    services !== undefined && services.length === evidence.services.length &&
    services.every(({ name, digest }) => evidence.services.some((observed) => observed.name === name && observed.digest === digest));
}
