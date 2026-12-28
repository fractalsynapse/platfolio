import { z } from 'zod';
import { appIntegrationEvidence, serverOperation } from './app-provider-integrations.ts';
import { ManagedRegistryKeyInputSchema, RegistryUpstreamAttachSchema, SpokeBuildImagesSchema, SpokeVerifiedBuildSchema } from './spoke-registry-key.ts';
import { GithubComposeFilesRequestSchema, GithubComposeReadSchema, GithubPublicSourceReleaseSchema, GithubTagRequestSchema, GithubDisconnectSchema, GithubRegistrationSchema, GithubStarterSourceSchema, GithubStarterPublishSchema } from './github-connection.ts';
import { GithubBuildObservationSchema, GithubBuildRequestSchema } from './github-build.ts';
import { AppDeploymentServiceSchema } from './app-deployment.ts';
import { AppDomainCommandSchema, AppDomainServiceSchema } from './app-domain.ts';
import { MarketplaceAcquisitionReceiptSchema, MarketplacePlatformAcquisitionInputSchema, MarketplacePlatformReleaseSchema, MarketplaceReleaseSelectionSchema } from './marketplace-release.ts';
import { ExistingVolumeSelectionSchema, HostingProviderIdSchema, HostingRemovalSchema, InfraPlanSchema, StateSnapshotSchema } from './infra.ts';
import { ImageSwitchPinSchema, MarketplaceReleasePinSchema } from './marketplace-release-update.ts';
import { MarketplaceRecoveryCheckpointSchema, MarketplaceRecoveryDeclarationSchema, MarketplaceRecoveryInputSchema } from './marketplace-recovery.ts';
import { AppCheckpointIntentSchema, AppRestoreCheckpointSchema, BackupScheduleChangeSchema } from './app-recovery.ts';
import { RailwayRetainedPlacementSchema } from './railway-retained-lifecycle.ts';
import { RailwayEnvironmentRemovalSchema } from './railway-environment-removal.ts';
import { WorkerReportDeliverySchema } from './worker-report-grant.ts';
import { ServiceAdvertisementSchema } from './service-advertisements.ts';
import { PreparedServiceRelaySchema, ServiceRelayAckSchema, ServiceRelayPollSchema, ServiceRelayPrepareSchema } from './service-relay-crypto.ts';
import { bindingCallback, ServiceBindingConsumerPeerSchema, ServiceBindingProviderCommandSchema, ServiceIdentityProviderCommandSchema } from './service-binding-peer.ts';
import { AppAccessGrantIntentSchema } from './app-access-authority.ts';
import { dependencyPlacement } from './deployment-dependency-placement.ts';
import { oidcPlacement } from './shared-dependency-placement.ts';

import { MarketplaceListingWorkerCommandSchema } from './marketplace-coverage.ts';

export const RAILWAY_AUTHORIZATION_CALLBACK = '/api/v1/railway/callback';

const artifact = z.object({
  selection: MarketplacePlatformAcquisitionInputSchema,
  images: MarketplacePlatformReleaseSchema.shape.images,
  receiptId: MarketplaceAcquisitionReceiptSchema.shape.id.optional(),
}).strict();
export const HostingTargetSchema = z.object({
  id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  name: z.string().min(1).max(40).regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/),
  teamId: z.string().min(1).max(128),
  provider: HostingProviderIdSchema,
  workspaceId: z.string().min(1).max(128).optional(),
  workerReport: WorkerReportDeliverySchema.optional(),
  appIntegrations: appIntegrationEvidence.optional(),
  serverOperation: serverOperation.optional(),
  artifact: artifact.optional(),
  build: z.strictObject({ id: z.uuid(), environment: z.enum(['staging', 'production']),
    images: SpokeVerifiedBuildSchema.shape.artifacts }).optional(),
}).strict();
export type HostingTarget = z.infer<typeof HostingTargetSchema>;
export const IdentityHostingTargetSchema = HostingTargetSchema.extend({
  provider: z.literal('railway'), image: z.string().min(1).max(512), planHash: z.string().min(1).max(128), projectId: z.string().min(1).max(160).optional(),
  service: z.string().min(1).max(128).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
});
export type IdentityHostingTarget = z.infer<typeof IdentityHostingTargetSchema>;
export const ServiceBindingConsumerCommandSchema = ServiceBindingConsumerPeerSchema.extend({
  target: IdentityHostingTargetSchema.extend({ workspaceId: z.string().min(1).max(128), projectId: z.string().min(1).max(160) }),
});
export type ServiceBindingConsumerCommand = z.infer<typeof ServiceBindingConsumerCommandSchema>;
export const AppAccessWorkerCommandSchema = ServiceBindingConsumerCommandSchema.omit({ action: true }).strict();
export type AppAccessWorkerCommand = z.infer<typeof AppAccessWorkerCommandSchema>;
export const AppAccessGrantsWorkerSchema = AppAccessWorkerCommandSchema.extend({ intent: AppAccessGrantIntentSchema,
  expectedHostingDeploymentId: z.string().min(1).max(160).optional() });
export type AppAccessGrantsWorker = z.infer<typeof AppAccessGrantsWorkerSchema>;
export const ProvisionedAppAccessWorkerSchema = z.strictObject({
  target: AppAccessWorkerCommandSchema.shape.target,
  environment: AppAccessWorkerCommandSchema.shape.environment,
  callback: z.string().max(1024).refine((callback) => bindingCallback(callback)?.protocol === 'https:'),
  controlPlaneIssuer: AppAccessWorkerCommandSchema.shape.controlPlaneIssuer,
  dependencyId: dependencyPlacement.shape.id,
  requiredInputs: z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/)).min(1).max(100),
  hostingDeploymentId: z.string().min(1).max(160),
});
export type ProvisionedAppAccessWorker = z.infer<typeof ProvisionedAppAccessWorkerSchema>;
const ProvisionedAppAccessGrantsWorkerSchema = ProvisionedAppAccessWorkerSchema.extend({
  intent: AppAccessGrantsWorkerSchema.shape.intent, expectedHostingDeploymentId: AppAccessGrantsWorkerSchema.shape.expectedHostingDeploymentId,
});
export type ProvisionedAppAccessGrantsWorker = z.infer<typeof ProvisionedAppAccessGrantsWorkerSchema>;
const recoveryTarget = { binding: z.union([AppAccessWorkerCommandSchema, ProvisionedAppAccessWorkerSchema]), deploymentId: z.uuid() };
export const AppRecoveryWorkerSchema = z.discriminatedUnion('mode', [
  z.strictObject({ ...recoveryTarget, mode: z.literal('read') }),
  z.strictObject({ ...recoveryTarget, mode: z.literal('configure'), revision: z.number().int().nonnegative(),
    requestKey: z.uuid(), envelope: z.string().min(1).max(4096) }),
  z.strictObject({ ...recoveryTarget, mode: z.literal('disconnect'), revision: z.number().int().positive() }),
  z.strictObject({ ...recoveryTarget, mode: z.literal('send'), revision: z.number().int().positive(),
    grantId: z.uuid(), grantRevision: z.uuid(), operationId: z.uuid(), approvedUntil: z.iso.datetime(),
    hostingDeploymentId: z.string().min(1).max(160), issuer: z.url(), accountDigest: z.string().regex(/^[a-f0-9]{64}$/) }),
]);
export type AppRecoveryWorker = z.infer<typeof AppRecoveryWorkerSchema>;
export const ServiceBindingSuccessorCommandSchema = ServiceBindingConsumerCommandSchema.omit({ action: true }).extend({
  mode: z.enum(['stage', 'observe', 'activate', 'retire', 'restore']), planId: z.uuid(), deploymentId: z.uuid(), preparationPlanId: z.uuid().optional(),
  previous: ServiceBindingConsumerPeerSchema.pick({ requestId: true, approvalId: true, providerApiOrigin: true }),
}).strict().refine((value) => value.requestId !== value.previous.requestId &&
  (value.mode === 'stage' || value.mode === 'observe' ? !value.preparationPlanId : value.preparationPlanId && value.preparationPlanId !== value.planId));
export type ServiceBindingSuccessorCommand = z.infer<typeof ServiceBindingSuccessorCommandSchema>;

const selectedRelease = { release: MarketplaceReleaseSelectionSchema.optional() };
const empty = z.object({}).strict().optional();
const target = z.object({ projectId: z.string().min(1), deploymentId: z.string().min(1) }).strict();
export const PrivateLaunchTemplateSchema = z.enum(['shared-identity', 'starter-worker']);
export type PrivateLaunchTemplate = z.infer<typeof PrivateLaunchTemplateSchema>;
const domain = target.extend({ hostname: z.string().min(1).max(253) });
const encoded = z.string().regex(/^[a-zA-Z0-9+/=]+$/);
const boundEnvironment = z.object({
  target: HostingTargetSchema,
  environment: z.string().min(1).max(64),
  service: z.string().min(1).max(64).optional(),
}).strict();
export const AppSecretEnvelopeSchema = z.string().max(65536)
  .regex(/^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/);
const appSecretTarget = z.strictObject({
  target: HostingTargetSchema.extend({ workspaceId: z.string().min(1).max(128) }),
  environment: z.enum(['production', 'staging']),
  planHash: z.string().min(1).max(160),
  projectId: z.string().min(1).max(160).optional(),
});
const appVaultTarget = z.strictObject({
  target: HostingTargetSchema,
  environment: z.enum(['production', 'staging']),
});
const appSecretName = z.string().min(1).max(128).regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/);
const appSecretDeclaration = z.strictObject({
  name: appSecretName,
  services: z.array(z.string().min(1).max(128).regex(/^[A-Za-z0-9_.-]+$/)).min(1).max(100),
});
export const AppSecretPresenceSchema = z.array(z.strictObject({
  name: appSecretName, status: z.enum(['set', 'missing', 'unverifiable']),
})).max(100);
export type AppSecretTarget = z.infer<typeof appSecretTarget>;
const appDomainTarget = appSecretTarget.omit({ planHash: true }).extend({
  projectId: z.string().min(1).max(160), service: AppDomainServiceSchema, command: AppDomainCommandSchema,
});
export type AppDomainTarget = z.infer<typeof appDomainTarget>;
const volumeMount = ExistingVolumeSelectionSchema.omit({ resourceId: true });
export const HostingVolumeChoicesSchema = ExistingVolumeSelectionSchema.extend({
  displayName: z.string().min(1).max(120).optional(),
}).array().max(100);
const reviewedConfiguration = z.strictObject({ projectId: z.string().min(1).max(160),
  name: z.string().max(128).regex(/^[A-Za-z_][A-Za-z0-9_.-]*$/), value: z.string().min(1).max(4096) });
export type ReviewedConfigurationWrite = z.infer<typeof reviewedConfiguration>;
const reviewedMemoryResize = z.strictObject({
  projectId: z.string().min(1).max(160),
  cpu: z.number().positive(),
  previousMemoryMiB: z.number().int().positive(),
  memoryMiB: z.number().int().positive(),
});
export type ReviewedMemoryResize = z.infer<typeof reviewedMemoryResize>;

export const ReviewedRedeploySchema = boundEnvironment.extend({
  previous: AppDeploymentServiceSchema.array().min(1).max(100),
  plan: InfraPlanSchema.optional(),
  checkOnly: z.literal(true).optional(),
  configuration: reviewedConfiguration.optional(),
  resize: reviewedMemoryResize.optional(),
  dependencyRenewal: z.strictObject({ operationId: z.string().uuid(), projectId: z.string().min(1).max(160),
    placements: dependencyPlacement.array().min(1).max(32), onlyPlacement: z.literal(true).optional() }).optional(),
}).refine(({ configuration, service, dependencyRenewal, plan, resize }) =>
  (!configuration || Boolean(service)) &&
  (!resize || Boolean(service && !configuration && !dependencyRenewal && resize.memoryMiB !== resize.previousMemoryMiB)) &&
  (!dependencyRenewal || Boolean(plan && !service && !configuration &&
    (!dependencyRenewal.onlyPlacement || dependencyRenewal.placements.length === 1))));
export const ReviewedRedeployResultSchema = z.union([z.enum(['ready', 'submitted', 'stale', 'registry', 'uncertain', 'pending']),
  z.strictObject({ configurationDeploymentId: z.string().min(1).max(160) })]);
export type ReviewedRedeploy = z.infer<typeof ReviewedRedeploySchema>;
export type ReviewedRedeployResult = z.infer<typeof ReviewedRedeployResultSchema>;

const rollbackWitness = z.strictObject({
  volumes: z.array(z.string().min(1).max(160)).max(100),
  recordDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
export const ReviewedImageRollbackSchema = z.strictObject({
  target: HostingTargetSchema, plan: InfraPlanSchema, previous: ImageSwitchPinSchema,
  probe: MarketplaceRecoveryDeclarationSchema.optional(), witness: rollbackWitness.optional(),
  update: z.strictObject({ bindingVariables: z.record(appSecretName, z.array(appSecretName).max(100)),
    provisionerService: z.string().max(63).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional() }).optional(),
  readOnly: z.enum(['check', 'verify']).optional(),
}).refine(({ update, probe, witness, readOnly }) => (!update || !probe) && (readOnly === 'check' || witness !== undefined));
export const ImageRollbackResultSchema = z.strictObject({ snapshot: StateSnapshotSchema, witness: rollbackWitness });
export type ReviewedImageRollback = z.infer<typeof ReviewedImageRollbackSchema>;
export type ImageRollbackResult = z.infer<typeof ImageRollbackResultSchema>;

const appBackupInput = { target: HostingTargetSchema, plan: InfraPlanSchema, pin: ImageSwitchPinSchema };
export const RetainedLifecycleCommandSchema = z.discriminatedUnion('mode', [
  z.strictObject({ ...appBackupInput, mode: z.literal('review_stop') }),
  z.strictObject({ ...appBackupInput, mode: z.literal('stop'), saved: RailwayRetainedPlacementSchema }),
  z.strictObject({ ...appBackupInput, mode: z.literal('review_resume'), saved: RailwayRetainedPlacementSchema,
    bindingVariables: z.record(appSecretName, z.array(appSecretName).max(100)) }),
  z.strictObject({ ...appBackupInput, mode: z.literal('resume'), saved: RailwayRetainedPlacementSchema,
    bindingVariables: z.record(appSecretName, z.array(appSecretName).max(100)) }),
]);
export type RetainedLifecycleCommand = z.infer<typeof RetainedLifecycleCommandSchema>;

export const EnvironmentRemovalCommandSchema = z.discriminatedUnion('mode', [
  z.strictObject({ ...appBackupInput, mode: z.literal('review_remove'), stopped: RailwayRetainedPlacementSchema.optional() }),
  z.strictObject({ ...appBackupInput, mode: z.literal('remove'), removal: RailwayEnvironmentRemovalSchema,
    projectName: z.string().min(1).max(160).regex(/^[a-z0-9][a-z0-9-]*$/).optional() }),
]);
export type EnvironmentRemovalCommand = z.infer<typeof EnvironmentRemovalCommandSchema>;

export const AppBackupCommandSchema = z.discriminatedUnion('mode', [
  z.strictObject({ ...appBackupInput, mode: z.literal('inventory') }),
  BackupScheduleChangeSchema.extend({ ...appBackupInput, mode: z.literal('schedule') }),
  z.strictObject({ ...appBackupInput, mode: z.literal('scheduled') }),
  z.strictObject({ ...appBackupInput, mode: z.literal('prepare'), probe: MarketplaceRecoveryDeclarationSchema.optional() }),
  z.strictObject({ ...appBackupInput, mode: z.literal('checkpoint'), checkpoint: AppCheckpointIntentSchema,
    probe: MarketplaceRecoveryDeclarationSchema.optional() }),
]);
export type AppBackupCommand = z.infer<typeof AppBackupCommandSchema>;

const command = <const Action extends string, Body extends z.ZodType>(action: Action, body: Body) =>
  z.object({ action: z.literal(action), body }).strict();

export const PrivateRegistryKeyInputSchema = z.object({ label: z.string().trim().min(1).max(80) }).strict();
export const PrivateRegistryKeySchema = PrivateRegistryKeyInputSchema.extend({ id: z.uuid(), createdAt: z.iso.datetime() });
export const IssuedPrivateRegistryKeySchema = PrivateRegistryKeySchema.extend({
  password: z.string().regex(/^[a-zA-Z0-9_-]{43}$/),
});
export const SpokeCiRegistryKeyInputSchema = PrivateRegistryKeyInputSchema.extend({
  repository: z.string().max(80).regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/),
});
export const SpokeCiRegistryKeySchema = PrivateRegistryKeySchema.extend({
  repository: SpokeCiRegistryKeyInputSchema.shape.repository,
  image: z.string().min(1).max(512),
});
export const IssuedSpokeCiRegistryKeySchema = SpokeCiRegistryKeySchema.extend({
  password: IssuedPrivateRegistryKeySchema.shape.password,
});

export const CustomerHostingCommandSchema = z.discriminatedUnion('action', [
  command('report', empty),
  command('setup', z.object({ identityPolicy: z.literal(true).optional(), vaultOnly: z.literal(true).optional() }).strict().optional()),
  command('vault-recovery', z.object({ action: z.enum(['initialize', 'unlock', 'migrate_seal']),
    encryptedHandoff: z.string().min(40).max(131072).regex(/^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/) }).strict()),
  command('vault-recovery-file', empty),
  command('start', z.object(selectedRelease).strict().optional()),
  command('template-report', z.object({ template: PrivateLaunchTemplateSchema }).strict()),
  command('template-start', z.discriminatedUnion('template', [
    z.object({ template: z.literal('shared-identity'), bootstrap: encoded.length(512), ...selectedRelease }).strict(),
    z.object({ template: z.literal('starter-worker'), ...selectedRelease }).strict(),
  ])),
  command('template-restore', z.object({ template: PrivateLaunchTemplateSchema }).strict()),
  command('template-remove', HostingRemovalSchema.extend({ template: PrivateLaunchTemplateSchema }).strict()),
  command('template-redeploy', target.extend({ template: PrivateLaunchTemplateSchema })),
  command('authorize', empty),
  command('initialize', z.object({ publicKey: encoded.min(500).max(1024) }).strict()),
  command('unlock', z.object({ recovery: encoded.min(500).max(640), migrate: z.literal(true).optional() }).strict()),
  command('callback', z.object({
    code: z.string().max(1024), state: z.string().max(1024), issuer: z.string().max(1024), error: z.string().max(1024),
  }).strict()),
  command('redeploy', target),
  command('remove', HostingRemovalSchema),
  command('marketplace-status', empty),
  command('marketplace-catalog', empty),
  command('marketplace-public-catalog', empty),
  command('marketplace-platforms', empty),
  command('marketplace-platform-releases', MarketplacePlatformReleaseSchema.pick({ platformId: true })),
  command('marketplace-purchase-options', MarketplacePlatformReleaseSchema.pick({ platformId: true })),
  command('marketplace-product-browse', z.strictObject({
    path: z.string().regex(/^\/(?:system|(?:platforms|integrations)(?:\/[A-Za-z0-9][A-Za-z0-9._~-]{0,159}(?:\/releases(?:\/[A-Za-z0-9][A-Za-z0-9._~-]{0,159})?)?)?)$/),
    query: z.partialRecord(z.enum(['q', 'kind', 'publisher', 'topic', 'technology', 'price', 'sort', 'cursor', 'limit', 'category']),
      z.union([z.string().max(2048), z.number().int()])),
  })),
  command('marketplace-extension-bridge', z.strictObject({
    path: z.string().max(512), method: z.enum(['GET', 'POST']), cursor: z.string().max(2048).optional(),
    requestKey: z.string().min(16).max(160).optional(), body: z.string().max(65536).optional(),
  })),
  command('marketplace-shared-services', z.strictObject({
    serviceId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/).optional(),
    capability: z.string().min(1).max(120).optional(), contractVersion: z.string().min(1).max(64).optional(),
    limit: z.number().int().min(1).max(100).optional(), cursor: z.string().min(1).max(2048).optional(),
  })),
  command('marketplace-publish-service', z.strictObject({
    hubTeamId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
    requestKey: z.uuid(), advertisement: ServiceAdvertisementSchema,
  })),
  command('marketplace-withdraw-service', z.strictObject({
    requestKey: z.uuid(), serviceId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/),
  })),
  command('marketplace-prepare-service-message', ServiceRelayPrepareSchema),
  command('service-binding-provider', ServiceBindingProviderCommandSchema),
  command('service-binding-consumer', ServiceBindingConsumerCommandSchema),
  command('read-app-access-authority', AppAccessWorkerCommandSchema),
  command('app-access-grants', AppAccessGrantsWorkerSchema),
  command('read-provisioned-app-access', ProvisionedAppAccessWorkerSchema),
  command('provisioned-app-access-grants', ProvisionedAppAccessGrantsWorkerSchema),
  command('app-sign-in-recovery', AppRecoveryWorkerSchema),
  command('service-binding-successor', ServiceBindingSuccessorCommandSchema),
  command('service-identity-provider', ServiceIdentityProviderCommandSchema),
  command('marketplace-send-service-message', PreparedServiceRelaySchema),
  command('marketplace-read-service-messages', ServiceRelayPollSchema),
  command('marketplace-acknowledge-service-message', ServiceRelayAckSchema),
  command('marketplace-product-acquire', z.strictObject({
    releaseId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/),
    orderId: z.uuid().optional(), requestKey: z.string().min(16).max(160),
  })),
  command('marketplace-verify-receipt', z.strictObject({ target: HostingTargetSchema, receipt: MarketplaceAcquisitionReceiptSchema })),
  command('marketplace-verify-install', z.object({ target: HostingTargetSchema, release: MarketplacePlatformAcquisitionInputSchema }).strict()),
  command('marketplace-copy-status', MarketplaceAcquisitionReceiptSchema),
  command('marketplace-copy-start', MarketplaceAcquisitionReceiptSchema),
  command('registry-release-status', MarketplaceAcquisitionReceiptSchema),
  command('registry-release-sync', MarketplaceAcquisitionReceiptSchema),
  command('registry-keys-list', MarketplaceAcquisitionReceiptSchema),
  command('registry-key-create', z.object({
    receipt: MarketplaceAcquisitionReceiptSchema,
    input: PrivateRegistryKeyInputSchema,
  }).strict()),
  command('registry-key-revoke', z.object({
    receipt: MarketplaceAcquisitionReceiptSchema,
    keyId: PrivateRegistryKeySchema.shape.id,
  }).strict()),
  command('registry-ci-keys-list', empty),
  command('registry-ci-key-create', SpokeCiRegistryKeyInputSchema),
  command('registry-ci-key-revoke', z.object({ keyId: SpokeCiRegistryKeySchema.shape.id }).strict()),
  command('marketplace-listing-decision', MarketplaceListingWorkerCommandSchema),
  command('marketplace-submit-release', z.strictObject({
    planId: z.uuid(), draftReleaseId: z.string().regex(/^release-[a-f0-9]{33}$/),
    digest: z.string().regex(/^sha256:[a-f0-9]{64}$/), projection: z.record(z.string(), z.unknown()),
  })),
  command('marketplace-enroll', z.object({ handoff: z.string().regex(/^[0-9a-f-]{36}:[A-Za-z0-9_-]{43}$/) }).strict()),
  command('marketplace-managed-status', empty),
  command('marketplace-start-pairing', empty),
  command('marketplace-disconnect-target', empty),
  command('marketplace-disconnect', z.object({ revision: z.number().int().positive(), planId: z.uuid() }).strict()),
  command('registry-status', empty),
  command('registry-fleet-verify', z.strictObject({
    images: z.array(z.string().min(1).max(768)).max(100),
  })),
  command('registry-upstream-attach', RegistryUpstreamAttachSchema),
  command('registry-verify-build', SpokeBuildImagesSchema),
  command('registry-managed-keys', empty),
  command('registry-managed-key-issue', z.strictObject({
    intent: ManagedRegistryKeyInputSchema,
    requestDigest: z.string().regex(/^[a-f0-9]{64}$/),
    receipt: MarketplaceAcquisitionReceiptSchema.optional(),
  })),
  command('registry-managed-key-revoke', z.strictObject({ id: z.uuid() })),
  command('github-connection-status', empty),
  command('github-starter-inspect', GithubStarterSourceSchema),
  command('github-starter-publish', GithubStarterPublishSchema),
  command('github-build-dispatch', GithubBuildRequestSchema),
  command('github-build-observe', GithubBuildObservationSchema),
  command('github-compose-source', GithubComposeReadSchema),
  command('github-repository-tags', GithubTagRequestSchema),
  command('github-compose-files', GithubComposeFilesRequestSchema),
  command('github-public-tag', GithubPublicSourceReleaseSchema),
  command('github-release-image', z.strictObject({
    source: GithubComposeReadSchema, service: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(63),
    singleBuild: z.boolean(),
  })),
  command('registry-check-public-image', z.strictObject({ image: z.string().min(1).max(512) })),
  command('registry-resolve-source-image', z.strictObject({ image: z.string().min(1).max(512) })),
  command('registry-collect-source-image', z.strictObject({
    app: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(63),
    service: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(63), image: z.string().min(1).max(512),
  })),
  command('github-register', GithubRegistrationSchema),
  command('github-disconnect-target', empty),
  command('github-disconnect', GithubDisconnectSchema),
  command('railway-workspace-token', z.strictObject({
    workspaceId: z.string().min(1).max(160).regex(/^[A-Za-z0-9][A-Za-z0-9._~-]*$/),
    requestKey: z.string().min(16).max(160),
    encryptedHandoff: z.string().max(8192).regex(/^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/),
  })),
  command('railway-token-review-prepare', z.strictObject({
    installationId: z.string().min(1).max(160), session: z.string().regex(/^[a-f0-9]{64}$/),
    action: z.enum(['connect', 'replace']), requestKey: z.string().min(16).max(160),
    encryptedHandoff: z.string().max(8192).regex(/^v1\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/),
  })),
  command('railway-token-review-decide', z.strictObject({
    installationId: z.string().min(1).max(160), session: z.string().regex(/^[a-f0-9]{64}$/),
    reviewId: z.uuid(), digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    decision: z.enum(['confirm', 'cancel']), requestKey: z.string().min(16).max(160),
  })),
  command('railway-token-status', empty),
  command('railway-disconnect-target', empty),
  command('railway-disconnect', z.object({ revision: z.number().int().positive(), resource: z.string().min(1).max(256), planId: z.uuid() }).strict()),
  command('marketplace-connect-managed', z.object({ hubTeamId: z.string().min(1).max(128),
    enrollmentIntentId: z.uuid().optional(), requestKey: z.string().min(16).max(160) }).strict()),
  command('domains-list', target),
  command('domain-attach', domain),
  command('domain-detach', domain),
  command('brand-read', target),
  command('brand-apply', target.extend({ value: z.string().max(60) })),
  command('hosting-volume-check', z.strictObject({
    target: HostingTargetSchema,
    environment: z.enum(['production', 'staging']),
    selections: z.array(ExistingVolumeSelectionSchema).min(1).max(100),
  })),
  command('hosting-volume-choices', z.strictObject({
    target: HostingTargetSchema,
    environment: z.enum(['production', 'staging']),
    mounts: volumeMount.array().min(1).max(100),
  })),
  command('hosting-fleet-sealed-inputs', z.strictObject({
    teamId: z.string().max(160), appId: z.string().max(160), environment: z.enum(['staging', 'production']),
    assignmentId: z.uuid(), operationId: z.uuid(), placementId: z.uuid(), servicePlanDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    expiresAt: z.iso.datetime({ offset: true }), ephemeralPublicKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    r2: appIntegrationEvidence.shape.r2,
    managedPostgres: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(63).optional(),
    inputs: z.array(z.strictObject({ ref: z.string().regex(/^input-[a-f0-9]{64}$/), service: z.string().regex(/^[a-z0-9-]{1,160}$/),
      variable: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/), required: z.literal(false).optional() })).max(100),
  })),
  command('hosting-app-provider', z.strictObject({
    adapter: z.enum(['cloudflare', 'railway']),
    mode: z.literal('preview'),
    target: HostingTargetSchema, plan: InfraPlanSchema,
  })),
  command('hosting-apply', z.object({ target: HostingTargetSchema, plan: InfraPlanSchema,
    oidc: z.strictObject({ operatorIssuer: z.string().url(), placements: oidcPlacement.array().min(1).max(32) }).optional(),
    dependencies: z.strictObject({ operatorIssuer: z.string().url(), placements: dependencyPlacement.array().min(1).max(32) }).optional() }).strict()),
  command('hosting-app-domains', appDomainTarget),
  command('hosting-secret-presence', appSecretTarget.extend({ secrets: appSecretDeclaration.array().min(1).max(100) })),
  command('hosting-secret-place', appSecretTarget.extend({
    secret: appSecretDeclaration, requestKey: z.string().min(1).max(160), envelope: AppSecretEnvelopeSchema,
  })),
  command('hosting-draft-secret-presence', appVaultTarget.extend({ secrets: appSecretDeclaration.array().min(1).max(100) })),
  command('hosting-draft-secret-save', appVaultTarget.extend({
    secret: appSecretDeclaration, requestKey: z.string().min(1).max(160), envelope: AppSecretEnvelopeSchema,
  })),
  command('hosting-staging-release', z.object({
    target: HostingTargetSchema, plan: InfraPlanSchema, previous: MarketplaceReleasePinSchema,
    bindingVariables: z.record(z.string().min(1), z.array(z.string().min(1))).optional(),
    recovery: z.object({ probe: MarketplaceRecoveryDeclarationSchema, checkpoint: MarketplaceRecoveryCheckpointSchema }).strict().optional(),
    readOnly: z.literal('verify').optional(),
  }).strict().refine(({ recovery, target, readOnly }) => !readOnly || Boolean(recovery && target.workspaceId))),
  command('hosting-promote-release', z.object({
    target: HostingTargetSchema, plan: InfraPlanSchema, previous: MarketplaceReleasePinSchema,
    staged: MarketplaceReleasePinSchema,
    reviewedStagingPlan: InfraPlanSchema.optional(),
    readOnly: z.enum(['check', 'verify']).optional(),
    bindingVariables: z.record(z.string().min(1), z.array(z.string().min(1))),
    stagedBindingVariables: z.record(z.string().min(1), z.array(z.string().min(1))),
  }).strict().refine(({ reviewedStagingPlan, readOnly }) => !readOnly || Boolean(reviewedStagingPlan))),
  command('hosting-rollback-images', ReviewedImageRollbackSchema),
  command('hosting-app-backups', AppBackupCommandSchema),
  command('hosting-stage-build', z.strictObject({
    target: HostingTargetSchema, plan: InfraPlanSchema, previous: ImageSwitchPinSchema,
    readOnly: z.enum(['check', 'verify']).optional(),
  })),
  command('hosting-promote-build', z.strictObject({
    target: HostingTargetSchema, plan: InfraPlanSchema, previous: ImageSwitchPinSchema, staged: ImageSwitchPinSchema,
    reviewedStagingPlan: InfraPlanSchema, readOnly: z.enum(['check', 'verify']).optional(),
  })),
  command('hosting-observe', HostingTargetSchema.extend({ settledOnly: z.literal(true).optional() })),
  command('hosting-recovery-inventory', z.object({
    target: HostingTargetSchema,
    pin: MarketplaceRecoveryInputSchema.shape.expectedPin,
    plan: InfraPlanSchema,
    verifyImages: z.boolean(),
    probe: MarketplaceRecoveryDeclarationSchema.optional(),
  }).strict()),
  command('hosting-recovery-apply', z.object({
    target: HostingTargetSchema, plan: InfraPlanSchema, previous: MarketplaceReleasePinSchema,
    checkpoint: AppRestoreCheckpointSchema, probe: MarketplaceRecoveryDeclarationSchema,
    fallback: z.strictObject({ id: z.uuid(), backup: AppRestoreCheckpointSchema.shape.backup, artifact }).optional(),
    bindingVariables: z.record(z.string().min(1), z.array(z.string().min(1))),
    sourceVolumeInstanceId: MarketplaceRecoveryCheckpointSchema.shape.target.shape.volumeInstanceId.optional(),
    reviewStep: z.enum(['prepare', 'inspect', 'apply']).optional(),
    replacementVolumeId: MarketplaceRecoveryCheckpointSchema.shape.target.shape.volumeInstanceId.optional(),
  }).strict()),
  command('hosting-remove', z.object({ target: HostingTargetSchema, options: HostingRemovalSchema }).strict()),
  command('hosting-redeploy', boundEnvironment),
  command('hosting-redeploy-reviewed', ReviewedRedeploySchema),
  command('hosting-retained-lifecycle', RetainedLifecycleCommandSchema),
  command('hosting-environment-removal', EnvironmentRemovalCommandSchema),
]);

export const MarketplaceCopyStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.enum(['available', 'copying', 'failed']) }).strict(),
  z.object({ state: z.literal('saved'), verifiedAt: z.iso.datetime() }).strict(),
]);

const registryImage = MarketplacePlatformReleaseSchema.shape.images.element;
export const PrivateRegistryReleaseStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.enum(['unconfigured', 'available', 'syncing', 'failed']) }).strict(),
  z.object({
    state: z.literal('ready'),
    registry: z.url(),
    verifiedAt: z.iso.datetime(),
    images: z.array(z.object({ published: registryImage, retained: registryImage }).strict()).min(1).max(24),
  }).strict(),
]);
export type PrivateRegistryReleaseStatus = z.infer<typeof PrivateRegistryReleaseStatusSchema>;

export type CustomerHostingCommand = z.infer<typeof CustomerHostingCommandSchema>;
