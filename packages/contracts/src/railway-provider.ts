import { sharedCredentialProvisionerInput } from './deployment-dependency.ts';
import { templateReference } from './railway-template-service.ts';
import { reconcileWorkloads, verifiedWorkload } from './workload-evidence.ts';
import { namedRailwayHostnames } from './railway-hostname.ts';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { deployRailwayTemplate, railwayPostgresTemplate, readPrivateRailwayDatabase } from './railway-template.ts';
import {
  HostingProjectNotFound, InfraPlanSchema, KEEP_DATA_FEATURE, OPERATIONS, managedDatabaseIssues, planIssues,
  CONTRACT_VERSION,
  existingVolumeSelections, type ApplyResult, type CapabilityInfo, type DeleteOptions, type DeleteResult, type EnvironmentPlan, type InfraPlan, type ExistingVolumeSelection, type InfraProvider,
  type Issue, type RedeployResult, type SecretPresence, type SecretWriteResult, type ServicePlan, type StateSnapshot,
} from './infra.ts';
import {
  HttpRailwayTransport, RailwayAuthorizationDenied, type RailwayCredential, type RailwayCredentialSource, type RailwayTransport,
} from './railway-transport.ts';
import { readRailwayCustomDomain, railwayServiceDomains, type RailwayCustomDomain } from './railway-domains.ts';
import type { AppDomainTarget } from './customer-hosting-commands.ts';
import { appDomainReadinessProbe, observeRailwayAppDomains, railwayIngress } from './railway-app-domains.ts';
import { redactCredentialShaped } from './managed-action.ts';
import { configureRailwayService, configureRailwayServiceLimits, matchesRailwayMemoryLimit, readRailwayServiceLimits, createRailwayServiceDomain, deleteRailwayVariable, deployRailwayService, placeNamedRailwayServiceDomain, readRailwayServiceVariableNames, writeRailwayServiceVariables, writeRailwayVariable } from './railway-service.ts';
import { reportableWorkerServices } from './worker-report-grant.ts';
import { activeIdentityInputs, bindingCallback, successorIdentityInputs, type IdentityActivationInputs, type SuccessorIdentityInputs } from './service-binding-peer.ts';
import { createRailwayEnvironment, createRailwayProject, listRailwayProjects, railwayPlanMarker as MARKER,
  railwayProjectDescription, readRailwayProjectPlacement, updateRailwayProjectDescription } from './railway-project.ts';
import { railwayRetainedVolumeIds, requestRailwayVolumeDeletion, stopRailwayDeployments, wipeRailwayProject, type RailwayDeployment } from './railway-removal.ts';
import { RailwayRetainedPlacementSchema, readRetainedPlacement, requireRetainedState, resumeRailwayWorkloads, type RailwayRetainedPlacement } from './railway-retained-lifecycle.ts';
import { RailwayEnvironmentRemovalSchema, scopedRemovalEvidence, type RailwayEnvironmentRemoval, type RailwayEnvironmentRemovalResult } from './railway-environment-removal.ts';
import { ReleaseSwitchBlocked, type ImageSwitchPin, type MarketplaceReleasePin } from './marketplace-release-update.ts';
import { MarketplaceRecoveryBlocked, MarketplaceRecoveryDeclarationSchema, MarketplaceRecoveryInventorySchema, MarketplaceRecoveryProbeSchema,
  type MarketplaceRecoveryCheckpoint, type MarketplaceRecoveryDeclaration } from './marketplace-recovery.ts';
import { AppBackupInventorySchema, AppBackupPlacementSchema, AppCheckpointResultSchema, ScheduledAppBackupInventorySchema, appBackupScopes,
  type AppCheckpointIntent, type AppBackupPlacement, type BackupScheduleChange } from './app-recovery.ts';
import { reconcileRailwayBackupSchedule, railwayBackupSchedules, railwayCheckpointBackup, railwayScheduledBackups,
  railwayVolumeBackups } from './railway-backups.ts';

function reviewRemovalPlacement(projectId: string, environmentId: string, recipe: EnvironmentPlan,
  idFor: (name: string) => string | undefined, instances: ReadonlyMap<string, InstanceInfo>, volumes: VolumeAttachment[]) {
  const invalid = () => new Error('The reviewed Railway removal scope changed or could not be verified');
  const declared = [...recipe.databases, ...recipe.services];
  if (declared.length !== instances.size || recipe.buckets.length) throw invalid();
  const workloads = declared.map(({ name }) => {
    const serviceId = idFor(name);
    const current = serviceId && instances.get(serviceId);
    if (!serviceId || !current || current.hasRepository || !current.deploymentId || current.image === 'unknown') throw invalid();
    const [repository, pinned] = current.image.split('@');
    const digest = current.latestImageDigest ?? pinned;
    if (!digest || pinned && pinned !== digest) throw invalid();
    return { name, serviceId, instanceId: current.instanceId, sourceImage: current.image,
      image: repository + '@' + digest, deploymentId: current.deploymentId };
  });
  const mounts = volumes.map(({ id, volumeId, serviceId, mountPath, isPendingDeletion }) => {
    if (!id || !serviceId || !mountPath || isPendingDeletion || !workloads.some(row => row.serviceId === serviceId)) throw invalid();
    return { id, volumeId, serviceId, mountPath };
  }).sort((a, b) => a.id.localeCompare(b.id));
  for (const declared of appBackupScopes(recipe)) {
    const matches = mounts.filter(({ serviceId, mountPath, volumeId }) => serviceId === idFor(declared.service) &&
      (!('mountPath' in declared) || declared.mountPath === mountPath) &&
      (!('existingVolumeId' in declared) || declared.existingVolumeId === volumeId));
    if (matches.length !== 1) throw invalid();
  }
  return RailwayRetainedPlacementSchema.parse({ projectId, environmentId, workloads, volumes: mounts });
}

const railwayProjectNameLimit = 32;
const terminalRemovalDeployment = new Set(['FAILED', 'CRASHED', 'REMOVED', 'SKIPPED']);

function compactRailwayProjectName(name: string): string {
  if (name.length <= railwayProjectNameLimit) return name;
  const suffix = createHash('sha256').update(name).digest('hex').slice(0, 6);
  return name.slice(0, railwayProjectNameLimit - suffix.length - 1).replace(/-+$/, '') + '-' + suffix;
}

/**
 * Railway provider. Its contract version is DERIVED (D59); `InfraPlan.contract` carries it, and it is
 * never restated in prose -- an earlier version of this line said `contract 1.0.0` and outlived the literal.
 *
 * Written against measured behaviour rather than documentation summaries
 * (docs/research/railway-token-and-sealing-2026-11-08.md): a workspace grant creates projects,
 * environments and project tokens; the minted environment-scoped token does service work and authenticates
 * only in `Project-Access-Token`; a sourceless service consumes no deploy; `serviceInstanceDeploy` reaches
 * SUCCESS.
 *
 * Two gaps are reported instead of hidden. Resource ceilings are not expressible through this API, and
 * databases/buckets are not implemented here — so an apply that asks for either comes back with visible
 * failures rather than a green that means something else.
 *
 * Nothing in this file persists or returns a secret value. Literal configuration is written; secrets are
 * verified by **name presence** through `Environment.config`, measured to redact values, and are never read
 * through `variables()`.
 */

/**
 * The one naming rule (D57, amended): a Railway service is named for the compose definition's service key
 * and the environment it belongs to.
 *
 * `physicalServiceName(logical, environment) => `${logical}-${environment.toLowerCase()}``, always, for every
 * environment, with no exceptions. The compose document's service key IS the base name; nothing else is
 * consulted, and nothing is observed -- not the project's current service list, not which environment a
 * service already runs in, not the free-text project description.
 *
 * The rule it replaces read the provider first and named a service bare when the project did not hold it yet
 * or when it already ran in this environment. That existed only to preserve the bare production names
 * (`api`, `identity`, `main`) platfolio's own services were created with before per-environment provisioning,
 * and the maintainer ruled that the preservation was not worth an observational rule: names are now
 * deterministic, so `--dry-run` says what will exist without asking the provider, a plan resolves the same in
 * any project, and the services that do not match the convention are renamed into it instead of being
 * preserved around. See {@link renameLegacyRow} for that path.
 */
export function physicalServiceName(logical: string, environment: string): string {
  return `${logical}-${environment.toLowerCase()}`;
}

/**
 * The physical names one environment's plan declares, keyed by logical name.
 *
 * Now a pure projection of the plan -- it used to be one read of `project.services` plus one of
 * `environment.serviceInstances` per environment, because the rule asked what the project already held.
 * Nothing here observes, which is also why no collision check is needed: two differing logical names cannot
 * resolve to the same physical name, and a plan that declares the same logical name twice is refused by
 * `planIssues` (`duplicate-service`, `duplicate-database`) rather than discovered here.
 */
function physicalNames(environment: string, logicalNames: readonly string[]): Map<string, string> {
  return new Map(logicalNames.map((name) => [name, physicalServiceName(name, environment)]));
}

/**
 * The complete `DeploymentStatus` enum, introspected live (BUILDING, CRASHED, DEPLOYING, FAILED,
 * INITIALIZING, NEEDS_APPROVAL, QUEUED, REMOVED, REMOVING, SKIPPED, SLEEPING, SUCCESS, WAITING). An
 * earlier map guessed at values and omitted NEEDS_APPROVAL -- the exact state a workspace approval gate
 * produces, and the one docs/design/06 says must surface to the tenant rather than look like a slow
 * deploy. Unknown values now map to 'pending' *and* are reported, so a provider change cannot silently
 * flatten a new state into "still starting".
 */
const STATUS_MAP: Record<string, ServiceStateStatus> = {
  SUCCESS: 'live',
  FAILED: 'failed',
  CRASHED: 'crashed',
  DEPLOYING: 'deploying',
  BUILDING: 'building',
  INITIALIZING: 'deploying',
  QUEUED: 'pending',
  WAITING: 'pending',
  PENDING: 'pending',
  NEEDS_APPROVAL: 'awaiting-approval',
  SLEEPING: 'sleeping',
  REMOVED: 'removed',
  REMOVING: 'removed',
  SKIPPED: 'removed',
};

/** Statuses the controller may keep polling on; anything else is terminal for a wait. */
/** Registry hosts that routinely hold private images; docker.io library images almost never do. */
const PRIVATE_CAPABLE_REGISTRIES = ['ghcr.io', 'quay.io', 'mcr.microsoft.com', 'public.ecr.aws'];

/**
 * Where a tenant should look when their own image fails to deploy. Narrow on purpose: platfolio cannot
 * verify pullability (no registry credential, by design) and must not read provider build logs, so this
 * never asserts a cause -- it names the one action only the tenant can take.
 */
export function registryPullHint(image: string): string | undefined {
  const host = image.split('/')[0] ?? '';
  if (!host.includes('.') && !host.includes('localhost')) return undefined;   // docker.io shorthand form
  if (!PRIVATE_CAPABLE_REGISTRIES.some((known) => host === known || host.endsWith(`.${known}`))) return undefined;
  return `"${image}" is pulled from ${host}, which routinely holds private repositories. If the deployment failed to start, the likely cause is that this Railway project cannot pull the image: attach a read-only registry credential for ${host} in the project's settings. platfolio cannot do this for you and does not hold such a credential -- it is yours to grant, and is never stored here.`;
}

const IN_FLIGHT: ReadonlySet<ServiceStateStatus> = new Set(['pending', 'building', 'deploying']);

type ServiceStateStatus = StateSnapshot['services'][number]['status'];
type RailwaySecretReference = { sourceService: string; targetService: string; name: string };

export interface RailwayProviderOptions {
  credentials: RailwayCredentialSource;
  transport?: RailwayTransport;
  workspaceId: string;
  /** An authorized instance can reserve its own project name in the customer workspace. */
  project?: { instanceId: string; name: string; existingId?: string; environment?: { name: 'staging' | 'production'; id: string } };
  /** Ephemeral credentials from the private worker, scoped to an exact fully qualified image pin. */
  registryCredentials?: (image: string) => { username: string; password: string } | undefined;
  releaseHealthFetch?: typeof fetch;
  /** Configure services, database references and volumes before the first service deployment. */
  deployAfterResources?: boolean;
  /** Services whose health is required before a dependent source is attached. */
  deploymentPrerequisites?: ReadonlyMap<string, ReadonlySet<string>>;
  refreshDeploymentDependencies?: boolean;
  /** First-party CI can supply an initial value for a declared, absent provider variable. */
  initialSecret?: (input: { environment: string; service: string; name: string }) => string | undefined;
  /** The private worker can restore a declared runtime value from its own Vault. */
  refreshAppSecret?: (input: { environment: string; service: string; name: string }) => boolean;
  appSecret?: (input: { environment: string; service: string; name: string }) => Promise<string | undefined>;
  /** First-party references to preserved variables in the same project and environment. */
  secretReferences?: readonly RailwaySecretReference[];
  /** Worker-local runtime configuration for a reviewed private service. */
  workerReportVariables?: (environment: string, service: string) => Record<string, string> | undefined;
  /** Engine kind -> Railway Template code; public catalog entries are read by code (#75). */
  databaseTemplates?: Record<string, string>;
  /**
   * Deploys this provider instance may trigger. The execution plane treats the tenant's daily ceiling as
   * external and hard, so the guard lives here instead of in the caller's memory.
   */
  deployBudget?: number;
  /** Wall-clock budget for waiting on a deployment to settle. */
  deployTimeoutMs?: number;
  pollIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

interface ServiceNode { id: string; name: string }
type VolumeAttachment = {
  id?: string;
  volumeId: string;
  volume: { name: string } | null;
  serviceId: string | null;
  mountPath: string | null;
  isPendingDeletion: boolean;
};
type VolumePage = {
  edges: { node: VolumeAttachment }[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};
type EnvironmentVolumePlan = NonNullable<InfraPlan['environments'][number]['volumes']>[number];

function matchingVolume(inventory: VolumeAttachment[], serviceId: string, mountPath: string, resourceId?: string): VolumeAttachment | undefined {
  const matches = inventory.filter((entry) => entry.serviceId === serviceId && entry.mountPath === mountPath);
  const [candidate] = matches;
  if (matches.length === 1 && candidate && !candidate.isPendingDeletion && (!resourceId || candidate.volumeId === resourceId)) return candidate;
}


interface EnvironmentNode { id: string; name: string }
interface ProjectNode { id: string; name: string; description?: string }
interface InstanceInfo {
  instanceId: string;
  deploymentId?: string;
  observedDeployment?: { id: string; digest: string };
  latestImageDigest?: string;
  hasRepository: boolean;
  rawStatus?: string | undefined;
  status: ServiceStateStatus;
  deploymentsStopped: boolean;
  removalStopped?: boolean;
  image: string;
  numReplicas: number;
  domainHosts: string[];
  customDomains?: RailwayCustomDomain[];
  /** Per-host state read from the provider: no hostname guessing anywhere in this file. */
  domainStates: Record<string, { dnsStatus: 'pending' | 'verified' | 'failed'; certificateStatus: 'pending' | 'issued' | 'failed' }>;
  /** Provider ids per host, so a failed certificate can be retried by id. */
  domainIds: Record<string, string>;
/** The records the provider asked for, read back rather than derived (D25). */
domainRecords: Record<string, NonNullable<StateSnapshot['domains'][number]['records']>>;
}


function railwayGeneratedIngress(host: string) {
  return host.endsWith('.generated.invalid') || host.endsWith('.up.railway.app');
}

const hasPreDeploy = (environment: EnvironmentPlan) => environment.services.some(({ preDeployCommand }) => Boolean(preDeployCommand));

type PlacementOutput = Pick<ApplyResult, 'services' | 'domains' | 'failures'> & { notes: NonNullable<ApplyResult['notes']> };

export class RailwayInfraProvider implements InfraProvider {
  // Annotated with the literal type on purpose: `readonly contract = CONTRACT_VERSION` infers
  // `string`, which widens a public field consumers narrow on -- a tightening for them even though it reads
  // as an improvement here. The baseline drift gate caught it as a removal.
  readonly contract: typeof CONTRACT_VERSION = CONTRACT_VERSION;

  private readonly credentials: RailwayCredentialSource;
  private readonly initialSecret: RailwayProviderOptions['initialSecret'];
  private readonly appSecret: RailwayProviderOptions['appSecret'];
  private readonly refreshAppSecret: RailwayProviderOptions['refreshAppSecret'];
  private readonly secretReferences: readonly RailwaySecretReference[];
  private readonly workerReportVariables: RailwayProviderOptions['workerReportVariables'];
  private readonly deployAfterResources: boolean;
  private readonly deploymentPrerequisites: RailwayProviderOptions['deploymentPrerequisites'];
  private readonly refreshDeploymentDependencies: boolean;
  private readonly transport: RailwayTransport;
  private readonly workspaceId: string;
  private readonly project: RailwayProviderOptions['project'];
  private readonly registryCredentials: RailwayProviderOptions['registryCredentials'];
  private readonly releaseHealthFetch: typeof fetch;
  private readonly deployBudget: number;
  private readonly deployTimeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  /** Engine kind -> Railway Template CODE. Catalog reads authorize by code: template(id:) answers
  /** "Not Authorized" for public entries even on the workspace grant (#75). */
  private readonly databaseTemplates: Record<string, string>;

  /** Deploys consumed so far; the caller reports this against the tenant's daily ceiling. */
  deploymentsUsed = 0;

  constructor(options: RailwayProviderOptions) {
    this.releaseHealthFetch = options.releaseHealthFetch ?? fetch;
    this.credentials = options.credentials;
    this.initialSecret = options.initialSecret;
    this.appSecret = options.appSecret;
    this.refreshAppSecret = options.refreshAppSecret;
    this.secretReferences = options.secretReferences ?? [];
    this.workerReportVariables = options.workerReportVariables;
    this.deployAfterResources = options.deployAfterResources ?? false;
    this.deploymentPrerequisites = options.deploymentPrerequisites;
    this.refreshDeploymentDependencies = options.refreshDeploymentDependencies ?? false;
    this.transport = options.transport ?? new HttpRailwayTransport();
    this.workspaceId = options.workspaceId;
    this.project = options.project;
    this.registryCredentials = options.registryCredentials;
    this.databaseTemplates = { postgres: railwayPostgresTemplate, ...options.databaseTemplates };
    this.deployBudget = options.deployBudget ?? 4;
    this.deployTimeoutMs = options.deployTimeoutMs ?? 180_000;
    this.pollIntervalMs = options.pollIntervalMs ?? 5_000;
    this.sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  }

  describe(): CapabilityInfo {
    return {
      provider: 'railway',
      contract: this.contract,
      // Derived from the shared OPERATIONS constant: a hand-copied list here is how a driver ends up claiming
      // (or denying) a verb it does or does not implement, out of step with the contract.
      // Copied, not passed through: the advertised set is mutable in the contract type while
      // OPERATIONS is a readonly tuple, and a driver must not be able to mutate the shared list.
      operations: [...OPERATIONS],
      // Managed database support follows the templates configured for this provider.
      // `per-environment-provisioning` replaced `environment-cloning`: every environment is created from its own
      // declaration, because a duplicated environment inherits the source's database configuration (D57).
      features: [KEEP_DATA_FEATURE, 'service-domains', 'custom-domains', 'literal-configuration', 'preserve-secret-references',
        'per-environment-tokens', 'deploy-waiting', 'per-environment-provisioning',
        ...Object.keys(this.databaseTemplates).filter((kind) => this.databaseTemplates[kind]).map((kind) => 'managed-' + kind)],
    };
  }

  nameGeneratedDomains = namedRailwayHostnames;

  validatePlan(plan: InfraPlan): Issue[] {
    const issues: Issue[] = planIssues(plan);
    const parsed = InfraPlanSchema.safeParse(plan);
    if (!parsed.success) return issues;
    issues.push(...managedDatabaseIssues(parsed.data, Object.keys(this.databaseTemplates).filter((kind) => this.databaseTemplates[kind])));

    if (plan.provider !== 'railway' && plan.provider !== 'sample') {
      issues.push({ path: ['provider'], code: 'unknown-provider', message: `railway provider asked to plan for "${plan.provider}"` });
    }
    for (const env of parsed.data.environments) {
      const preserved = (serviceName: string, name: string) => env.services.some((service) =>
        service.name === serviceName && service.secrets.some((secret) => secret.name === name && secret.source === 'preserve'));
      for (const { name, sourceService, targetService } of this.secretReferences) {
        const matches = this.secretReferences.filter((reference) => reference.targetService === targetService && reference.name === name);
        if (!preserved(sourceService, name) || !preserved(targetService, name) || matches.length !== 1 ||
            this.secretReferences.some((reference) => reference.targetService === sourceService && reference.name === name)) {
          issues.push({ path: ['environments', env.name, 'services', targetService, 'secrets', name],
            code: 'invalid-secret-reference', message: 'A reference needs one declared source secret and one declared target in the same environment.' });
        }
      }
      for (const service of env.services) {
        // Measured 2026-11-08: a tagless digest reference (`repo@sha256:…`) is accepted by the API and
        // then never deploys -- the deployment sat in DEPLOYING for 20+ minutes while `repo:tag@sha256:…`
        // reached SUCCESS in ~20 seconds. Digest pinning is a platfolio invariant, so the tag has to
        // travel with it rather than being discovered as a stuck deploy at 3am.
        const lastSlash = service.image.lastIndexOf('/');
        if (!service.image.slice(lastSlash + 1).includes(':')) {
          issues.push({ path: ['environments', env.name, 'services', service.name, 'image'], code: 'image-tag-missing', message: `Railway needs "repo:tag@digest"; "${service.image}" has no tag and will hang` });
        }
      }
      if (env.name.length > 64) issues.push({ path: ['environments', env.name], code: 'provider-name-limit', message: 'environment names are limited to 64 characters' });
      for (const d of env.domains) {
        const labels = d.host.split('.');
        if (labels.length < 2) issues.push({ path: ['environments', env.name, 'domains', d.host], code: 'host-form', message: 'host must include a domain suffix' });
        if (d.host.startsWith('*')) issues.push({ path: ['environments', env.name, 'domains', d.host], code: 'wildcard-explicit', message: 'wildcards are declared at the manifest level, not as plan domains' });
      }
      for (const b of env.buckets) {
        if (b.region && !/^[a-z]{2,4}(-[a-z])?$/.test(b.region)) issues.push({ path: ['environments', env.name, 'buckets', b.name, 'region'], code: 'region-form', message: `unrecognized region "${b.region}"` });
      }
    }
    return issues;
  }

  async applyPlan(plan: InfraPlan): Promise<ApplyResult> {
    const parsed = InfraPlanSchema.safeParse(plan);
    if (!parsed.success) {
      throw new Error(`railway applyPlan: plan failed schema validation (${parsed.error.issues.length} issues)`);
    }
    const invalid = this.validatePlan(plan);
    if (invalid.length) {
      const first = invalid[0]!;
      throw new Error(`railway applyPlan: plan is invalid — ${first.path}: ${first.message}`);
    }

    const failures: ApplyResult['failures'] = [];
    const notes: NonNullable<ApplyResult['notes']> = [];
    const services: StateSnapshot['services'] = [];
    const domains: ApplyResult['domains'] = [];

    const name = this.projectName(plan);
    const existing = await this.findProject(name);
    if (!existing && this.project && this.appSecret) {
      for (const { name: environment, services } of plan.environments) {
        for (const { name: service, secrets } of services) {
          for (const { name, source, required } of secrets) {
            if (required === false || source !== 'customer-held' && source !== 'preserve' ||
                this.secretReferences.some(({ targetService, name: reference }) => targetService === service && reference === name)) continue;
            const address = { environment, service, name };
            if (await this.appSecret(address).catch(() => undefined) || source === 'preserve' && this.initialSecret?.(address)) continue;
            failures.push({ step: `environments.${environment}.services.${service}.secrets.${name}`,
              code: 'secret-unavailable', message: `Save "${name}" in this workspace’s Vault before deploying.` });
          }
        }
      }
      if (failures.length) return { instanceId: plan.instanceId, planHash: plan.planHash, verified: false, services, domains, failures, noop: true };
    }
    const workspaceCredential = await this.credentials.workspace();
    const bound = this.project?.environment;
    if (bound) {
      if (!existing || !this.project?.existingId || plan.environments.length !== 1 || plan.environments[0]?.name !== bound.name) {
        throw new Error('Apply only the approved Railway project and environment');
      }
      this.scopedEnvironments(await this.environments(existing.id, workspaceCredential, true));
    }
    const pinned = plan.environments.flatMap((environment) => {
      const selections = existingVolumeSelections(environment);
      return selections.length ? [{ name: environment.name, selections }] : [];
    });
    if (pinned.length && (plan.environments.length !== 1 || !this.project || !existing || !this.ownsBoundProject(existing) ||
      !await this.volumeSelectionsMatch(existing.id, pinned, workspaceCredential))) {
      throw new Error('An existing volume no longer matches the app, environment, service and mount in the review.');
    }
    const deployAfterResources = this.deployAfterResources || Boolean(this.deploymentPrerequisites?.size) || pinned.length > 0 || this.secretReferences.length > 0 || Boolean(this.workerReportVariables) ||
      plan.environments.some((environment) => hasPreDeploy(environment) || environment.services.some(({ bundledPostgres }) => bundledPostgres)) ||
      Boolean(this.project && plan.environments.some(({ services }) => services.some(({ secrets }) => secrets.length > 0)));
    const projectId = existing ? existing.id : await this.createProject(name, plan.environments[0]!.name);
    this.lastProjectId = projectId;

    // Record intent BEFORE mutating anything. An earlier version wrote this marker at the end of a
    // successful apply, so an apply that failed halfway left no marker and its own retry re-deployed
    // every service -- visible in E26 as a stack of DEPLOYING/FAILED deployments for one service.
    // Idempotency has to be established before the destructive step, not after it.
    const previousHash = this.markerOf(existing?.description);
    if (!bound || previousHash !== plan.planHash) {
      await this.writeMarker(projectId, plan.planHash, workspaceCredential, existing?.description);
    }

    // Already applied and unchanged: a re-delivered dispatch must not redeploy the world.
    //
    // But the marker above records INTENT, deliberately written before anything mutates (E26: a marker written
    // only at the end meant every retry re-deployed everything). So a matching marker is not proof the work
    // FINISHED -- an apply interrupted between the marker and the last environment leaves the promise without
    // the state. Measured on our own infrastructure: the retry answered `noop: true, verified: true` while the
    // staging environment did not exist, because `verified` asked "is every service in the project live", and a
    // service that was never placed anywhere is simply absent from the list it checks.
    //
    // A marker therefore earns a coverage check rather than a certificate: every environment the plan declares
    // must exist, every service in it must be placed, every domain in it must be bound. Anything missing resumes
    // the apply, and the resume is reported instead of being silent.
    if (previousHash === plan.planHash && !this.refreshDeploymentDependencies) {
      const coverage = await this.coverageOf(projectId, parsed.data.environments, workspaceCredential);
      const state = await this.snapshot(projectId);
      const sourcesMatch = this.matchesWorkloads(plan, state.services, false, false);
      const running = sourcesMatch && this.matchesWorkloads(plan, state.services, true, false);
      if (coverage.covered && sourcesMatch && (!deployAfterResources || running)) {
        const verified = running && this.matchesWorkloads(plan, state.services);
        if (running && !verified) failures.push({ step: 'verify', code: 'workload-image-drift',
          message: 'The active deployment differs from the reviewed image. Review a redeploy before retrying.' });
        return {
          instanceId: plan.instanceId,
          planHash: plan.planHash,
          verified,
          services: state.services,
          domains: state.domains,
          failures,
          noop: true,
        };
      }
      notes.push({
        step: 'idempotency',
        code: coverage.covered ? 'marker-without-healthy-state' : 'marker-without-state',
        // Named, not counted: an operator reading this has to know WHICH declared thing the provider is missing,
        // or the resume looks like flapping.
        message: coverage.covered ? 'This plan was applied but an expected service is unhealthy. Resuming deployment.'
          : `this plan's marker is present but ${String(coverage.missing.length)} declared thing(s) are absent in the provider (${coverage.missing.slice(0, 6).join('; ')}); resuming the apply rather than reporting success`,
      });
    }

    const expected = { projectId, workloads: this.expectedWorkloads(plan) };
    const verified = await reconcileWorkloads(expected, {
      apply: async () => {
        for (const environment of parsed.data.environments) {
          const environmentId = bound?.id ?? await this.ensureEnvironment(projectId, environment.name, workspaceCredential);
          await this.placeEnvironment({ projectId, environmentId, environment, workspaceCredential, deployAfterResources },
            { services, domains, failures, notes });
        }
      },
      read: async () => {
        const workloads = failures.length ? [] : this.observedWorkloads((await this.snapshot(projectId)).services);
        return { projectId, state: undefined, workloads };
      },
      verify: async () => failures.length ? undefined : true,
    });
    if (!failures.length && !verified) failures.push({ step: 'verify', code: 'workload-not-verified',
      message: 'The reviewed workload and image were not observed after deployment.' });
    return {
      instanceId: plan.instanceId,
      planHash: plan.planHash,
      verified: failures.length === 0 && services.length > 0 && services.every((s) => s.status === 'live'),
      services,
      domains,
      failures,
      ...(notes.length ? { notes } : {}),
      noop: false,
    };
  }

  private async placeEnvironment(scope: { projectId: string; environmentId: string; environment: EnvironmentPlan;
    workspaceCredential: RailwayCredential; deployAfterResources: boolean }, output: PlacementOutput) {
    const { projectId, environmentId, environment, workspaceCredential, deployAfterResources } = scope;
    const { services, domains, failures, notes } = output;
    const serviceIds = new Map<string, string>();
    const token = await this.credentials.forEnvironment(projectId, environment.name);
    const reporting = new Set(this.workerReportVariables ? reportableWorkerServices(environment) : []);
    // Stage the runtime configuration before attaching a source that Railway could start automatically.
    const postgresServices = new Set(environment.services.flatMap(({ bundledPostgres }) => bundledPostgres ? [bundledPostgres.service] : []));
    const prerequisites = new Set([...postgresServices, ...[...(this.deploymentPrerequisites?.values() ?? [])].flatMap(names => [...names])]);
    const deployOrder = prerequisites.size
      ? [...environment.services.filter(({ name }) => prerequisites.has(name)), ...environment.services.filter(({ name }) => !prerequisites.has(name))]
      : environment.services;
    const deferSource = hasPreDeploy(environment) || prerequisites.size > 0 || Boolean(this.project && (reporting.size || environment.services.some(({ secrets }) => secrets.length > 0)));

    const placed = await this.environmentInstances(projectId, environmentId, token);
    const projectServices = await this.listServices(projectId, workspaceCredential);
    // The names are a projection of the plan, not of the project: what this environment will hold is
    // answerable before anything is read. The read that remains (`projectServices`) exists for the
    // legacy-shape path below and for the create/update decision, never to decide a name.
    const physical = physicalNames(
      environment.name,
      [...environment.services.map((s) => s.name), ...environment.databases.map((d) => d.name)],
    );

    const previousFailures = failures.length;
    const deployService = async (service: ServicePlan, name: string, serviceId: string) => {
      const deployed = await this.deploy(serviceId, environmentId, token, failures);
      const outcome = deployed ? await this.awaitDeployment(projectId, environmentId, serviceId, token, failures, notes) : { status: 'pending' as const, instanceId: serviceId };
      // A deployment that does not come up is often a pull authorization problem, and the tenant -- not
      // platfolio -- is the only party who can fix it. We cannot pull-test their image (we hold no registry
      // credential by design) and must not read Railway build logs (they contain resolved environment
      // values), so this is a hint attached to a real failure, never a claimed diagnosis.
      if (outcome.status !== 'live') {
        const hint = registryPullHint(service.image);
        if (hint) {
          notes.push({ step: `services.${service.name}`, code: 'image-pull-authorization-hint', message: hint });
        }
      }
      services.push({
        // The PHYSICAL name (D57), because this list is compared against `readState`, and readState can only
        // report what the provider calls the service. Reporting the plan's logical name here would give one
        // service two identities depending on which method produced the row.
        name,
        environment: environment.name,
        externalId: outcome.instanceId,
        status: outcome.status,
        image: `${service.image}@${service.digest}`,
        numReplicas: service.replicas,
      });
      return outcome.status;
    };

    for (const service of environment.services) {
      const name = physical.get(service.name) ?? service.name;
      let known = projectServices.find((s) => s.name === name);
      if (!known) {
        const legacy = await this.renameLegacyRow(projectId, environmentId, environment.name, service.name, name, projectServices, placed, workspaceCredential, notes, failures);
        if (legacy.blocked) continue;
        // The rename returned the SAME row id under its new name; `placed` is keyed by id, so the placement
        // read still answers for it and nothing has to be re-read here.
        known = legacy.row ? { id: legacy.row.id, name } : undefined;
      }
      let placedHere = known !== undefined && placed.has(known.id);
      if (known && !placedHere) {
        // `serviceCreate` refuses a name the project already holds (measured), and there is no
        // `serviceInstanceCreate` in the captured schema, so a row that exists under the name this
        // environment needs but runs nowhere cannot be given an instance: deleting it is the only way to
        // free the name for the create that will place one. That is the D55 resume case -- the residue of an
        // interrupted apply. A row that DOES run somewhere else is somebody's compute and is reported, never
        // deleted to make room.
        if (await this.reclaimUnplacedService(projectId, environmentId, known, workspaceCredential)) {
          notes.push({
            step: `services.${name}@${environment.name}`,
            code: 'service-row-reclaimed',
            message: `"${name}" existed in the project with no instance in any environment; the row was deleted so "${environment.name}" could be provisioned its own service (D57). Measured: serviceDelete leaves volumes intact, so any disk it had survives detached rather than destroyed`,
          });
          known = undefined;
          placedHere = false;
        } else {
          failures.push({
            step: `services.${service.name}@${environment.name}`,
            code: 'instance-missing-in-environment',
            message: `"${service.name}" resolves to "${known.name}" in "${environment.name}", which exists in this project but has no instance here; Railway creates an instance only as part of serviceCreate, and serviceCreate refuses a name the project already holds, so the row has to be deleted by an operator or renamed to whatever the other environment is actually using (D57)`,
          });
          continue;
        }
      }
      const serviceId = await this.ensureService(projectId, environmentId, service, name, known, placedHere, token, notes, deferSource);
      // Domain and instance placement take the *service* id; readState reports the *instance* id,
      // because the instance is the per-environment thing that exists. Passing one where the other
      // belongs silently drops the domain, which is what an earlier revision of this line did.
      //
      // The key stays the plan's logical name: every consumer below (domains, volumes, references) was
      // written against the declaration, and the VALUE is the id of whichever physical service this
      // environment resolved to (D57). Names are how the two environments stay apart; ids are how the plan
      // keeps addressing one thing.
      serviceIds.set(`${environment.name}/${service.name}`, serviceId);

      for (const entry of service.env) {
        if (entry.literal === undefined) continue;
        await this.upsertVariable(projectId, environmentId, serviceId, entry.name, entry.literal, token);
      }
      await this.ensureSecrets(projectId, environmentId, serviceId, service, environment.name, failures, token);
      if (reporting.has(service.name) && !(placed.get(serviceId)?.domainHosts.length)) {
        await this.placeWorkerReport(projectId, environmentId, serviceId, environment.name, service.name, token);
      }

      // Measured on 2026-11-08: ceilings ARE reachable through `serviceInstanceLimitsUpdate`, even
      // though the IaC graph has no field for them. An earlier revision of this provider reported them
      // as deferred, which was a documentation limit (the renderer cannot emit them) mistaken for a
      // provider limit. A failure to apply is reported, never swallowed.
      if (service.limits) {
        try {
          await configureRailwayServiceLimits({ transport: this.transport, credential: token }, { environmentId, serviceId }, service.limits);
        } catch (error) {
          failures.push({ step: `services.${service.name}.limits`, code: 'ceilings-not-applied', message: `${(error as Error).message.slice(0, 120)} — the plan asks for cpu ${service.limits.cpu} / ${service.limits.memoryMB}MB and this is not enforced` });
        }
      }

      if (deployAfterResources && !deferSource && serviceId !== known?.id) {
        await this.updateService(serviceId, environmentId, service, token);
      }
      if (!deployAfterResources) await deployService(service, name, serviceId);
    }

    // Managed database templates can start automatically. Verify the app's inputs before provisioning one.
    if (failures.length > previousFailures && deferSource) return;
    for (const database of environment.databases) {
      await this.provisionDatabase(projectId, environmentId, environment.name, database, environment, physical, token, serviceIds, failures, notes, projectServices, placed, workspaceCredential);
    }

    for (const volume of environment.volumes ?? []) {
      const serviceId = serviceIds.get(`${environment.name}/${volume.service}`);
      const source = serviceId && placed.get(serviceId);
      const initializePostgres = Boolean(serviceId && postgresServices.has(volume.service) &&
        volume.mountPath === '/var/lib/postgresql/data' && (!source || !source.image && !source.deploymentId && !source.hasRepository));
      await this.provisionVolume(projectId, environmentId, volume, environment.name, serviceIds, workspaceCredential, failures, notes,
        initializePostgres && serviceId ? async () => {
          // The provider's filesystem can contain lost+found at the mount root.
          // Only a new disk on a service without a running source is eligible.
          const names = await this.configVariableNames(projectId, environmentId, serviceId);
          if (!names.includes('PGDATA')) {
            await this.upsertVariable(projectId, environmentId, serviceId, 'PGDATA', volume.mountPath + '/pgdata', token);
          }
        } : undefined);
    }

    if (deployAfterResources) {
      if (failures.length > previousFailures) return;
      for (const { name, sourceService, targetService } of this.secretReferences) {
        const sourceName = physical.get(sourceService);
        const sourceId = serviceIds.get(`${environment.name}/${sourceService}`);
        const targetId = serviceIds.get(`${environment.name}/${targetService}`);
        if (!sourceName || !sourceId || !targetId) throw new Error('Could not verify the placement for a Railway secret reference.');
        // Railway can retain a reference that resolved empty before its source was created.
        await this.upsertVariable(projectId, environmentId, targetId, name, templateReference(sourceName, name), token);
      }
      await this.wireBundledPostgres(projectId, environmentId, environment, serviceIds, physical, token, failures);
      if (failures.length > previousFailures) return;
      if (deferSource && !prerequisites.size) {
        for (const service of deployOrder) {
          await this.updateService(serviceIds.get(`${environment.name}/${service.name}`)!, environmentId, service, token);
        }
      }
      const ready = new Set<string>();
      for (const service of deployOrder) {
        const serviceId = serviceIds.get(`${environment.name}/${service.name}`);
        if (!serviceId) continue;
        if (service.bundledPostgres && !ready.has(service.bundledPostgres.service)) {
          failures.push({ step: `services.${service.name}.bundledPostgres`, code: 'database-not-deployed',
            message: 'The bundled PostgreSQL deployment is not healthy.' });
          continue;
        }
        if ([...(this.deploymentPrerequisites?.get(service.name) ?? [])].some(name => !ready.has(name))) {
          failures.push({ step: `services.${service.name}.dependencies`, code: 'dependency-not-deployed',
            message: 'The required companion did not verify its deployment.' });
          continue;
        }
        if (prerequisites.size) await this.updateService(serviceId, environmentId, service, token);
        const outcome = await deployService(service, physical.get(service.name) ?? service.name, serviceId);
        if (prerequisites.has(service.name) && outcome === 'live') ready.add(service.name);
      }
    }

    for (const domain of environment.domains) {
      const targetServiceId = serviceIds.get(`${environment.name}/${domain.service}`);
      const domainServiceName = physical.get(domain.service) ?? domain.service;
      const target = services.find((s) => s.name === domainServiceName && s.environment === environment.name);
      if (!target || !targetServiceId) {
        failures.push({ step: `domains.${domain.host}`, code: 'unknown-service', message: `domain targets "${domain.service}", which this plan does not define in "${environment.name}"` });
        continue;
      }
      // Measured: serviceDomainCreate is NOT idempotent -- re-applying created a second hostname for the
      // same service, so the plan looked satisfied while the tenant had two URLs. Check first.
      const already = await this.instanceStatus(projectId, environmentId, targetServiceId, token);
      const named = domain.host.startsWith('platfolio-') && railwayIngress(domain.host);
      const reused = already?.domainHosts.find((h) => h === domain.host)
        ?? (!named && railwayGeneratedIngress(domain.host) ? already?.domainHosts.find((h) => h.endsWith('.up.railway.app')) : undefined);
      const placed = reused
        ? { host: reused, dnsStatus: already?.domainStates[reused]?.dnsStatus ?? ('pending' as const) }
        : named ? await this.placeNamedAppDomain(projectId, environmentId, targetServiceId, domain, token, failures)
        : await this.createDomain(projectId, environmentId, targetServiceId, domain, token, failures);
      // Read the provider's state rather than assuming issuance follows creation: a custom domain waits
      // on DNS the tenant owns, and a Railway one waits on the deployment settling.
      const settled = await this.instanceStatus(projectId, environmentId, targetServiceId, token);
      const state = settled?.domainStates[placed.host];
      domains.push({
        host: placed.host,
        dnsStatus: state?.dnsStatus ?? placed.dnsStatus,
        certificateStatus: state?.certificateStatus ?? 'pending',
        ...(settled?.domainRecords[placed.host] ? { records: settled.domainRecords[placed.host] } : {}),
        targetService: domainServiceName,
      });
    }

    for (const bucket of environment.buckets) {
      // E28: bucketCreate works, but only with the workspace grant -- an environment-scoped project
      // token is answered with "Bad Access", which is why this call cannot go through `token`.
      try {
        await this.transport.graphql<{ bucketCreate: { id: string; name: string } }>({
          operation: 'bucketCreate',
          credential: workspaceCredential,
          query: 'mutation ($input: BucketCreateInput!) { bucketCreate(input: $input) { id name } }',
          variables: { input: { projectId, environmentId, name: bucket.name } },
        });
        if (bucket.region) {
          notes.push({ step: `buckets.${bucket.name}`, code: 'bucket-region-ignored', message: `the API takes no region on creation; "${bucket.region}" is not enforced` });
        }
      } catch (error) {
        failures.push({ step: `buckets.${bucket.name}`, code: 'bucket-create-failed', message: (error as Error).message.slice(0, 160) });
      }
    }
  }

  private expectedWorkloads(plan: InfraPlan) {
    return plan.environments.flatMap((environment) => {
      const names = physicalNames(environment.name, [
        ...environment.services.map(({ name }) => name), ...environment.databases.map(({ name }) => name),
      ]);
      return environment.services.map(({ name, image, digest }) =>
        ({ name: environment.name + '/' + (names.get(name) ?? name), image: image + '@' + digest, digest }));
    });
  }

  private observedWorkloads(services: StateSnapshot['services'], requireReady = true, verifyDigest = true) {
    return services.map(({ name, environment, image, externalId: id, status, deployedDigest }) =>
      ({ name: environment + '/' + name, image, id, deployedDigest: verifyDigest ? deployedDigest : undefined, ready: !requireReady || status === 'live' }));
  }

  private matchesWorkloads(plan: InfraPlan, services: StateSnapshot['services'], requireReady = true, verifyDigest = true) {
    const observed = this.observedWorkloads(services, requireReady, verifyDigest);
    return this.expectedWorkloads(plan).every((workload) => verifiedWorkload(workload, observed));
  }

  async readState(instanceId: string): Promise<StateSnapshot> {
    return this.readProjectState(instanceId, false);
  }

  async readDeploymentState(instanceId: string): Promise<StateSnapshot> {
    return this.readProjectState(instanceId, true);
  }

  private async readProjectState(instanceId: string, includePlacement: boolean): Promise<StateSnapshot> {
    // Resolve in the order the mapping guarantees: our derived name, then a stored Railway id, then a bare
    // name for projects a tenant created by hand. applyPlan creates by derived name, so the first lookup is
    // the one that makes read-back work -- and read-back is the whole point of the controller loop.
    const project = await this.findProject(this.projectName({ instanceId }))
      ?? (this.project ? null : await this.findProjectById(instanceId) ?? await this.findProject(instanceId));
    if (!project) throw new HostingProjectNotFound(instanceId);
    const [state, placement] = await Promise.all([
      this.snapshot(project.id),
      includePlacement ? this.credentials.workspace().then((credential) =>
        readRailwayProjectPlacement({ transport: this.transport, credential }, project.id, this.workspaceId)).catch(() => undefined) : undefined,
    ]);
    return {
      instanceId,
      projectExternalId: project.id,
      ...(placement ? { placement } : {}),
      capturedAt: new Date().toISOString(),
      services: state.services,
      domains: state.domains,
      // Deliberately empty: ceilings are not readable here, and an invented number is worse than none.
      ceilings: [],
    };
  }

  /** Replace existing staging image sources without changing database, configuration, or other environments. */
  async switchStagingImages(instanceId: string, previous: MarketplaceReleasePin, candidate: readonly ServicePlan[]): Promise<StateSnapshot> {
    return this.switchBoundStagingImages(instanceId, previous, candidate, {});
  }

  private async recoveryPlacement(instanceId: string, projectId: string, database: string, environmentName: MarketplaceReleasePin['environment']) {
    const project = await this.findProject(this.projectName({ instanceId }));
    if (!project || project.id !== projectId || !this.ownsBoundProject(project)) {
      throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    }
    const workspace = await this.credentials.workspace();
    const environment = (await this.environments(project.id, workspace)).find(({ name }) => name === environmentName);
    if (!environment) throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    const credential = await this.credentials.forEnvironment(project.id, environment.name);
    const services = await this.listServices(project.id, workspace);
    const placed = await this.environmentInstances(project.id, environment.id, credential);
    const stages = new Map(services.flatMap(({ id, name }) => {
      const instance = placed.get(id);
      return instance ? [[name, instance] as const] : [];
    }));
    const databaseService = services.find(({ id, name }) =>
      name === physicalServiceName(database, environment.name) && placed.get(id)?.status === 'live');
    if (!databaseService) throw new MarketplaceRecoveryBlocked('recovery-storage-unsupported');

    type Volume = { id: string; serviceId: string | null; volumeId: string; mountPath: string; isPendingDeletion: boolean };
    const inventory = await this.transport.graphql<{ environment: { volumeInstances: {
      edges: { node: Volume }[]; pageInfo: { hasNextPage: boolean };
    } } | null }>({
      operation: 'environment.recoveryVolumes',
      credential,
      query: 'query ($projectId: String!, $environmentId: String!) { environment(projectId: $projectId, id: $environmentId) { volumeInstances(first: 50) { edges { node { id serviceId volumeId mountPath isPendingDeletion } } pageInfo { hasNextPage } } } }',
      variables: { projectId: project.id, environmentId: environment.id },
    });
    const attachments = inventory.environment?.volumeInstances;
    if (!attachments || attachments.pageInfo.hasNextPage) throw new Error('Railway did not return the full volume inventory');
    const volumes = attachments.edges.map(({ node }) => node).filter(({ serviceId }) => serviceId !== null);
    const [volume] = volumes;
    if (!volume || volumes.length !== 1 || volume.serviceId !== databaseService.id || volume.isPendingDeletion) {
      throw new MarketplaceRecoveryBlocked('recovery-storage-unsupported');
    }
    return { credential, stages, target: {
      projectId: project.id, environmentId: environment.id, database, databaseServiceId: databaseService.id,
      volumeId: volume.volumeId, volumeInstanceId: volume.id, mountPath: volume.mountPath,
    } };
  }

  private recoveryBackups(volumeInstanceId: string, credential: RailwayCredential) {
    return railwayVolumeBackups({ transport: this.transport, credential }, volumeInstanceId);
  }

  async readStagingRecoveryInventory(instanceId: string, pin: MarketplaceReleasePin, database: string,
    images: ReadonlyMap<string, string>) {
    if (pin.environment !== 'staging') throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    const { stages, target, credential } = await this.recoveryPlacement(instanceId, pin.projectId, database, pin.environment);
    if (!pin.services.every(({ name, digest, deploymentId }) => {
      const service = stages.get(physicalServiceName(name, 'staging'));
      return service?.status === 'live' && service.image === images.get(name) &&
        service.observedDeployment?.digest === digest && service.observedDeployment.id === deploymentId;
    })) throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    return MarketplaceRecoveryInventorySchema.parse({ target, backups: await this.recoveryBackups(target.volumeInstanceId, credential) });
  }

  verifyRestoreVolume(instanceId: string, checkpoint: Omit<MarketplaceRecoveryCheckpoint, 'pin'> & { pin: MarketplaceReleasePin },
    sourceVolumeInstanceId?: string, reviewed = false, safetyBackup?: MarketplaceRecoveryCheckpoint['backup']) {
    return this.readRestoreMount(instanceId, checkpoint, sourceVolumeInstanceId, reviewed, safetyBackup);
  }

  verifyStagingRestoreFromReplacement(instanceId: string, checkpoint: MarketplaceRecoveryCheckpoint,
    sourceVolumeInstanceId: string, preparation: boolean) {
    return this.readRestoreMount(instanceId, checkpoint, preparation ? undefined : sourceVolumeInstanceId, true, undefined, sourceVolumeInstanceId);
  }

  private async readRestoreMount(instanceId: string, checkpoint: Omit<MarketplaceRecoveryCheckpoint, 'pin'> & { pin: MarketplaceReleasePin },
    sourceVolumeInstanceId: string | undefined, reviewed: boolean, safetyBackup?: MarketplaceRecoveryCheckpoint['backup'],
    restoredSource?: string) {
    const before = checkpoint.target;
    if (restoredSource && (checkpoint.pin.environment !== 'staging' || restoredSource === before.volumeInstanceId)) {
      throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
    }
    const { target, credential } = await this.recoveryPlacement(instanceId, before.projectId, before.database, checkpoint.pin.environment);
    if (before.environmentId !== target.environmentId || before.databaseServiceId !== target.databaseServiceId ||
        before.mountPath !== target.mountPath || (reviewed && sourceVolumeInstanceId && sourceVolumeInstanceId !== (restoredSource ?? before.volumeInstanceId))) {
      throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
    }
    const now = Date.now();
    const matches = (backup: MarketplaceRecoveryCheckpoint['backup'], expected = checkpoint.backup) =>
      Date.parse(backup.createdAt) === Date.parse(expected.createdAt) &&
      (!backup.expiresAt || Date.parse(backup.expiresAt) > now);
    const original = await this.recoveryBackups(before.volumeInstanceId, credential);
    if (!original.some((backup) => backup.id === checkpoint.backup.id && matches(backup))) {
      throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
    }
    if (safetyBackup && !original.some((backup) => backup.id === safetyBackup.id && matches(backup, safetyBackup))) {
      throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
    }
    if (sourceVolumeInstanceId === target.volumeInstanceId) {
      throw new MarketplaceRecoveryBlocked(reviewed ? 'recovery-approval-required' : 'recovery-backup-unavailable');
    }
    const wrongVolume = restoredSource
      ? target.volumeId === before.volumeId || (!sourceVolumeInstanceId && target.volumeInstanceId !== restoredSource)
      : sourceVolumeInstanceId ? target.volumeId === before.volumeId : target.volumeId !== before.volumeId;
    if (reviewed && wrongVolume) throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
    const restored = target.volumeInstanceId === before.volumeInstanceId ? original : await this.recoveryBackups(target.volumeInstanceId, credential);
    if (restored.filter((backup) => matches(backup)).length !== 1) throw new MarketplaceRecoveryBlocked('recovery-backup-unavailable');
    return target.volumeInstanceId;
  }

  readStagingRecoveryProbe(snapshot: StateSnapshot, input: MarketplaceRecoveryDeclaration) {
    return this.readRecoveryProbe(snapshot, input, 'staging');
  }

  async readRecoveryProbe(snapshot: StateSnapshot, input: MarketplaceRecoveryDeclaration, environment: 'staging' | 'production') {
    const probe = MarketplaceRecoveryDeclarationSchema.parse(input);
    const name = physicalServiceName(probe.service, environment);
    const host = snapshot.domains.find((domain) => domain.targetService === name &&
      domain.certificateStatus === 'issued' && /^[a-z0-9-]+\.up\.railway\.app$/.test(domain.host))?.host;
    if (!host || !snapshot.services.some((service) => service.name === name && service.environment === environment && service.status === 'live')) {
      throw new MarketplaceRecoveryBlocked('recovery-data-mismatch');
    }
    try {
      const url = new URL('https://' + host + probe.path);
      const response = await this.releaseHealthFetch(url, {
        headers: { 'cache-control': 'no-cache' }, redirect: 'error', signal: AbortSignal.timeout(8_000),
      });
      const reader = response.body?.getReader();
      if (!reader) throw new Error('The recovery response is missing');
      const bytes = new Uint8Array(1024);
      let offset = 0;
      try {
        if (!response.ok) throw new Error('The recovery probe returned an error');
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (offset + value.byteLength > bytes.length) throw new Error('The recovery response is too large');
          bytes.set(value, offset);
          offset += value.byteLength;
        }
      } finally { await reader.cancel(); }
      const observed = MarketplaceRecoveryProbeSchema.parse(JSON.parse(new TextDecoder().decode(bytes.subarray(0, offset))));
      if (observed.schema !== probe.schema) throw new Error('The recovery schema changed');
      return observed;
    } catch { throw new MarketplaceRecoveryBlocked('recovery-data-mismatch'); }
  }

  async switchBoundStagingImages(instanceId: string, previous: MarketplaceReleasePin, candidate: readonly ServicePlan[],
    bindingVariables: Readonly<Record<string, string[]>>, strictPrevious = false): Promise<StateSnapshot> {
    if (previous.environment !== 'staging') throw new Error('The verified staging project no longer matches.');
    return this.switchReleaseImages(instanceId, previous, candidate, bindingVariables, undefined, { strictPrevious });
  }

  async switchStagingBuildImages(instanceId: string, previous: ImageSwitchPin, candidate: readonly ServicePlan[],
    readOnly?: 'check' | 'verify'): Promise<StateSnapshot> {
    if (previous.environment !== 'staging') throw new ReleaseSwitchBlocked('staging-changed');
    return this.switchReleaseImages(instanceId, previous, candidate, {}, undefined, {
      strictPrevious: true, reuseUnchanged: true, ...(readOnly ? { readOnly } : {}),
    });
  }

  async switchRecoveredImages(instanceId: string, previous: MarketplaceReleasePin, candidate: readonly ServicePlan[],
    bindingVariables: Readonly<Record<string, string[]>>, mode: 'inspect' | { beforeWrite: () => Promise<void> }): Promise<StateSnapshot> {
    return this.switchReleaseImages(instanceId, previous, candidate, bindingVariables, undefined,
      mode === 'inspect' ? { recovery: true, readOnly: 'check' } : { recovery: true, beforeRecoveryWrite: mode.beforeWrite });
  }

  async verifyRecoveredImages(instanceId: string, previous: MarketplaceReleasePin, candidate: readonly ServicePlan[],
    bindingVariables: Readonly<Record<string, string[]>>): Promise<StateSnapshot> {
    return this.switchReleaseImages(instanceId, previous, candidate, bindingVariables, undefined, { recovery: true, readOnly: 'verify' });
  }

  async switchProductionImages(instanceId: string, previous: ImageSwitchPin, candidate: readonly ServicePlan[],
    staged: ImageSwitchPin, stagingServices: readonly ServicePlan[], bindingVariables: Readonly<Record<string, string[]>>,
    stagedBindingVariables: Readonly<Record<string, string[]>> = {},
    options: { strictPrevious?: boolean; readOnly?: 'check' | 'verify'; reuseUnchanged?: boolean } = {}): Promise<StateSnapshot> {
    if (previous.environment !== 'production' || staged.environment !== 'staging' || staged.projectId !== previous.projectId ||
        staged.services.length !== candidate.length || stagingServices.length !== candidate.length ||
        !candidate.every(({ name, digest }) => staged.services.some((service) => service.name === name && service.digest === digest))) {
      throw new ReleaseSwitchBlocked('staging-changed');
    }
    return this.switchReleaseImages(instanceId, previous, candidate, bindingVariables,
      { pin: staged, services: stagingServices, bindingVariables: stagedBindingVariables }, options);
  }

  async readRollbackVolumes(instanceId: string, pin: ImageSwitchPin) {
    const project = await this.findProject(this.projectName({ instanceId }));
    if (!project || project.id !== pin.projectId || !this.ownsBoundProject(project)) throw new ReleaseSwitchBlocked('rollback-changed');
    const credential = await this.credentials.workspace();
    const environment = (await this.environments(project.id, credential)).find(({ name }) => name === pin.environment);
    if (!environment) throw new ReleaseSwitchBlocked('rollback-changed');
    try {
      const placements = await this.volumeInstances(project.id, environment.id, credential);
      if (placements.some(({ isPendingDeletion }) => isPendingDeletion)) throw new Error('Storage is scheduled for deletion');
      return placements.map(({ volumeId, serviceId, mountPath }) => createHash('sha256')
        .update(JSON.stringify([volumeId, serviceId, mountPath])).digest('hex')).sort();
    } catch { throw new ReleaseSwitchBlocked('existing-volume-changed'); }
  }

  private async appBackupPlacement(instanceId: string, pin: ImageSwitchPin, recipe: InfraPlan['environments'][number]) {
    const project = await this.findProject(this.projectName({ instanceId }));
    if (!project || project.id !== pin.projectId || !this.ownsBoundProject(project) || recipe.name !== pin.environment ||
        !isDeepStrictEqual(pin.services.map(({ name, digest }) => name + ':' + digest).sort(),
          recipe.services.map(({ name, digest }) => name + ':' + digest).sort())) {
      throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    }
    const workspace = await this.credentials.workspace();
    const environment = (await this.environments(project.id, workspace)).find(({ name }) => name === pin.environment);
    if (!environment) throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    const credential = await this.credentials.forEnvironment(project.id, environment.name);
    const [instances, services, attachments] = await Promise.all([
      this.environmentInstances(project.id, environment.id, credential),
      this.listServices(project.id, workspace),
      this.volumeInstances(project.id, environment.id, credential),
    ]);
    const serviceId = (name: string) => services.find((entry) => entry.name === physicalServiceName(name, environment.name))?.id;
    for (const wanted of pin.services) {
      const actual = instances.get(serviceId(wanted.name) ?? '');
      if (actual?.status !== 'live' || actual.observedDeployment?.id !== wanted.deploymentId ||
          actual.observedDeployment.digest !== wanted.digest || !actual.image.endsWith('@' + wanted.digest)) {
        throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
      }
    }
    const volumes: AppBackupPlacement[] = [];
    const uncovered = recipe.buckets.map(({ name }) => 'Bucket ' + name);
    for (const declared of appBackupScopes(recipe)) {
      const owner = serviceId(declared.service);
      const candidates = owner ? attachments.filter(({ serviceId, mountPath }) =>
        serviceId === owner && (!('mountPath' in declared) || mountPath === declared.mountPath)) : [];
      const [match] = candidates;
      const parsed = AppBackupPlacementSchema.safeParse({ scope: declared.scope, serviceId: owner,
        volumeId: match?.volumeId, volumeInstanceId: match?.id, mountPath: match?.mountPath });
      if (candidates.length !== 1 || !match || match.isPendingDeletion || !parsed.success ||
        ('existingVolumeId' in declared && declared.existingVolumeId !== match.volumeId) ||
        volumes.some(({ volumeId }) => volumeId === match.volumeId)) {
        uncovered.push(declared.scope);
      } else volumes.push(parsed.data);
    }
    if (attachments.some(({ serviceId, volumeId }) => serviceId && !volumes.some((volume) => volume.volumeId === volumeId))) {
      uncovered.push('Additional attached storage');
    }
    return { connection: { transport: this.transport, credential }, projectId: project.id, environmentId: environment.id, volumes, uncovered };
  }

  async readAppBackupInventory(instanceId: string, pin: ImageSwitchPin, recipe: InfraPlan['environments'][number], scheduled = false) {
    const { connection, volumes, ...scope } = await this.appBackupPlacement(instanceId, pin, recipe);
    const result = { ...scope, volumes: await Promise.all(volumes.map(async (volume) => ({
      ...volume, schedules: await railwayBackupSchedules(connection, volume.volumeInstanceId),
      ...(scheduled ? { backups: await railwayScheduledBackups(connection, volume.volumeInstanceId) } : {}),
    }))) };
    return scheduled ? ScheduledAppBackupInventorySchema.parse(result) : AppBackupInventorySchema.parse(result);
  }

  async configureAppBackupSchedule(instanceId: string, pin: ImageSwitchPin, recipe: InfraPlan['environments'][number],
    { volume: target, kind, removeId }: BackupScheduleChange) {
    const { connection, volumes } = await this.appBackupPlacement(instanceId, pin, recipe);
    if (!volumes.some((volume) => isDeepStrictEqual(volume, target))) throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    return reconcileRailwayBackupSchedule(connection, target.volumeInstanceId, kind, removeId);
  }

  async captureAppCheckpoint(instanceId: string, pin: ImageSwitchPin, recipe: InfraPlan['environments'][number], input: AppCheckpointIntent) {
    const { connection, volumes, projectId, environmentId } = await this.appBackupPlacement(instanceId, pin, recipe);
    if (input.environmentId !== environmentId || !input.volumes.length ||
        new Set(input.volumes.map(({ volumeInstanceId }) => volumeInstanceId)).size !== input.volumes.length ||
        !input.volumes.every((target) => volumes.some((volume) => isDeepStrictEqual(volume, target)))) {
      throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    }
    const captured = await Promise.all(input.volumes.map(async (volume) => {
      const backup = await railwayCheckpointBackup(connection, volume, input);
      return { ...volume, ...(backup ? { backup } : {}) };
    }));
    if (captured.every(({ backup }) => backup)) {
      const checked = await this.appBackupPlacement(instanceId, pin, recipe);
      if (checked.environmentId !== environmentId || !input.volumes.every((target) =>
        checked.volumes.some((volume) => isDeepStrictEqual(volume, target)))) throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
    }
    return AppCheckpointResultSchema.parse({ projectId, environmentId, volumes: captured });
  }

  switchRollbackImages(instanceId: string, previous: ImageSwitchPin, candidate: readonly ServicePlan[], readOnly?: 'check' | 'verify') {
    return this.switchReleaseImages(instanceId, previous, candidate, {}, undefined, {
      rollback: true, strictPrevious: true, reuseUnchanged: true, ...(readOnly ? { readOnly } : {}),
    });
  }

  switchReviewedImages(instanceId: string, previous: ImageSwitchPin, candidate: readonly ServicePlan[],
    bindingVariables: Readonly<Record<string, string[]>>, allowPublicImages: boolean, readOnly?: 'check' | 'verify') {
    return this.switchReleaseImages(instanceId, previous, candidate, bindingVariables, undefined, {
      reviewedUpdate: true, allowPublicImages, strictPrevious: true, reuseUnchanged: true, ...(readOnly ? { readOnly } : {}),
    });
  }

  switchCredentialProviderImages(instanceId: string, previous: ImageSwitchPin, candidate: readonly ServicePlan[],
    bindingVariables: Readonly<Record<string, string[]>>, provisioner: { service: string; credential(): Promise<string | undefined> },
    readOnly?: 'check' | 'verify') {
    return this.switchReleaseImages(instanceId, previous, candidate, bindingVariables, undefined, {
      reviewedUpdate: true, provisioner, strictPrevious: true, reuseUnchanged: true, ...(readOnly ? { readOnly } : {}),
    });
  }

  private async releaseHealthy(service: InstanceInfo, healthPath?: string): Promise<boolean> {
    // Only probe provider-generated public domains. Custom domains and redirect destinations are owner-controlled.
    const host = service.domainHosts.find((domain) => /^[a-z0-9-]+\.up\.railway\.app$/.test(domain));
    if (!host) return true; // Private services rely on Railway's deployment health gate.
    if (!healthPath) return false;
    const origin = 'https://' + host;
    const url = new URL(healthPath, origin);
    if (url.origin !== origin || url.username || url.password) return false;
    try {
      const response = await this.releaseHealthFetch(url, { redirect: 'error', signal: AbortSignal.timeout(8_000) });
      await response.body?.cancel();
      return response.ok;
    } catch { return false; }
  }

  async reviewRetainedEnvironment(instanceId: string, pin: ImageSwitchPin, recipe: InfraPlan['environments'][number]) {
    return (await this.inspectRetainedEnvironment(instanceId, pin, recipe)).placement;
  }

  private async retainedEnvironmentScope(instanceId: string, pin: ImageSwitchPin) {
    const project = await this.findProject(this.projectName({ instanceId }));
    if (!project || project.id !== pin.projectId || !this.ownsBoundProject(project)) {
      throw new Error('The reviewed Railway project or environment changed');
    }
    const workspace = await this.credentials.workspace();
    const environments = await this.environments(project.id, workspace, true);
    const environment = environments.find(({ name }) => name === pin.environment);
    if (!environment) throw new Error('The reviewed Railway environment is unavailable');
    const credential = await this.credentials.forEnvironment(project.id, environment.name);
    return { project, environment, workspace, credential };
  }

  private async inspectRetainedEnvironment(instanceId: string, pin: ImageSwitchPin, recipe: InfraPlan['environments'][number],
    saved?: RailwayRetainedPlacement, removal?: true) {
    if (recipe.name !== pin.environment) throw new Error('The reviewed Railway environment changed');
    const scope = await this.retainedEnvironmentScope(instanceId, pin);
    const { project, environment, workspace, credential } = scope;
    const [inventory, instances, volumes] = await Promise.all([
      this.listServices(project.id, workspace),
      this.environmentInstances(project.id, environment.id, credential, true),
      this.volumeInstances(project.id, environment.id, credential),
    ]);
    const idFor = (name: string) => inventory.find((entry) => entry.name === physicalServiceName(name, environment.name))?.id;
    const placement = removal
      ? reviewRemovalPlacement(project.id, environment.id, recipe, idFor, instances, volumes)
      : readRetainedPlacement({ projectId: project.id, environmentId: environment.id,
        pin, recipe, idFor, instances, volumes, ...(saved ? { saved } : {}) });
    return { ...scope, placement, instances };
  }

  async reviewEnvironmentRemoval(instanceId: string, pin: ImageSwitchPin, recipe: InfraPlan['environments'][number],
    stopped?: RailwayRetainedPlacement) {
    const scope = await this.inspectRetainedEnvironment(instanceId, pin, recipe, stopped, stopped ? undefined : true);
    const { placement, instances } = scope;
    const reviewed = RailwayEnvironmentRemovalSchema.parse({
      placement, hostnames: [...new Set([...instances.values()].flatMap(({ domainHosts }) => domainHosts))].sort(),
    });
    if (!stopped) await this.readRemovableDeployments(placement.projectId, placement.environmentId, scope.credential, placement);
    const inventory = await this.readEnvironmentRemoval(scope, placement);
    const evidence = scopedRemovalEvidence(reviewed, inventory);
    if (evidence.workloadsRemaining.length !== placement.workloads.length ||
        evidence.volumesRemaining.length !== placement.volumes.length) {
      throw new Error('The reviewed Railway removal scope changed');
    }
    return reviewed;
  }

  private async reviewedRemovalProjectAbsent(instanceId: string, projectId: string) {
    if (!this.project || this.project.existingId) return false;
    const name = this.projectName({ instanceId });
    const credential = await this.credentials.workspace();
    if (credential.kind !== 'workspace') return false;
    // Require the authorized workspace inventory first. An authorization error by itself proves nothing.
    const projects = await this.workspaceProjects(credential);
    if (projects.some(project => project.id === projectId || project.name === name ||
        project.name === compactRailwayProjectName(name))) return false;
    try {
      const result = await this.transport.graphql<{ project: { id: string } | null }>({
        operation: 'project', credential, variables: { id: projectId },
        query: 'query ($id: String!) { project(id: $id) { id } }',
      });
      return result.project === null;
    } catch (error) {
      // Railway masks permanently deleted project IDs as Not Authorized.
      if (error instanceof RailwayAuthorizationDenied) return true;
      throw error;
    }
  }

  private async appProjectRemovalTarget(instanceId: string, scope: Awaited<ReturnType<RailwayInfraProvider['retainedEnvironmentScope']>>,
    reviewed: RailwayRetainedPlacement, inventory: Awaited<ReturnType<RailwayInfraProvider['readEnvironmentRemoval']>>) {
    const { project, environment, workspace } = scope;
    if (!this.project || this.project.instanceId !== instanceId || this.project.existingId ||
        this.project.environment || workspace.kind !== 'workspace' || !/^[a-z0-9][a-z0-9-]*$/.test(project.name) ||
        [...inventory.workloads.values()].some(({ deploymentsStopped }) => !deploymentsStopped)) return;
    type Page = { edges: { node: { id: string } }[]; pageInfo: { hasNextPage: boolean } };
    const result = await this.transport.graphql<{ project: (ProjectNode & {
      workspaceId: string; deletedAt: string | null; services: Page; volumes: Page; environments: Page; buckets: Page;
    }) | null }>({
      operation: 'project.appRemoval', credential: workspace, variables: { id: project.id },
      query: `query ($id: String!) {
        project(id: $id) {
          id name workspaceId description deletedAt
          environments(first: 2) { edges { node { id } } pageInfo { hasNextPage } }
          services(first: 100) { edges { node { id } } pageInfo { hasNextPage } }
          volumes(first: 100) { edges { node { id } } pageInfo { hasNextPage } }
          buckets(first: 1) { edges { node { id } } pageInfo { hasNextPage } }
        }
      }`,
    });
    const target = result.project;
    if (!target || target.id !== project.id || target.name !== project.name || target.workspaceId !== this.workspaceId ||
        !this.ownsBoundProject(target) || target.deletedAt !== null && typeof target.deletedAt !== 'string') return;
    function only(page: Page | undefined, ids: ReadonlySet<string>) {
      if (page?.pageInfo?.hasNextPage !== false || !Array.isArray(page.edges)) return false;
      const listed = new Set(page.edges.map(({ node }) => node?.id));
      return listed.size === page.edges.length && [...listed].every((id) => ids.has(id));
    }
    if (!only(target.environments, new Set([environment.id])) || target.environments.edges.length !== 1 ||
        !only(target.services, new Set(inventory.workloads.keys())) || target.services.edges.length !== inventory.workloads.size ||
        !only(target.volumes, inventory.projectVolumes) || target.volumes.edges.length !== inventory.projectVolumes.size ||
        !target.volumes.edges.every(({ node }) => reviewed.volumes.some(({ volumeId }) => volumeId === node.id)) ||
        !only(target.buckets, new Set())) return;
    return { name: target.name, scheduled: target.deletedAt !== null };
  }

  async removeAppEnvironment(instanceId: string, pin: ImageSwitchPin, reviewed: RailwayEnvironmentRemoval): Promise<{
    projectId: string;
    environmentId: string;
    workloadsRemaining: string[];
    volumesRemaining: string[];
    volumesPendingDeletion: string[];
  }>;
  async removeAppEnvironment(instanceId: string, pin: ImageSwitchPin, reviewed: RailwayEnvironmentRemoval,
    projectName: string | undefined): Promise<RailwayEnvironmentRemovalResult>;
  async removeAppEnvironment(instanceId: string, pin: ImageSwitchPin, reviewed: RailwayEnvironmentRemoval,
    projectName?: string): Promise<RailwayEnvironmentRemovalResult> {
    if (reviewed.placement.projectId !== pin.projectId) throw new Error('The reviewed Railway project changed');
    const absent = { projectId: pin.projectId, environmentId: reviewed.placement.environmentId,
      workloadsRemaining: [], volumesRemaining: [], volumesPendingDeletion: [] };
    if (await this.reviewedRemovalProjectAbsent(instanceId, pin.projectId)) return absent;
    const scope = await this.retainedEnvironmentScope(instanceId, pin);
    const { project, environment, workspace, credential } = scope;
    const locked = reviewed.placement;
    const check = async () => {
      let inventory = await this.readEnvironmentRemoval(scope, locked);
      let evidence = scopedRemovalEvidence(reviewed, inventory);
      if ([...inventory.workloads.values()].some(({ deploymentsStopped }) => !deploymentsStopped)) {
        const workloads = locked.workloads.flatMap((workload) => {
          const observed = inventory.workloads.get(workload.serviceId);
          return observed ? [{ ...workload, sourceImage: observed.image }] : [];
        });
        const observedIds = new Map([...inventory.workloads].map(([id, workload]) => [id, workload.deploymentId]));
        await stopRailwayDeployments({
          transport: this.transport, credential, sleep: this.sleep,
          read: () => this.readRemovableDeployments(project.id, environment.id, credential, { ...locked, workloads }, observedIds),
          attempts: Math.max(1, Math.ceil(this.deployTimeoutMs / this.pollIntervalMs)), intervalMs: this.pollIntervalMs,
        });
        inventory = await this.readEnvironmentRemoval(scope, locked);
        evidence = scopedRemovalEvidence(reviewed, inventory);
        if ([...inventory.workloads.values()].some(({ deploymentsStopped }) => !deploymentsStopped)) {
          throw new Error('A reviewed workload is still running');
        }
      }
      return { inventory, evidence };
    };

    if (projectName !== undefined) {
      const readTarget = async () => {
        const inventory = await this.readEnvironmentRemoval(scope, locked);
        scopedRemovalEvidence(reviewed, inventory);
        const target = await this.appProjectRemovalTarget(instanceId, scope, locked, inventory);
        if (target?.name !== projectName) throw new Error('The Railway project removal scope changed');
        return target;
      };
      if (!(await readTarget()).scheduled) {
        await this.transport.graphql({ operation: 'projectScheduleDelete', credential: workspace,
          query: 'mutation ($id: String!) { projectScheduleDelete(id: $id) }', variables: { id: project.id } }).catch(() => undefined);
        if (await this.reviewedRemovalProjectAbsent(instanceId, pin.projectId)) return absent;
        if (!(await readTarget()).scheduled) throw new Error('Railway has not confirmed scheduled project removal');
      }
      await this.transport.graphql({ operation: 'projectScheduleDeleteForce', credential: workspace,
        query: 'mutation ($id: String!) { projectScheduleDeleteForce(id: $id) }', variables: { id: project.id } }).catch(() => undefined);
      if (await this.reviewedRemovalProjectAbsent(instanceId, pin.projectId)) return absent;
      throw new Error('Railway has not confirmed permanent project removal');
    }

    let { inventory, evidence } = await check();
    for (const volume of locked.volumes) {
      if (evidence.volumesRemaining.includes(volume.volumeId)) {
        await requestRailwayVolumeDeletion(this.transport, workspace, volume.volumeId);
        ({ inventory, evidence } = await check());
      }
    }
    // Keep the reviewed service stopped until the disk disappears, including when Railway detaches it.
    for (const workload of [...locked.workloads].reverse()) {
      if (!evidence.workloadsRemaining.includes(workload.serviceId) ||
          locked.volumes.some(({ serviceId, volumeId }) => serviceId === workload.serviceId &&
            inventory.volumes.some((volume) => volume.volumeId === volumeId))) continue;
      if (!inventory.workloads.get(workload.serviceId)?.deploymentsStopped) throw new Error('The reviewed workload is still running');
      await this.deleteServiceWithRetry(environment, { id: workload.serviceId, name: workload.name }, workspace).catch(() => undefined);
      ({ inventory, evidence } = await check());
    }
    const target = evidence.volumesPendingDeletion.length && !evidence.volumesRemaining.length
      ? await this.appProjectRemovalTarget(instanceId, scope, locked, inventory).catch(() => undefined) : undefined;
    return target ? { ...evidence, projectRemoval: { name: target.name } } : evidence;
  }

  private async readEnvironmentRemoval(scope: Awaited<ReturnType<RailwayInfraProvider['retainedEnvironmentScope']>>,
    reviewed?: RailwayRetainedPlacement) {
    const { project, environment, workspace, credential } = scope;
    const environments = await this.environments(project.id, workspace, true);
    if (!environments.some(({ id, name }) => id === environment.id && name === environment.name)) {
      throw new Error('The reviewed Railway environment changed');
    }
    const [workloads, volumes, allVolumes, siblings] = await Promise.all([
      this.environmentInstances(project.id, environment.id, credential, true),
      this.volumeInstances(project.id, environment.id, credential),
      this.listVolumes(project.id, workspace),
      Promise.all(environments.filter(({ id }) => id !== environment.id).map(async ({ id, name }) => {
        const token = await this.credentials.forEnvironment(project.id, name);
        return Promise.all([this.environmentInstances(project.id, id, token, true), this.volumeInstances(project.id, id, token)]);
      })),
    ]);
    for (const { serviceId, image } of reviewed?.workloads ?? []) {
      const digest = workloads.get(serviceId)?.latestImageDigest;
      if (digest && !image.endsWith('@' + digest)) {
        throw new Error('The reviewed Railway removal scope changed because the running image changed');
      }
    }
    const projectVolumes = new Set(allVolumes.map(({ id }) => id));
    const otherVolumes = new Set(siblings.flatMap(([, attachments]) => attachments.map(({ volumeId }) => volumeId)));
    const detached = await Promise.all((reviewed?.volumes ?? []).filter(({ volumeId }) =>
      projectVolumes.has(volumeId) && !otherVolumes.has(volumeId) && !volumes.some((volume) => volume.volumeId === volumeId),
    ).map(async ({ id, volumeId }) => {
      const data = await this.transport.graphql<{ volumeInstance: (VolumeAttachment & { environmentId: string }) | null }>({
        operation: 'volumeInstance',
        credential,
        query: 'query ($id: String!) { volumeInstance(id: $id) { id environmentId volumeId serviceId mountPath isPendingDeletion volume { name } } }',
        variables: { id },
      }).catch(() => undefined);
      const found = data?.volumeInstance;
      if (found?.id === id && found.environmentId === environment.id && found.volumeId === volumeId &&
          found.isPendingDeletion === true) return found;
    }));
    const removalWorkloads = new Map([...workloads].map(([id, workload]) =>
      [id, { ...workload, deploymentsStopped: workload.removalStopped === true }]));
    return { projectId: project.id, environmentId: environment.id, workloads: removalWorkloads,
      volumes: [...volumes, ...detached.filter((volume) => volume !== undefined)], projectVolumes,
      otherWorkloads: new Set(siblings.flatMap(([instances]) => [...instances.keys()])), otherVolumes };
  }

  async stopRetainedEnvironment(instanceId: string, pin: ImageSwitchPin, recipe: InfraPlan['environments'][number],
    saved: RailwayRetainedPlacement) {
    const scope = await this.inspectRetainedEnvironment(instanceId, pin, recipe, saved);
    await stopRailwayDeployments({
      transport: this.transport, credential: scope.credential, sleep: this.sleep,
      read: () => this.readRemovableDeployments(saved.projectId, saved.environmentId, scope.credential, saved),
      attempts: Math.max(1, Math.ceil(this.deployTimeoutMs / this.pollIntervalMs)), intervalMs: this.pollIntervalMs,
    });
    return (await this.inspectRetainedEnvironment(instanceId, pin, recipe, saved)).placement;
  }

  private async inspectResume(instanceId: string, pin: ImageSwitchPin, recipe: InfraPlan['environments'][number],
    saved: RailwayRetainedPlacement, bindingVariables: Readonly<Record<string, string[]>>) {
    const scope = await this.inspectRetainedEnvironment(instanceId, pin, recipe, saved);
    // The same service rows retain credentials. Check declared names and bindings before starting any workload.
    for (const service of recipe.services) {
      const required = [...service.env.filter(({ literal }) => literal !== undefined).map(({ name }) => name),
        ...service.secrets.filter(({ required }) => required !== false).map(({ name }) => name), ...(service.references ?? []).map(({ variable }) => variable),
        ...(bindingVariables[service.name] ?? [])];
      const row = saved.workloads.find(({ name }) => name === service.name)!;
      if (!required.length) continue;
      const configured = await this.configVariableNames(saved.projectId, saved.environmentId, row.serviceId, true);
      if (required.some((name) => !configured.includes(name))) throw new Error('The saved environment is missing required configuration');
    }
    return scope;
  }

  async reviewRetainedResume(instanceId: string, pin: ImageSwitchPin, recipe: InfraPlan['environments'][number],
    saved: RailwayRetainedPlacement, bindingVariables: Readonly<Record<string, string[]>>) {
    const scope = await this.inspectResume(instanceId, pin, recipe, saved, bindingVariables);
    requireRetainedState(saved, scope.instances, true);
    return scope.placement;
  }

  async resumeRetainedEnvironment(instanceId: string, pin: ImageSwitchPin, recipe: InfraPlan['environments'][number],
    saved: RailwayRetainedPlacement, bindingVariables: Readonly<Record<string, string[]>> = {}) {
    const { credential, instances } = await this.inspectResume(instanceId, pin, recipe, saved, bindingVariables);
    await resumeRailwayWorkloads({
      saved, instances, recipe, sleep: this.sleep, deadline: Date.now() + this.deployTimeoutMs, interval: this.pollIntervalMs,
      read: (id) => this.instanceStatus(saved.projectId, saved.environmentId, id, credential),
      healthy: (seen, path) => this.releaseHealthy(seen, path),
      deploy: async (serviceId) => {
        if (this.deploymentsUsed >= this.deployBudget) throw new Error('The deployment budget is exhausted.');
        const row = saved.workloads.find((entry) => entry.serviceId === serviceId)!;
        const current = await this.instanceStatus(saved.projectId, saved.environmentId, serviceId, credential);
        if (!current?.deploymentsStopped || current.instanceId !== row.instanceId ||
            ![row.image, row.sourceImage].includes(current.image) ||
            current.hasRepository) throw new Error('The reviewed workload changed before startup');
        const access = { transport: this.transport, credential };
        const placement = { environmentId: saved.environmentId, serviceId };
        const registryCredentials = this.registryCredentials?.(row.image);
        if (registryCredentials || current.image !== row.image) {
          await configureRailwayService(access, placement, {
            ...(registryCredentials ? { registryCredentials } : {}),
            ...(current.image !== row.image ? { source: { image: row.image } } : {}),
          });
        }
        if (!current.domainHosts.length) {
          await this.placeWorkerReport(saved.projectId, saved.environmentId, serviceId, pin.environment, row.name, credential);
        }
        this.deploymentsUsed += 1;
        await deployRailwayService(access, placement);
      },
    });
    await this.inspectRetainedEnvironment(instanceId, pin, recipe, saved);
    return this.readDeploymentState(instanceId);
  }

  private async switchReleaseImages(instanceId: string, previous: ImageSwitchPin, candidate: readonly ServicePlan[],
    bindingVariables: Readonly<Record<string, string[]>>,
    staging?: { pin: ImageSwitchPin; services: readonly ServicePlan[]; bindingVariables: Readonly<Record<string, string[]>> },
    { recovery = false, beforeRecoveryWrite, strictPrevious = false, readOnly, reuseUnchanged = false, rollback = false, reviewedUpdate = false, allowPublicImages = false, provisioner }:
      { recovery?: boolean; beforeRecoveryWrite?: () => Promise<void>; strictPrevious?: boolean;
        readOnly?: 'check' | 'verify'; reuseUnchanged?: boolean; rollback?: boolean; reviewedUpdate?: boolean; allowPublicImages?: boolean;
        provisioner?: { service: string; credential(): Promise<string | undefined> } } = {}): Promise<StateSnapshot> {
    const environmentName = previous.environment;
    const unhealthy = () => new ReleaseSwitchBlocked(rollback ? 'rollback-unhealthy' :
      (staging || recovery || reviewedUpdate) && environmentName === 'production' ? 'production-unhealthy' : 'staging-unhealthy');
    const changed = () => rollback ? new ReleaseSwitchBlocked('rollback-changed') : (staging || reviewedUpdate && environmentName === 'production') ? new ReleaseSwitchBlocked('production-changed')
      : strictPrevious ? new ReleaseSwitchBlocked('staging-changed') : new Error('The staging deployment changed since the last verified pin.');
    const project = await this.findProject(this.projectName({ instanceId }));
    if (!project || project.id !== previous.projectId || !this.ownsBoundProject(project) ||
        previous.services.length !== candidate.length) {
      throw staging || strictPrevious ? changed() : new Error('The verified staging project no longer matches.');
    }
    const workspace = await this.credentials.workspace();
    const environments = await this.environments(project.id, workspace);
    const environment = environments.find(({ name }) => name === environmentName);
    if (!environment) throw changed();
    const credential = await this.credentials.forEnvironment(project.id, environment.name);
    const placed = await this.environmentInstances(project.id, environment.id, credential);
    const services = await this.listServices(project.id, workspace);
    const jobs = previous.services.map((old) => {
      const id = services.find(({ name }) => name === physicalServiceName(old.name, environment.name))?.id;
      const service = candidate.find(({ name }) => name === old.name);
      const image = service && service.image + '@' + service.digest;
      const observed = id && placed.get(id);
      const registryCredentials = image && this.registryCredentials?.(image);
      if (!id || !image || !service || !observed) throw changed();
      const expected = observed.status === 'live' && observed.observedDeployment?.id === old.deploymentId &&
        observed.observedDeployment.digest === old.digest && observed.image.endsWith('@' + old.digest);
      const unchanged = reuseUnchanged && expected && service.digest === old.digest && observed.image === image;
      if (!registryCredentials && !allowPublicImages && !readOnly && !unchanged) throw changed();
      const deploying = observed.rawStatus !== undefined && STATUS_MAP[observed.rawStatus] === observed.status &&
        IN_FLIGHT.has(observed.status);
      const replay = observed.image === image && (deploying ||
        observed.observedDeployment?.digest === service.digest && observed.observedDeployment.id !== old.deploymentId);
      // An interrupted worker request may already have configured or deployed this exact image.
      if (recovery && (!replay || readOnly === 'check') &&
        !(observed.deploymentsStopped && (observed.image.endsWith('@' + old.digest) || readOnly !== 'check' && observed.image === image))) {
        throw new MarketplaceRecoveryBlocked('recovery-writers-running');
      }
      if (!recovery && !expected && (strictPrevious && readOnly !== 'verify' || observed.image !== image)) throw changed();
      const bound = Object.hasOwn(bindingVariables, service.name) ? bindingVariables[service.name]! : [];
      const required = [...service.env.filter(({ literal }) => literal !== undefined).map(({ name }) => name),
        ...service.secrets.filter(({ required }) => required !== false).map(({ name }) => name),
        ...(service.references ?? []).map(({ variable }) => variable), ...bound];
      return { id, image, name: service.name, digest: service.digest, healthPath: service.healthPath, observed, oldDeployment: old.deploymentId, unchanged, registryCredentials, required };
    });
    for (const job of jobs) {
      if (!job.required.length) continue;
      const configured = await this.configVariableNames(project.id, environment.id, job.id, true);
      if (job.required.some((name) => !configured.includes(name) &&
          !(job.name === provisioner?.service && name === sharedCredentialProvisionerInput && readOnly !== 'verify'))) {
        throw rollback ? new ReleaseSwitchBlocked('rollback-changed') : staging || reviewedUpdate
          ? new ReleaseSwitchBlocked('production-configuration') : new Error('The staging service is missing required configuration.');
      }
    }
    const deadline = Date.now() + this.deployTimeoutMs;
    const verified = (seen: InstanceInfo | null | undefined, job: typeof jobs[number]) =>
      seen?.image === job.image && seen.status === 'live' && seen.observedDeployment?.digest === job.digest &&
      (job.unchanged || seen.observedDeployment.id !== job.oldDeployment);
    const healthy = (seen: InstanceInfo, path: string | undefined) =>
      reviewedUpdate && !path ? Promise.resolve(true) : this.releaseHealthy(seen, path);
    const verifyStoppedWriter = async (job: typeof jobs[number], expectedImage: string) => {
      await beforeRecoveryWrite?.();
      const current = await this.instanceStatus(project.id, environment.id, job.id, credential);
      if (!current || current.instanceId !== job.observed.instanceId || current.image !== expectedImage || current.hasRepository) {
        throw new MarketplaceRecoveryBlocked('recovery-placement-changed');
      }
      if (!current.deploymentsStopped) throw new MarketplaceRecoveryBlocked('recovery-writers-running');
    };
    if (staging) {
      const stagedEnvironment = environments.find(({ name }) => name === 'staging');
      if (!stagedEnvironment) throw new ReleaseSwitchBlocked('staging-changed');
      const stagedCredential = await this.credentials.forEnvironment(project.id, stagedEnvironment.name);
      const observations = await this.environmentInstances(project.id, stagedEnvironment.id, stagedCredential);
      for (const { name, digest, deploymentId } of staging.pin.services) {
        const id = services.find((service) => service.name === physicalServiceName(name, 'staging'))?.id;
        const observed = id && observations.get(id);
        const definition = staging.services.find((service) => service.name === name);
        if (!observed || !definition || observed.image !== definition.image + '@' + digest || observed.status !== 'live' ||
            observed.observedDeployment?.id !== deploymentId || observed.observedDeployment.digest !== digest ||
            !await this.releaseHealthy(observed, definition.healthPath)) {
          throw new ReleaseSwitchBlocked('staging-changed');
        }
        if (Object.hasOwn(staging.bindingVariables, name)) {
          const configured = await this.configVariableNames(project.id, stagedEnvironment.id, id, true);
          if (staging.bindingVariables[name]!.some((variable) => !configured.includes(variable))) throw new ReleaseSwitchBlocked('staging-changed');
        }
      }
    }
    if (readOnly) {
      if (readOnly === 'verify') {
        for (const job of jobs) {
          if (!verified(job.observed, job) || !await healthy(job.observed, job.healthPath)) {
            throw unhealthy();
          }
        }
      }
      return readOnly === 'verify' ? this.readDeploymentState(instanceId) : this.readState(instanceId);
    }
    for (const job of jobs) {
      if (verified(job.observed, job)) {
        if ((staging || reuseUnchanged || recovery) && !await healthy(job.observed, job.healthPath)) throw unhealthy();
        continue;
      }
      const placement = { environmentId: environment.id, serviceId: job.id };
      if (job.name === provisioner?.service) {
        try {
          const token = await provisioner.credential();
          if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Missing provisioner credential.');
          await this.upsertVariable(project.id, environment.id, job.id, sharedCredentialProvisionerInput, token, credential, true);
          const configured = await this.configVariableNames(project.id, environment.id, job.id, true);
          if (!configured.includes(sharedCredentialProvisionerInput)) throw new Error('Missing provisioner credential.');
        } catch {
          throw new ReleaseSwitchBlocked('production-configuration');
        }
      }
      let observed = job.observed;
      if (job.observed.image !== job.image) {
        if (recovery) await verifyStoppedWriter(job, job.observed.image);
        await configureRailwayService({ transport: this.transport, credential }, placement, {
          source: { image: job.image }, ...(job.registryCredentials ? { registryCredentials: job.registryCredentials } : {}),
        });
        observed = await this.instanceStatus(project.id, environment.id, job.id, credential) ?? observed;
      }
      if (!verified(observed, job) && (!IN_FLIGHT.has(observed.status) || (recovery && observed.deploymentsStopped))) {
        if (recovery) await verifyStoppedWriter(job, job.image);
        if (this.deploymentsUsed >= this.deployBudget) throw new Error('The deployment budget is exhausted.');
        if (!observed.domainHosts.length) {
          await this.placeWorkerReport(project.id, environment.id, job.id, environment.name, job.name, credential);
        }
        this.deploymentsUsed += 1;
        await deployRailwayService({ transport: this.transport, credential }, placement);
      }
      for (;;) {
        const seen = await this.instanceStatus(project.id, environment.id, job.id, credential);
        if (seen && verified(seen, job)) {
          if ((staging || reuseUnchanged || recovery) && !await healthy(seen, job.healthPath)) throw unhealthy();
          break;
        }
        if (Date.now() >= deadline || seen && seen.status !== 'live' && !IN_FLIGHT.has(seen.status)) {
          throw new Error('Railway did not verify the image deployment.');
        }
        await this.sleep(this.pollIntervalMs);
      }
    }
    return this.readDeploymentState(instanceId);
  }

  async deleteInstance(instanceId: string, options?: { retainMounts?: string[] }): Promise<DeleteResult>;
  async deleteInstance(instanceId: string, options: DeleteOptions): Promise<DeleteResult>;
  async deleteInstance(instanceId: string, options?: DeleteOptions | { retainMounts?: string[] }): Promise<DeleteResult> {
    if (this.project?.existingId && this.project.environment) {
      throw new Error('An adapter bound to one Railway environment cannot remove the project');
    }
    // A legacy request to retain any mount now preserves the entire project and all storage.
    const data = options && 'data' in options ? options.data : options?.retainMounts?.length ? 'keep' : 'wipe';
    const credential = await this.credentials.workspace();
    const project = await this.findProject(this.projectName({ instanceId }));
    if (!project) return { instanceId, removed: [], orphans: [] };
    if (!this.ownsBoundProject(project)) {
      throw new Error('Railway project is not managed by this provider');
    }

    const environments = await this.environments(project.id, credential);
    const volumes = await this.listVolumes(project.id, credential);
    const projectExists = async () => (await this.workspaceProjects(credential)).some(({ id }) => id === project.id);
    if (data === 'keep') {
      try {
        const placements = () => Promise.all(environments.map(({ id }) =>
          railwayRetainedVolumeIds({ transport: this.transport, credential }, id)));
        const keptPlacements = await placements();
        for (const environment of environments) {
          const token = await this.credentials.forEnvironment(project.id, environment.name);
          await stopRailwayDeployments({
            transport: this.transport, credential: token, sleep: this.sleep,
            read: () => this.readRemovableDeployments(project.id, environment.id, token),
            attempts: Math.max(1, Math.ceil(this.deployTimeoutMs / this.pollIntervalMs)), intervalMs: this.pollIntervalMs,
          });
        }
        const stillPresent = new Set((await this.listVolumes(project.id, credential)).map(({ id }) => id));
        if (!await projectExists() || stillPresent.size !== volumes.length || !volumes.every(({ id }) => stillPresent.has(id)) ||
            JSON.stringify(await placements()) !== JSON.stringify(keptPlacements)) {
          throw new Error('Railway storage changed while stopping workloads');
        }
        // Resume must apply the same plan again even though service rows and their volumes still exist.
        await this.writeMarker(project.id, 'none', credential);
        return { instanceId, removed: [], orphans: [], retained: volumes.map(({ name }) => name) };
      } catch {
        return { instanceId, removed: [], orphans: [], failures: [
          { step: 'project', code: 'retention-unverified', message: 'Workload stop and retained storage could not both be verified' },
        ] };
      }
    }
    if (data !== 'wipe') throw new Error('Unknown storage removal option');

    const services = await this.listServices(project.id, credential);
    const placements = (await Promise.all(environments.map(async (environment) => {
      const token = await this.credentials.forEnvironment(project.id, environment.name);
      const placed = await this.environmentInstances(project.id, environment.id, token);
      return services.filter((service) => placed.has(service.id)).map((service) => ({ environment, service }));
    }))).flat();
    const expected = [
      ...volumes.map(({ name }) => `volume:${name}`),
      ...(await this.buckets(project.id, credential)).map((name) => `bucket:${name}`),
      ...placements.map(({ environment, service }) => `service:${environment.name}/${service.name}`),
    ];
    const accepted: string[] = [];
    const failures: NonNullable<DeleteResult['failures']> = [];
    for (const volume of volumes) {
      if (await requestRailwayVolumeDeletion(this.transport, credential, volume.id)) accepted.push(`volume:${volume.name}`);
    }
    for (const { environment, service } of placements) {
      const step = `service:${environment.name}/${service.name}`;
      try {
        await this.deleteServiceWithRetry(environment, service, credential);
        accepted.push(step);
      } catch (error) {
        failures.push({ step, code: 'service-delete-failed', message: redactCredentialShaped((error as Error).message).slice(0, 200) });
      }
    }

    const failure = await wipeRailwayProject({ transport: this.transport, credential, projectId: project.id, projectExists });
    if (failure) {
      failures.push(failure);
      const reachable = failure.code === 'teardown-incomplete' ? await this.reachableResources(project.id, credential) : null;
      return { instanceId, removed: [], orphans: expected.filter((resource) => reachable?.has(resource)), failures };
    }
    const releasedWithProject = expected.filter((resource) => !accepted.includes(resource));
    return {
      instanceId, removed: [...accepted, `project:${project.name}`], orphans: [],
      ...(releasedWithProject.length ? { releasedWithProject } : {}),
      ...(failures.length ? { failures } : {}),
    };
  }

  private async readRemovableDeployments(projectId: string, environmentId: string, credential: RailwayCredential,
    retained?: RailwayRetainedPlacement, observedIds?: ReadonlyMap<string, string | undefined>): Promise<RailwayDeployment[]> {
    type Row = { id: string; serviceId: string; source: { repo?: string; image?: string } | null;
      latestDeployment: RailwayDeployment | null; activeDeployments: RailwayDeployment[] };
    let after: string | null = null;
    const deployments: RailwayDeployment[] = [];
    const checked = new Set<string>();
    do {
      const data: { environment: { serviceInstances: { edges: { node: Row }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } | null } =
        await this.transport.graphql({
          operation: 'environment.removableDeployments',
          credential,
          query: 'query ($projectId: String!, $environmentId: String!, $after: String) { environment(projectId: $projectId, id: $environmentId) { serviceInstances(first: 100, after: $after) { edges { node { id serviceId source { repo image } latestDeployment { id status } activeDeployments { id status } } } pageInfo { hasNextPage endCursor } } } }',
          variables: { projectId, environmentId, after },
        });
      const page = data.environment?.serviceInstances;
      if (!page) throw new Error('Railway did not return a service inventory');
      for (const { node } of page.edges) {
        if (node.source?.repo) throw new Error('Disconnect automatic repository deployment before stopping the app');
        const active = [...node.activeDeployments, ...(node.latestDeployment ? [node.latestDeployment] : [])];
        if (retained) {
          const expected = retained.workloads.find(({ serviceId }) => serviceId === node.serviceId);
          if (!expected || checked.has(node.serviceId) || expected.instanceId !== node.id ||
              expected.sourceImage !== node.source?.image ||
              active.some(({ id, status }) => id !== expected.deploymentId && id !== observedIds?.get(node.serviceId) &&
                (!observedIds || !terminalRemovalDeployment.has(status)))) {
            throw new Error('Railway workloads changed after the stop was reviewed');
          }
          checked.add(node.serviceId);
        }
        deployments.push(...active);
      }
      if (!page.pageInfo.hasNextPage) {
        if (retained && checked.size !== retained.workloads.length) throw new Error('The reviewed workload inventory is incomplete');
        return deployments;
      }
      if (!page.pageInfo.endCursor || page.pageInfo.endCursor === after) throw new Error('Incomplete Railway service inventory');
      after = page.pageInfo.endCursor;
    } while (after);
    return deployments;
  }

  // --- internals -------------------------------------------------------------------------------

  /**
   * Railway identifies projects by name within a workspace, and a platfolio instance id is not a Railway
   * id, so the mapping is derived. It is a function of the instance id **alone** — including the platform
   * would make `readState(instanceId)` unanswerable, because readState is not given a plan. An earlier
   * version of this method embedded `manifestRef.template`, and the conformance suite caught it: apply
   * succeeded, then readState could not find the project it had just created.
   */
  private projectName(plan: { instanceId: string }): string {
    if (this.project) {
      if (this.project.instanceId !== plan.instanceId) throw new Error('Railway adapter is bound to a different instance');
      return this.project.name;
    }
    return `platfolio-${plan.instanceId}`.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
  }

  /**
   * Deliver one secret value (D53). Written with `skipDeploys: true`, because a credential arriving is not a
   * decision to redeploy -- that coupling has woken services for no reason before. `verified` is a name
   * presence check, never a value read: the provider redacts values on read, so the strongest claim available
   * is "the variable now exists", which is also the only claim worth making.
   */
  async putSecretValue(input: {
    instanceId: string; environment: string; service: string; name: string; value: string;
    source?: 'service' | 'shared-variable'; refresh?: 'suppress' | 'auto';
  }): Promise<SecretWriteResult> {
    if (typeof input.value !== 'string' || input.value.length === 0) {
      return { ok: false, code: 'invalid-value', reason: 'a secret value must be a non-empty string; an empty value is a deletion the tenant did not ask for' };
    }
    const project = await this.findProject(this.projectName({ instanceId: input.instanceId }));
    if (!project) return { ok: false, code: 'not-found', reason: `no provider project for instance "${input.instanceId}" -- it has never been applied` };
    const workspace = await this.credentials.workspace();
    const env = (await this.environments(project.id, workspace)).find((e) => e.name === input.environment);
    if (!env) return { ok: false, code: 'not-found', reason: `environment "${input.environment}" does not exist in this instance -- create it by applying a plan that enables it` };
    const svc = await this.serviceInEnvironment(project.id, env, input.service, workspace);
    if (!svc) {
      // The reason names the name the RULE produces, not just the name the caller used: on a project that has
      // not been migrated yet a legacy row does exist under the bare name, and an operator told only "no
      // service api" will look at the project, see one, and conclude the provider is lying.
      const expected = physicalServiceName(input.service, input.environment);
      return { ok: false, code: 'not-found', reason: `no service "${expected}" in the environment "${input.environment}" of project ${project.name}; services are named {name}-{environment} by the platform description, and each environment gets its own (D57). If this project still holds "${input.service}" under its pre-rule name, apply the plan -- that renames the row, and delivery resolves afterwards` };
    }
    const token = await this.credentials.forEnvironment(project.id, env.name);
    const shared = input.source === 'shared-variable';
    // `suppress` is the default and is what every caller asked for before the maintainer raised the
    // question. `auto` lets the provider's own value diff decide -- see the method comment above.
    const skipDeploys = input.refresh !== 'auto';
    // Deployment identity BEFORE the write, so the answer afterwards is an observation of a new deployment and
    // not an inference from a mutation that returned true. A read that fails is `undefined`, which distinguishes
    // "we looked and nothing moved" from "we could not look" -- three states, because they are three facts.
    const stampBefore = skipDeploys ? undefined : await this.deploymentStamps(project.id, env.id, token).then((m) => m.get(svc.id)).catch(() => undefined);
    try {
      if (shared) {
        // Two calls, one meaning, both read off the captured provider schema rather than assumed.
        // `variableUpsert` WITHOUT a serviceId writes the value at environment scope -- that is what Railway
        // calls a shared variable. `sharedVariableConfigure`, whose input carries only the enable/disable service
        // lists and NO value field, is what attaches it to the service that has to read it. Calling only the
        // first would write a credential the service cannot see and then verify the wrong thing.
        await this.upsertSharedVariable(project.id, env.id, input.name, input.value, token, skipDeploys);
        await this.attachSharedVariable(project.id, env.id, input.name, svc.id, token);
      } else {
        await this.upsertVariable(project.id, env.id, svc.id, input.name, input.value, token, skipDeploys);
      }
    } catch (error) {
      // The provider's words, redacted: a rejected write is worth reading, and a credential must never be in it.
      return { ok: false, code: 'provider-refused', reason: redactCredentialShaped(String((error as Error).message)).slice(0, 240) };
    }
    // Presence is read for the DECLARING service, not for the environment, so a shared variable that was written
    // but never attached reports verified:false -- the failure the second call exists to prevent.
    const present = (await this.configVariableNames(project.id, env.id, svc.id).catch(() => [] as string[])).includes(input.name);
    if (skipDeploys) return { ok: true, verified: present };
    // Refresh asked for: what did the provider make of the value? `unchanged` is the measured behaviour of arm D
    // -- Railway compares what it holds with what arrived and starts nothing -- so re-delivering an identical
    // credential is free, and we say so rather than claiming a restart.
    const stampAfter = await this.deploymentStamps(project.id, env.id, token).then((m) => m.get(svc.id)).catch(() => undefined);
    const refresh = stampBefore === undefined || stampAfter === undefined
      ? 'unknown'
      : stampAfter !== stampBefore ? 'redeployed' : 'unchanged';
    return { ok: true, verified: present, refresh };
  }

  /** Verify or configure identity on the approved image and exact application callback. */
  async configureIdentityClient(input: {
    instanceId: string; environment: string; image: string; planHash: string; callback: string;
    service?: string;
    projectId?: string;
    variables?: Readonly<Record<string, string>>;
    checkOnly?: boolean;
    verifyOnly?: boolean;
  }): Promise<string> {
    return this.placeIdentity(input);
  }

  async observeIdentityClient(input: Omit<Parameters<RailwayInfraProvider['configureIdentityClient']>[0],
    'variables' | 'checkOnly' | 'verifyOnly'>): Promise<string> {
    return this.placeIdentity({ ...input, verifyOnly: true });
  }

  async observeProvisionedIdentityClient(input: Parameters<RailwayInfraProvider['observeIdentityClient']>[0],
    requiredInputs: readonly string[]): Promise<string> {
    return this.placeIdentity({ ...input, verifyOnly: true }, undefined, requiredInputs);
  }

  async configureIdentitySuccessor(input: Omit<Parameters<RailwayInfraProvider['configureIdentityClient']>[0], 'variables'> & (
    { checkOnly: true; verifyOnly?: never; variables?: never; expectedDeploymentId?: never } |
    { checkOnly?: never; verifyOnly: true; variables?: never; expectedDeploymentId?: never } |
    { checkOnly?: never; verifyOnly?: never; variables: SuccessorIdentityInputs; expectedDeploymentId: string; activate?: never } |
    { checkOnly?: never; verifyOnly?: never; variables: IdentityActivationInputs; expectedDeploymentId: string; activate: true }
  )): Promise<string> {
    if (!input.checkOnly && !input.verifyOnly && (!input.variables || !input.expectedDeploymentId)) {
      throw new Error('Review the hosted deployment before placing a successor');
    }
    return this.placeIdentity(input, 'activate' in input && input.activate ? 'activate' : 'prepare');
  }

  private async placeIdentity(input: Parameters<RailwayInfraProvider['configureIdentityClient']>[0] & { expectedDeploymentId?: string },
    successor?: 'prepare' | 'activate', requiredInputs?: readonly string[]) {
    const names: readonly string[] = requiredInputs ?? (successor === 'activate' ? [...activeIdentityInputs, ...successorIdentityInputs]
      : successor === 'prepare' ? successorIdentityInputs : activeIdentityInputs);
    const project = await this.findProject(this.projectName({ instanceId: input.instanceId }));
    if (!this.project || this.project.instanceId !== input.instanceId || !project || !this.ownsBoundProject(project) ||
        (input.projectId ? project.id !== input.projectId : project.description !== this.projectDescription(input.planHash))) {
      throw new Error('Apply the pinned plan before changing identity configuration');
    }
    const workspace = await this.credentials.workspace();
    const environment = (await this.environments(project.id, workspace)).find(({ name }) => name === input.environment);
    const serviceName = input.service ?? 'web';
    const service = environment && await this.serviceInEnvironment(project.id, environment, serviceName, workspace);
    if (!environment || !service) throw new Error('The pinned web service is missing from this environment');
    const credential = await this.credentials.forEnvironment(project.id, environment.name);
    const active = await this.instanceStatus(project.id, environment.id, service.id, credential);
    const callback = bindingCallback(input.callback);
    const digest = input.image.split('@').at(-1);
    if (active?.status !== 'live' || active.image !== input.image || !active.observedDeployment || active.observedDeployment.digest !== digest ||
        !callback || callback.protocol !== 'https:' || !active.domainHosts.includes(callback.hostname) ||
        input.expectedDeploymentId && input.expectedDeploymentId !== active.observedDeployment.id) {
      throw new Error('The running image or callback does not match the pinned deployment');
    }
    const scope = { projectId: project.id, environmentId: environment.id, serviceId: service.id };
    const readNames = () => this.configVariableNames(scope.projectId, scope.environmentId, scope.serviceId, true);
    if (successor) {
      const present = await readNames();
      if (!['OIDC_APP_ACCOUNTS', ...activeIdentityInputs].every((name) => present.includes(name))) {
        throw new Error('Configure the live application account policy before preparing a successor');
      }
    }
    if (input.checkOnly) return active.observedDeployment.id;
    if (input.verifyOnly) {
      const present = await readNames();
      if (!names.every((name) => present.includes(name))) throw new Error('Railway could not verify the bound identity inputs');
      return active.observedDeployment.id;
    }
    if (!this.registryCredentials?.(input.image)) throw new Error('The pinned image needs a renewed registry grant');
    if (input.variables) {
      const keys = Object.keys(input.variables);
      const required = successor ? names : activeIdentityInputs.slice(0, 4);
      if (!required.every((name) => input.variables?.[name]) || keys.some((name) => !names.includes(name) || !input.variables?.[name]) ||
          successor !== 'prepare' && input.variables.OIDC_REDIRECT_URI !== input.callback ||
          successor === 'activate' && input.variables.OIDC_SUCCESSOR_CLIENT !== '{}') throw new Error('Invalid OIDC placement');
      await writeRailwayServiceVariables({ transport: this.transport, credential }, scope, input.variables);
    } else {
      const existing = await readNames();
      for (const name of names.filter((key) => existing.includes(key))) {
        await deleteRailwayVariable({ transport: this.transport, credential }, { ...scope, name });
      }
    }
    const present = await readNames();
    if (names.some((name) => present.includes(name) !== Boolean(input.variables?.[name]))) {
      throw new Error('Railway did not verify the identity variable names');
    }

    const result = await this.redeploy({ instanceId: input.instanceId, environment: input.environment, service: serviceName },
      input.image, active.observedDeployment.id);
    if (!result.verified) throw new Error('Railway did not verify a new web deployment');
    const settled = await this.awaitDeployment(scope.projectId, scope.environmentId, scope.serviceId, credential, [], []);
    const observed = await this.instanceStatus(scope.projectId, scope.environmentId, scope.serviceId, credential);
    if (settled.status !== 'live' || observed?.image !== input.image || !observed.observedDeployment || observed.observedDeployment.digest !== digest ||
        observed.observedDeployment.id === active.observedDeployment.id) {
      throw new Error('The pinned web deployment did not become healthy');
    }
    return observed.observedDeployment.id;
  }

  async secretPresence(input: { instanceId: string; environment: string; service: string; names: string[] }): Promise<Record<string, SecretPresence>> {
    const out: Record<string, SecretPresence> = {};
    const project = await this.findProject(this.projectName({ instanceId: input.instanceId }));
    if (!project) {
      for (const n of input.names) out[n] = 'unverifiable';
      return out;
    }
    const workspace = await this.credentials.workspace();
    const env = (await this.environments(project.id, workspace)).find((e) => e.name === input.environment);
    const svc = env ? await this.serviceInEnvironment(project.id, env, input.service, workspace) : undefined;
    if (!env || !svc) {
      for (const n of input.names) out[n] = 'unverifiable';
      return out;
    }
    const names = await this.configVariableNames(project.id, env.id, svc.id).catch(() => undefined);
    if (names === undefined) {
      for (const n of input.names) out[n] = 'unverifiable';
      return out;
    }
    const set = new Set(names);
    for (const n of input.names) out[n] = set.has(n) ? 'set' : 'missing';
    return out;
  }

  async appDomains(instanceId: string, { projectId, environment, service, command }: Omit<AppDomainTarget, 'target'>) {
    if (instanceId !== this.project?.instanceId) return;
    const project = await this.findProject(this.projectName({ instanceId }));
    if (project?.id !== projectId) return;
    const workspace = await this.credentials.workspace();
    const selected = (await this.environments(projectId, workspace)).find(({ name }) => name === environment);
    const placed = selected && await this.serviceInEnvironment(projectId, selected, service.service, workspace);
    if (!selected || !placed) return;
    const { credential, instance: active } = placed;
    const read = () => this.instanceStatus(projectId, selected.id, placed.id, credential);
    const ingress = active.domainHosts.find(railwayIngress);
    // Read evidence may follow a provider restart of the same pinned image. Writes still
    // require the exact active deployment observed when the owner requested the review.
    const listing = command.action === 'list';
    const expectedId = listing ? active.observedDeployment?.id : service.deploymentId;
    const matches = (current: InstanceInfo | null) =>
      Boolean(ingress && current?.domainHosts.includes(ingress) && current.status === 'live' &&
        current.observedDeployment && current.observedDeployment.id === expectedId &&
        current.observedDeployment.digest === service.digest);
    const domains = railwayServiceDomains({ transport: this.transport, credential },
      { projectId, environmentId: selected.id, serviceId: placed.id }, 'app');
    const attached = active.customDomains;
    // Read the placement and DNS evidence from one provider snapshot. A change
    // still re-reads the reviewed deployment at the mutation boundary.
    const observed = await observeRailwayAppDomains(listing && attached ? { ...domains, list: async () => attached } : domains,
      command, service.port, ingress, async () => matches(listing ? active : await read()),
      appDomainReadinessProbe(service.healthPath), ingress ? active.domainStates[ingress]?.certificateStatus : undefined);
    return listing && expectedId && matches(active) ? { ...observed, activeDeploymentId: expectedId } : observed;
  }

  async appSecretConfiguration(input: {
    instanceId: string; environment: 'production' | 'staging'; projectId?: string; planHash: string;
    secrets: ReadonlyArray<{ name: string; services: readonly string[] }>; value?: string;
  }): Promise<Array<{ name: string; status: SecretPresence }> | undefined> {
    if (!this.project || this.project.instanceId !== input.instanceId || (input.value !== undefined && input.secrets.length !== 1)) return;
    const project = await this.findProject(this.projectName({ instanceId: input.instanceId }));
    if (!project || (input.projectId ? input.projectId !== project.id
      : project.description !== this.projectDescription(input.planHash))) return;
    const workspace = await this.credentials.workspace();
    const target = (await this.environments(project.id, workspace)).find(({ name }) => name === input.environment);
    if (!target) return;
    const placements = new Map<string, string>();
    for (const service of new Set(input.secrets.flatMap(({ services }) => services))) {
      const configured = await this.serviceInEnvironment(project.id, target, service, workspace);
      if (!configured) return;
      placements.set(service, configured.id);
    }
    if (input.value !== undefined) {
      const credential = await this.credentials.forEnvironment(project.id, target.name);
      const [secret] = input.secrets;
      for (const service of secret!.services) {
        try {
          await this.upsertVariable(project.id, target.id, placements.get(service)!, secret!.name, input.value, credential, true);
        } catch {
          // The provider's error may quote the supplied value.
          return [{ name: secret!.name, status: 'unverifiable' }];
        }
      }
    }
    const names = new Map<string, string[] | undefined>();
    for (const [service, id] of placements) {
      names.set(service, await this.configVariableNames(project.id, target.id, id, true, true).catch(() => undefined));
    }
    return input.secrets.map(({ name, services }) => ({
      name, status: services.some((service) => names.get(service) === undefined) ? 'unverifiable' :
        services.every((service) => names.get(service)?.includes(name)) ? 'set' : 'missing',
    }));
  }

  async reviewedServiceMemory(input: { instanceId: string; environment: string; projectId: string; service: string }) {
    const project = await this.findProject(this.projectName({ instanceId: input.instanceId }));
    if (project?.id !== input.projectId) return;
    const workspace = await this.credentials.workspace();
    const environment = (await this.environments(project.id, workspace)).find(({ name }) => name === input.environment);
    const name = physicalServiceName(input.service, input.environment);
    const service = (await this.listServices(project.id, workspace)).find((entry) => entry.name === name);
    if (!environment || !service) return;
    const credential = await this.credentials.forEnvironment(project.id, environment.name);
    return readRailwayServiceLimits({ transport: this.transport, credential }, { environmentId: environment.id, serviceId: service.id });
  }

  /**
   * Redeploy one service, or every service in one environment, on an operator's decision.
   *
   * The thing this exists to make impossible: a service that was CONFIGURED correctly and is RUNNING an old
   * value, with no record of the gap. On Railway a variable write resolves `${{…}}` references at write time
   * (measured, and the reason `platform-deploy --redeploy` was added), so the container's environment is a
   * snapshot of the moment it was deployed, not a live view of the variable store. `applyPlan` handles its own
   * case -- it writes, then deploys deliberately, under the budget. This is the verb for everything else: a
   * secret delivered out of band, a variable changed in the provider console, a reference that only resolved
   * after the first boot.
   *
   * Deliberately NOT a value comparison. We may not read values back (D4: `variables()` is refused, and
   * `environment.config` answers names with values redacted), so the provider cannot answer "did the value
   * change" -- and measurement says we do not need to: Railway already diffs values on the write side and
   * starts a deployment only for a real change. What we CAN answer honestly is "was a restart asked for, and
   * did one start", which is exactly what this reports. The tradeoff accepted here: a redeploy is a restart, so
   * a refresh asked for when nothing changed costs a container bounce and buys nothing. That is the operator's
   * decision to make, which is why it is an operation with an audit row rather than an automatic consequence of
   * a write.
   */
  async redeploy(input: { instanceId: string; environment: string; service?: string }, expectedImage?: string, expectedDeploymentId?: string,
    configuration?: import('./customer-hosting-commands.ts').ReviewedConfigurationWrite,
    attachedInputs?: readonly { name: string; value: string }[],
    resize?: import('./customer-hosting-commands.ts').ReviewedMemoryResize): Promise<RedeployResult & { configurationDeploymentId?: string }> {
    const project = await this.findProject(this.projectName({ instanceId: input.instanceId }));
    if (!project) {
      return {
        instanceId: input.instanceId, environment: input.environment, services: [],
        refused: input.service ? [{ service: input.service, code: 'no-project', reason: `no provider project "${this.projectName({ instanceId: input.instanceId })}" -- the instance has never been applied` }] : [],
        budgetSkipped: [], verified: false,
      };
    }
    if (attachedInputs?.length && (!this.project || !input.service || !expectedImage || !expectedDeploymentId)) {
      throw new Error('The attachment target changed after review');
    }
    const reviewedProject = configuration?.projectId ?? resize?.projectId;
    if (reviewedProject && (!this.project || project.id !== reviewedProject || !input.service || !expectedImage || !expectedDeploymentId)) {
      throw new Error('The configuration target changed after review');
    }
    const workspace = await this.credentials.workspace();
    const env = (await this.environments(project.id, workspace)).find((e) => e.name === input.environment);
    if (!env) {
      return {
        instanceId: input.instanceId, environment: input.environment, services: [],
        refused: [{ service: input.service ?? '*', code: 'no-environment', reason: `environment "${input.environment}" does not exist in this instance` }],
        budgetSkipped: [], verified: false,
      };
    }
    const token = await this.credentials.forEnvironment(project.id, env.name);
    const placed = await this.environmentInstances(project.id, env.id, token);
    const projectServices = await this.listServices(project.id, workspace);

    // Which services to act on: one named service, or everything the ENVIRONMENT holds. The physical name rule
    // (D57) is applied to the caller's argument, because a tenant says `api` and lives at `api-production`;
    // asking them for the provider's row name would leak an implementation detail into the contract.
    const wanted = input.service === undefined
      ? [...placed.keys()]
      : (() => {
        const physical = physicalServiceName(input.service!, input.environment);
        const row = projectServices.find((s) => s.name === physical);
        return row === undefined ? [] : [row.id];
      })();

    if (input.service !== undefined && wanted.length === 0) {
      const physical = physicalServiceName(input.service, input.environment);
      const bare = projectServices.find((s) => s.name === input.service);
      return {
        instanceId: input.instanceId, environment: input.environment, services: [],
        refused: [{
          service: input.service,
          code: bare && !placed.has(bare.id) ? 'not-in-environment' : 'no-service',
          reason: bare && !placed.has(bare.id)
            ? `"${physical}" exists in the project but has no instance in "${input.environment}"`
            : `no service named "${physical}" in this project${bare ? ` (a row "${input.service}" exists but is not this environment's -- pre-D57 shape; apply the plan to rename it)` : ''}`,
        }],
        budgetSkipped: [], verified: false,
      };
    }

    // Snapshot each service's CURRENT deployment identity before asking for a new one, so `verified` is an
    // observation ("a different deployment exists now") rather than a restatement of our own call. Railway's
    // `serviceInstanceDeploy` answers a bare boolean; believing that alone is how a script once reported a
    // restart that had not happened. This is a separate small read rather than a widening of
    // `environmentInstances`' query, because that one serves domains, replicas and status for the whole apply
    // path and every field added to it is a field every other test must keep answering.
    const before = await this.deploymentStamps(project.id, env.id, token);

    const services: string[] = [];
    const budgetSkipped: string[] = [];
    for (const serviceId of wanted) {
      const row = projectServices.find((s) => s.id === serviceId);
      const label = row?.name ?? serviceId;
      if (this.deploymentsUsed >= this.deployBudget) {
        budgetSkipped.push(label);
        continue;
      }
      if (expectedDeploymentId && before.get(serviceId) !== expectedDeploymentId) throw new Error('The deployed service changed after review');
      if (this.registryCredentials || expectedImage) {
        const info = await this.instanceStatus(project.id, env.id, serviceId, token);
        if (expectedImage && info?.image !== expectedImage) throw new Error('The configured image changed after review');
        const registryCredentials = info && this.registryCredentials?.(info.image);
        if (registryCredentials) {
          await configureRailwayService({ transport: this.transport, credential: token }, { environmentId: env.id, serviceId }, { registryCredentials })
            .catch(() => { throw new Error('Railway refused the renewed private registry grant. Check private registry access on this workspace.'); });
        }
      }
      if (configuration || attachedInputs?.length) {
        const inputs = configuration ? [configuration, ...(attachedInputs ?? [])] : attachedInputs!;
        const serviceStillApplied = async () => {
          const current = await this.instanceStatus(project.id, env.id, serviceId, token);
          return current?.status === 'live' && current.image === expectedImage && current.observedDeployment?.id === expectedDeploymentId;
        };
        if (!await serviceStillApplied()) throw new Error('The deployed service changed after review');
        try {
          for (const { name, value } of inputs) await this.upsertVariable(project.id, env.id, serviceId, name, value, token, true);
        } catch {
          // A provider refusal can quote the submitted literal.
          throw new Error('Railway refused the reviewed public setting');
        }
        const names = await this.configVariableNames(project.id, env.id, serviceId, true, true);
        if (inputs.some(({ name }) => !names.includes(name)) || !await serviceStillApplied()) {
          throw new Error('Railway did not confirm the setting on the reviewed deployment');
        }
      }
      if (resize) {
        const access = { transport: this.transport, credential: token };
        const placement = { environmentId: env.id, serviceId };
        const limits = await readRailwayServiceLimits(access, placement);
        const expectedBytes = resize.memoryMiB * 2 ** 20;
        if (limits.cpu !== resize.cpu || limits.memoryBytes !== expectedBytes &&
            !matchesRailwayMemoryLimit(limits.memoryBytes, resize.previousMemoryMiB)) {
          throw new Error('The service limits changed after review');
        }
        if (limits.memoryBytes !== expectedBytes) {
          await configureRailwayServiceLimits(access, placement, { cpu: resize.cpu, memoryMB: resize.memoryMiB }, true);
          const applied = await readRailwayServiceLimits(access, placement);
          if (applied.cpu !== resize.cpu || applied.memoryBytes !== expectedBytes) {
            throw new Error('Railway did not confirm the reviewed memory limit');
          }
        }
        const current = await this.instanceStatus(project.id, env.id, serviceId, token);
        if (current?.image !== expectedImage || current?.observedDeployment?.id !== expectedDeploymentId) {
          throw new Error('The deployed service changed while applying the memory limit');
        }
      }
      if (!resize && input.service && expectedDeploymentId && !placed.get(serviceId)?.domainHosts.length) {
        await this.placeWorkerReport(project.id, env.id, serviceId, env.name, input.service, token);
      }
      this.deploymentsUsed += 1;
      services.push(label);
      await deployRailwayService({ transport: this.transport, credential: token }, { environmentId: env.id, serviceId });
    }

    // Read back only for the services we actually asked about. A deployment whose id did not move is reported,
    // not assumed: the provider can accept a deploy call and coalesce it into an in-flight one, and "we asked
    // and it happened" must not be claimed when the identity is unchanged.
    const after = await this.deploymentStamps(project.id, env.id, token);
    const acted = new Set<string>();
    const refused: RedeployResult['refused'] = [];
    for (const serviceId of wanted) {
      const label = projectServices.find((s) => s.id === serviceId)?.name ?? serviceId;
      if (!services.includes(label)) continue;   // budget-skipped is its own answer, already listed
      acted.add(label);
      if (before.get(serviceId) === after.get(serviceId)) {
        refused.push({ service: label, code: 'deployment-unchanged', reason: `the provider accepted the deploy but the service's latest deployment id did not change (${String(before.get(serviceId) ?? 'none')} -> ${String(after.get(serviceId) ?? 'none')})` });
      }
    }
    // The same rule the double states: a refresh is verified only when EVERYTHING asked for was restarted and
    // nothing was refused or suppressed. A partial restart is a real outcome and must not read as success --
    // `budgetSkipped` and `refused` are where the remainder lives, so no name is ever dropped silently.
    const verified = acted.size > 0 && refused.length === 0 && budgetSkipped.length === 0;

    const configurationDeploymentId = (configuration || resize || attachedInputs !== undefined) && verified ? after.get(wanted[0]!) : undefined;
    return { instanceId: input.instanceId, environment: input.environment, services, refused, budgetSkipped, verified,
      ...(configurationDeploymentId ? { configurationDeploymentId } : {}) };
  }

  /**
   * `serviceId -> latest deployment id`, for the redeploy read-back.
   *
   * Identity only -- no status, no configuration, no variables. Nothing in this method could carry a value,
   * which is what keeps the D4 rule intact on a path that exists to react to values.
   */
  private async deploymentStamps(projectId: string, environmentId: string, credential: RailwayCredential): Promise<Map<string, string | undefined>> {
    const data = await this.transport.graphql<{ environment: { serviceInstances: { edges: { node: { serviceId: string; latestDeployment?: { id?: string } | null } }[] } | null } | null }>({
      operation: 'environment.serviceInstances',
      credential,
      query: 'query ($projectId: String!, $environmentId: String!) { environment(projectId: $projectId, id: $environmentId) { serviceInstances { edges { node { serviceId latestDeployment { id } } } } } }',
      variables: { projectId, environmentId },
    });
    const out = new Map<string, string | undefined>();
    for (const edge of data.environment?.serviceInstances?.edges ?? []) out.set(edge.node.serviceId, edge.node.latestDeployment?.id);
    return out;
  }

  private workspaceProjects(credential: RailwayCredential) {
    return listRailwayProjects({ transport: this.transport, credential }, this.workspaceId);
  }

  private ownsBoundProject(project: ProjectNode): boolean {
    return this.project
      ? project.description?.startsWith(railwayProjectDescription(this.project.instanceId, '')) === true
      : project.description?.startsWith(MARKER) === true;
  }

  private projectDescription(hash: string, previous?: string): string {
    const bound = this.project?.environment;
    if (!bound) return railwayProjectDescription(this.project?.instanceId, hash);
    const marker = this.planMarker();
    const siblings = previous?.split(' ').filter((entry) =>
      /^platfolio:plan-(staging|production)=[a-f0-9]{16,64}$/.test(entry) && !entry.startsWith(marker)) ?? [];
    siblings.push(marker + hash);
    return [railwayProjectDescription(this.project?.instanceId), ...siblings.sort()].join(' ');
  }

  private async findProject(name: string): Promise<ProjectNode | null> {
    const compact = compactRailwayProjectName(name);
    const credential = await this.credentials.workspace();
    const existingId = this.project?.existingId;
    const inventory = existingId
      ? [await this.readBoundProject(existingId, credential)].filter((project) => project !== null)
      : await this.workspaceProjects(credential);
    const projects = inventory.filter((project) => project.name === name || project.name === compact);
    if (projects.length > 1) throw new Error('More than one Railway project matches this instance');
    const project = this.toProject(projects[0]);
    if (this.project?.existingId && project?.id !== this.project.existingId) {
      throw new Error('The approved Railway project ID no longer matches the target');
    }
    if (project && this.project && !this.ownsBoundProject(project)) throw new Error('The named Railway project belongs to another instance');
    return project;
  }

  private async readBoundProject(id: string, credential: RailwayCredential) {
    const { project } = await this.transport.graphql<{ project: {
      id: string; name: string; workspaceId: string; description: string | null;
    } | null }>({
      operation: 'project', credential, variables: { id },
      query: 'query ($id: String!) { project(id: $id) { id name workspaceId description } }',
    });
    return project?.id === id && project.workspaceId === this.workspaceId ? project : null;
  }

  private async findProjectById(id: string): Promise<ProjectNode | null> {
    const credential = await this.credentials.workspace();
    try {
      const data = await this.transport.graphql<{ project: { id: string; name: string; description: string | null } | null }>({
        operation: 'project',
        credential,
        query: 'query ($id: String!) { project(id: $id) { id name description } }',
        variables: { id },
      });
      return this.toProject(data.project ?? null);
    } catch {
      return null;
    }
  }

  private toProject(node: { id: string; name: string; description: string | null } | null | undefined): ProjectNode | null {
    if (!node) return null;
    return { id: node.id, name: node.name, ...(node.description ? { description: node.description } : {}) };
  }

  private async createProject(name: string, defaultEnvironmentName: string): Promise<string> {
    return createRailwayProject({ transport: this.transport, credential: await this.credentials.workspace() }, {
      name: compactRailwayProjectName(name), workspaceId: this.workspaceId, defaultEnvironmentName, prDeploys: false,
      description: this.projectDescription('none'),
    });
  }

  private async environments(projectId: string, credential: RailwayCredential, requireComplete = false): Promise<EnvironmentNode[]> {
    const data = await this.transport.graphql<{ project: { environments: {
      edges: { node: EnvironmentNode }[]; pageInfo: { hasNextPage: boolean };
    } } }>({
      operation: 'project.environments',
      credential,
      query: 'query ($projectId: String!) { project(id: $projectId) { environments(first: 100) { edges { node { id name } } pageInfo { hasNextPage } } } }',
      variables: { projectId },
    });
    const page = data.project.environments;
    const environments = page.edges.map(({ node }) => node);
    if (requireComplete && (page.pageInfo?.hasNextPage !== false || environments.some(({ id, name }) => !id || !name) ||
      new Set(environments.map(({ id }) => id)).size !== environments.length ||
      new Set(environments.map(({ name }) => name)).size !== environments.length)) {
      throw new Error('Railway environment inventory is incomplete');
    }
    return environments;
  }

  /**
   * Create one environment, empty. It arrives with NO services: every resource in it is provisioned from this
   * plan by the caller, which is the point of D57 -- an environment that inherits another environment's services
   * inherits their database configuration too, and staging then reads production's DSN.
   *
   * `isPrivate` is not sent: introspection says `EnvironmentCreateInput` has no such field, which is how E25
   * found it (a single-environment run never creates a second environment, so the bug was invisible to the
   * passing suite). `skipInitialDeploys` stays on: the tenant's daily deploy ceiling is shared and finite, and
   * nothing here is a decision to deploy.
   */
  private async ensureEnvironment(projectId: string, environment: string, credential: RailwayCredential): Promise<string> {
    const found = await this.environments(projectId, credential);
    const existing = found.find((e) => e.name === environment);
    if (existing) return existing.id;
    return (await createRailwayEnvironment({ transport: this.transport, credential }, projectId, environment)).id;
  }

  private scopedEnvironments(environments: EnvironmentNode[]): EnvironmentNode[] {
    const bound = this.project?.environment;
    if (!bound) return environments;
    const selected = environments.filter(({ name }) => name === bound.name);
    if (selected.length !== 1 || selected[0]?.id !== bound.id) throw new Error('The approved Railway environment ID no longer matches the target');
    return selected;
  }

  private async listServices(projectId: string, credential?: RailwayCredential): Promise<ServiceNode[]> {
    const cred = credential ?? await this.credentials.workspace();
    const data = await this.transport.graphql<{ project: { services: { edges: { node: { id: string; name: string } }[] } } }>({
      operation: 'project.services',
      credential: cred,
      query: 'query ($projectId: String!) { project(id: $projectId) { services { edges { node { id name } } } } }',
      variables: { projectId },
    });
    return data.project.services.edges.map((e) => e.node);
  }

  /**
   * Delete a service ROW that runs nothing anywhere, so the environment asking for that name can provision its
   * own service. Returns whether the row is gone.
   *
   * This exists because the naming rule (D57) and the coverage resume (D55) meet: an interrupted apply can leave
   * `api-staging` as a project row with no instance, and every later apply resolves staging's `api` to that same
   * name and is then refused by `serviceCreate` (measured: a duplicate name is rejected). Without reclaiming,
   * "resume the apply" would be a promise this state cannot keep.
   *
   * THIS IS THE ONLY DELETE LEFT INSIDE A SUCCESSFUL APPLY, and it is deliberately narrow. It reaches a row that
   * already carries the name platfolio's OWN rule produces -- ours by name, not by inference -- and that runs in
   * no environment at all. Renaming cannot fix that shape: the captured schema has no `serviceInstanceCreate`, so
   * `serviceCreate` is the only placer and it refuses the name this row holds. A bare legacy row that runs nowhere
   * is therefore NOT routed here -- see {@link renameLegacyRow}, which leaves it and reports it -- because that
   * row's name is not one the rule produced, and whether its disk survives is a human decision. Deleting anything
   * that RUNS is unreachable from an apply at all: that is the operator's destroy path (D36/D43).
   *
   * The guard is the whole method: an instance in ANY other environment means the row is somebody's running
   * service -- a legacy shared one from the cloning era -- and deleting it would take that environment's compute
   * (and, for a database, its only connection) with it. Those are reported instead.
   *
   * A surviving VOLUME is not what this checks. Measured: `serviceDelete` leaves volumes intact, so reclaiming a
   * database row that had one orphans the disk -- which is why the caller says so in a note rather than calling
   * the recreate a restoration.
   */
  private async reclaimUnplacedService(projectId: string, environmentId: string, row: ServiceNode, workspaceCredential: RailwayCredential): Promise<boolean> {
    const environments = await this.environments(projectId, workspaceCredential);
    for (const other of environments) {
      if (other.id === environmentId) continue;
      const token = await this.credentials.forEnvironment(projectId, other.name).catch(() => workspaceCredential);
      if (await this.instanceStatus(projectId, other.id, row.id, token).catch(() => null)) return false;
    }
    try {
      await this.transport.graphql({
        operation: 'serviceDelete',
        credential: workspaceCredential,
        query: 'mutation ($environmentId: String!, $id: String!) { serviceDelete(environmentId: $environmentId, id: $id) }',
        variables: { environmentId, id: row.id },
      });
    } catch {
      // Refused, timed out, already gone: the caller's report of the collision is more useful than this error,
      // and nothing here is destructive enough to warrant failing the whole apply over.
      return false;
    }
    return true;
  }

  /**
   * The service that a plan's logical name refers to IN ONE environment (D57).
   *
   * Callers outside `applyPlan` -- secret delivery and its read-back -- are addressed by the name the tenant
   * declared, and the deterministic rule says which project service that is in this environment. Resolving it
   * here rather than project-wide is what stops `PUT …/secrets/{name}` from writing a credential onto
   * production's service while reporting it against staging's.
   *
   * The name is computed, never observed. A legacy row that has not been renamed yet therefore reads back as
   * absent -- deliberately, because writing a credential onto a service this plan does not name is how a
   * secret ends up on the wrong service while the report says it landed on the right one. Run the apply first;
   * it renames the row, and delivery then resolves.
   */
  private async serviceInEnvironment(
    projectId: string,
    environment: { id: string; name: string },
    logical: string,
    workspaceCredential: RailwayCredential,
  ): Promise<(ServiceNode & { credential: RailwayCredential; instance: InstanceInfo }) | undefined> {
    const [projectServices, placement] = await Promise.all([
      this.listServices(projectId, workspaceCredential),
      this.credentials.forEnvironment(projectId, environment.name).then(async (credential) =>
        ({ credential, instances: await this.environmentInstances(projectId, environment.id, credential) })),
    ]);
    const name = physicalServiceName(logical, environment.name);
    const row = projectServices.find((s) => s.name === name);
    // Placed-here is part of the answer: a project row with this name that runs nowhere is not this
    // environment's service, and delivering a credential to it would report success against a service that
    // cannot receive a deploy.
    const instance = row && placement.instances.get(row.id);
    return row && instance ? { ...row, credential: placement.credential, instance } : undefined;
  }

  /**
   * Move a legacy project row onto the name the deterministic rule gives it, so the migration is a rename
   * rather than a delete-and-recreate.
   *
   * Why rename at all: `Mutation.serviceUpdate(id, input: ServiceUpdateInput!)` exists and `ServiceUpdateInput`
   * carries `name` (captured in `railway-graphql-schema.json`; `Service.name` is service-level, and neither
   * `ServiceInstanceUpdateInput` nor `ServiceInstance` carries a name, which is how we know renaming is a
   * service operation rather than a per-environment one). A Railway service is the thing that owns the volume,
   * the environment instances, the attached domains and the private network, so renaming preserves every one
   * of them. Deleting a service destroys its environments and its database volume -- unrecoverable -- and
   * under this rule that is never required to fix a name.
   *
   * WHICH rows may be renamed -- the ownership rule, without a marker:
   *   a row is a candidate only when its current name is exactly a logical name THIS plan declares, so the
   *   rename target is exactly what `physicalServiceName()` produces for it. A hand-made service in a shared
   *   project is not named by the plan and is therefore untouchable by construction. The provider's plan
   *   marker (`MARKER = 'platfolio:plan='` written to the PROJECT description, read by `markerOf` and written
   *   by `writeMarker`) identifies a project and its last plan hash -- it says nothing about an individual
   *   service row, and the maintainer has ruled description-parsing out as an ownership mechanism, so it is
   *   not used here.
   *
   * Residual limitation, stated rather than implied closed: ownership is INFERRED from the one-project-per-
   * instance layout (`projectName()` is a function of the instance id) plus the plan's declared names. A
   * hand-made service inside a tenant's own platfolio project that happens to share a logical name is the one
   * case this provider can mistake for its own legacy row. The blast radius is a rename, reversible by
   * renaming it back -- which is why the inference is acceptable here and would not have been under
   * delete-and-recreate. Filed as #243.
   *
   * Two guards survive from the observational era because they still protect something real:
   *  - the row must have an instance IN THIS ENVIRONMENT. A row that runs elsewhere is that environment's
   *    service; renaming it would take the name out from under the plan that is using it there.
   *  - the row must not ALSO be running in another environment. That is the shape the cloning era left behind
   *    -- one service instance shared across environments. Renaming it for this environment would leave the
   *    other environment's plan to find its own name free and provision a SECOND service, silently splitting
   *    one dataset in two. Neither outcome is a rename this provider should choose, so it refuses and names
   *    both rows.
   */
  private async renameLegacyRow(
    projectId: string,
    environmentId: string,
    environmentName: string,
    logical: string,
    target: string,
    projectServices: ServiceNode[],
    placedHere: ReadonlyMap<string, unknown>,
    workspaceCredential: RailwayCredential,
    notes: NonNullable<ApplyResult['notes']>,
    failures: ApplyResult['failures'],
    kind: 'service' | 'database' = 'service',
  ): Promise<{ row?: ServiceNode; blocked: boolean }> {
    if (logical === target) return { blocked: false };
    const candidate = projectServices.find((s) => s.name === logical);
    if (!candidate) return { blocked: false };

    // One read of the OTHER environments answers both remaining questions: does this row run somewhere else
    // (and therefore belong to that environment), and is it running here AND there at once (the shared shape
    // the cloning era left behind)?
    const elsewhere: string[] = [];
    for (const other of await this.environments(projectId, workspaceCredential)) {
      if (other.id === environmentId) continue;
      const otherToken = await this.credentials.forEnvironment(projectId, other.name).catch(() => workspaceCredential);
      if (await this.instanceStatus(projectId, other.id, candidate.id, otherToken).catch(() => null)) elsewhere.push(other.name);
    }

    if (!placedHere.has(candidate.id)) {
      // Nothing runs here for this row, and under the deterministic rule that does NOT block provisioning:
      // the target name is free, so this environment provisions its own row and the legacy one is left
      // exactly where it is. Two shapes, reported differently because the operator's decision differs:
      //   - it runs in ANOTHER environment: that environment's apply renames it, and deleting it here would
      //     have destroyed that environment's compute (and, for a database, its only connection);
      //   - it runs nowhere: the residue of an interrupted apply or a deleted environment. Not renaming is
      //     deliberate -- renaming it onto the target would put the name in place without an instance, and
      //     the captured schema has NO `serviceInstanceCreate` (verified against the captured introspection:
      //     the instance mutations are Update/Deploy/DeployV2/Redeploy/Limits/Limits and none of them places
      //     one), so the row would then block the `serviceCreate` that is the only way to place one.
      //     Provisioning around it leaves the row for a human to delete or adopt -- for a database that row
      //     may still own the volume, and orphaning it visibly beats destroying it.
      notes.push({
        step: `services.${target}@${environmentName}`,
        code: elsewhere.length > 0 ? 'legacy-row-belongs-to-another-environment' : 'legacy-row-left-unplaced',
        message: elsewhere.length > 0
          ? `"${logical}" (service ${candidate.id}) runs in ${elsewhere.map((n) => `"${n}"`).join(' and ')}, not in "${environmentName}", so it was left exactly as it is: that is ${elsewhere.length === 1 ? 'that environment' : 'those environments'}' running service, and renaming or deleting it here would take it away from them. "${environmentName}" is being provisioned its own "${target}". Nothing was renamed and nothing was deleted (D57)`
          : `LEFTOVER SERVICE NOT TOUCHED: "${logical}" (service ${candidate.id}) has NO instance in ANY environment of this project -- it is the residue of an interrupted apply or of an environment that was deleted underneath it. platfolio deliberately did NOT delete it and did NOT rename it, and this apply will not either. Renaming it onto "${target}" would install the name with nothing behind it and permanently block the serviceCreate that is the only way to place an instance (the captured provider schema has no serviceInstanceCreate), so the environment could never converge without a human. Deleting it is destructive and is therefore the operator's call through the destroy path (D36/D43), never a side effect of a successful apply. This row may still own a volume, which costs money while it exists: if it is a database, its disk and the data on it survive until an operator deletes the service. Target: service ${candidate.id}, name "${logical}", in project ${projectId}`,
      });
      return { blocked: false };
    }

    if (elsewhere.length > 0) {
      failures.push({
        step: `services.${logical}@${environmentName}`,
        code: 'legacy-service-ambiguous',
        message: `"${logical}" runs in ${[environmentName, ...elsewhere].map((n) => `"${n}"`).join(' and ')} at once, so it is not this environment's service to rename: renaming it for "${environmentName}" would leave ${elsewhere.map((n) => `"${n}"`).join(' and ')} free to provision a second service over the same data. Split it by hand first -- rename this row to the name ONE environment uses, then re-apply (D57). Nothing was renamed and nothing was deleted. Service id ${candidate.id}`,
      });
      return { blocked: true };
    }

    let readBack: { id: string; name: string } | undefined;
    try {
      readBack = (await this.transport.graphql<{ serviceUpdate: { id: string; name: string } }>({
        operation: 'serviceUpdate',
        credential: workspaceCredential,
        // `serviceUpdate` returns `Service!`, an OBJECT, so it carries a sub-selection: the same validation
        // rule that broke the marker write (E25/E26) applies to every mutation the API answers with an object.
        // The sub-selection is also the read-back: the name is asked for, not assumed from the call succeeding.
        query: 'mutation ($id: String!, $input: ServiceUpdateInput!) { serviceUpdate(id: $id, input: $input) { id name } }',
        variables: { id: candidate.id, input: { name: target } },
      })).serviceUpdate;
    } catch (error) {
      failures.push({
        step: `services.${logical}@${environmentName}`,
        code: 'legacy-service-rename-failed',
        message: `renaming "${logical}" to "${target}" was refused: ${redactCredentialShaped((error as Error).message).slice(0, 200)}. Nothing was deleted (D57)`,
      });
      return { blocked: true };
    }

    if (readBack?.name !== target) {
      // A 2xx is not a rename. Measured repeatedly in this provider's family: mutations answer true while
      // changing nothing (E25's `serviceInstanceUpdate` on an unplaced instance), so the moved name is confirmed
      // from what the provider sent back, and an unconfirmed rename is reported rather than provisioned on top of.
      failures.push({
        step: `services.${target}@${environmentName}`,
        code: 'legacy-service-rename-unverified',
        message: `serviceUpdate for ${candidate.id} returned ${readBack?.name === undefined ? 'no name' : `name "${readBack.name}"`} instead of "${target}", so the rename was not confirmed and nothing further was provisioned against that row (D57)`,
      });
      return { blocked: true };
    }

    // One note per rename. A database's caller says more -- the volume and the data on it are the whole reason
    // this migration is a rename -- so the generic sentence stays with services instead of describing the same
    // row twice in two voices.
    if (kind === 'service') {
      notes.push({
        step: `services.${target}@${environmentName}`,
        code: 'legacy-service-renamed',
        message: `"${logical}" (service ${candidate.id}) was renamed to "${target}" with serviceUpdate, so its environment instances, its domains and its private network all followed the service: nothing was deleted and no data was destroyed (D57)`,
      });
    }
    return { row: candidate, blocked: false };
  }

  /**
   * Create-or-update ONE instance, in ONE environment, under the physical name this environment resolved to
   * (D57) — which is why the name is a parameter and not read off the plan: the plan's `api` is the project's
   * `api` in production and `api-staging` in staging, and both are the same declaration. A Railway service is
   * project-level while what runs is the per-environment **instance**, so this is where the two meet.
   *
   * An existing service placed HERE is updated (its instance is the per-environment thing). Anything else is
   * created with `serviceCreate`, the only mutation that places a service in an environment — `serviceInstanceUpdate`
   * against an environment with no instance there returns true and changes nothing (measured in E25), so an
   * update is never a way to place one.
   */
  private async ensureService(
    projectId: string,
    environmentId: string,
    service: ServicePlan,
    physicalName: string,
    known: ServiceNode | undefined,
    placedHere: boolean,
    token: RailwayCredential,
    notes: NonNullable<ApplyResult['notes']>,
    deferSource: boolean,
  ): Promise<string> {
    if (!known || !placedHere) return this.createService(projectId, environmentId, deferSource ? undefined : service, physicalName, token);
    if (deferSource) return known.id;
    try {
      await this.updateService(known.id, environmentId, service, token);
      return known.id;
    } catch (error) {
      const message = (error as Error).message;
      if (!/NOT_FOUND|no instance/i.test(message)) throw error;
      // E25 measured that the unplaced case does NOT raise — it answers true — so the placement check in
      // applyPlan is the guard, not this catch. This is for the narrower race: the instance existed when the
      // environment was read and does not exist now. Creating is safe here because the name this function was
      // handed is the one the rule resolved for this environment.
      notes.push({
        step: `services.${physicalName}@${environmentId}`,
        code: 'instance-created-by-fallback',
        message: 'serviceInstanceUpdate reported no instance for this environment although the placement read said otherwise; the service was created in it instead',
      });
      return this.createService(projectId, environmentId, service, physicalName, token);
    }
  }

  private async createService(projectId: string, environmentId: string, service: ServicePlan | undefined, physicalName: string, credential: RailwayCredential): Promise<string> {
    const image = service && `${service.image}@${service.digest}`;
    const registryCredentials = image && this.registryCredentials?.(image);
    const data = await this.transport.graphql<{ serviceCreate: { id: string } }>({
      operation: 'serviceCreate',
      credential,
      query: 'mutation ($input: ServiceCreateInput!) { serviceCreate(input: $input) { id } }',
      variables: {
        input: {
          projectId,
          environmentId,
          name: physicalName,
          // Measured: a workspace grant is refused here. The environment-scoped token is required. Measured
          // differently, and just as load-bearing: a name the project already holds is refused outright, which
          // is why this call gets the resolved name and never the plan's (D57).
          ...(image ? { source: { image } } : {}),
          ...(registryCredentials ? { registryCredentials } : {}),
        },
      },
    }).catch((error: unknown) => {
      if (registryCredentials) throw new Error('Railway refused private image creation. Check private registry access on this workspace.');
      throw error;
    });
    return data.serviceCreate.id;
  }

  private async updateService(serviceId: string, environmentId: string, service: ServicePlan, credential: RailwayCredential): Promise<void> {
    const image = `${service.image}@${service.digest}`;
    const registryCredentials = this.registryCredentials?.(image);
    const input: Record<string, unknown> = {
      numReplicas: service.replicas,
      ...(service.healthPath ? { healthcheckPath: service.healthPath } : {}),
      source: { image },
      preDeployCommand: service.preDeployCommand ? [service.preDeployCommand] : [],
      ...(registryCredentials ? { registryCredentials } : {}),
    };
    if (service.command) input.startCommand = service.command;
    await configureRailwayService({ transport: this.transport, credential }, { environmentId, serviceId }, input)
      .catch((error: unknown) => {
        if (registryCredentials) throw new Error('Railway refused the private registry grant. Check private registry access on this workspace.');
        throw error;
      });
  }

  private upsertVariable(projectId: string, environmentId: string, serviceId: string, name: string, value: string, credential: RailwayCredential, skipDeploys = true) {
    return writeRailwayVariable({ transport: this.transport, credential }, { projectId, environmentId, serviceId, name, value, skipDeploys });
  }

  private async placeWorkerReport(projectId: string, environmentId: string, serviceId: string,
    environment: string, service: string, credential: RailwayCredential) {
    const variables = this.workerReportVariables?.(environment, service);
    if (!variables) return;
    try {
      await writeRailwayServiceVariables({ transport: this.transport, credential }, { projectId, environmentId, serviceId }, variables);
      const names = await this.configVariableNames(projectId, environmentId, serviceId, true, true);
      if (Object.keys(variables).every((name) => names.includes(name))) return;
    } catch {
      // A provider error may quote submitted variables.
    }
    throw new Error('Railway did not confirm the scoped worker report configuration.');
  }

  private upsertSharedVariable(projectId: string, environmentId: string, name: string, value: string, credential: RailwayCredential, skipDeploys = true) {
    return writeRailwayVariable({ transport: this.transport, credential }, { projectId, environmentId, name, value, skipDeploys });
  }

  /**
   * Attach an environment-scoped variable to the service that declares it. This is the ONLY thing
   * `sharedVariableConfigure` does -- the captured input shape is `projectId` / `environmentId` / `name` /
   * `enabledServiceIds` / `disabledServiceIds`, with no value field anywhere -- so treating it as a write would
   * be wrong in both directions, and skipping it would leave a delivered credential invisible to the service
   * while still existing in the environment.
   */
  private async attachSharedVariable(projectId: string, environmentId: string, name: string, serviceId: string, credential: RailwayCredential): Promise<void> {
    await this.transport.graphql({
      operation: 'sharedVariableConfigure',
      credential,
      // Returns Variable!, so a sub-selection is required -- the same class of validation-time rejection that
      // bit the marker write (E26) and is why the query is spelled out rather than sent bare.
      query: 'mutation ($input: SharedVariableConfigureInput!) { sharedVariableConfigure(input: $input) { id } }',
      // Both lists are NON_NULL in the captured schema -- `[String!]!` each -- so attaching means sending an
      // empty `disabledServiceIds` alongside the enabled one. Omitting it is not a harmless abbreviation: the
      // live API rejected the whole mutation with `Variable "$input" got invalid value`, and my own double
      // agreed with the omission because its allowlist checked field NAMES and never requiredness.
      variables: { input: { projectId, environmentId, name, enabledServiceIds: [serviceId], disabledServiceIds: [] } },
    });
  }

  private async wireBundledPostgres(projectId: string, environmentId: string, environment: EnvironmentPlan,
    serviceIds: ReadonlyMap<string, string>, physical: ReadonlyMap<string, string>, token: RailwayCredential,
    failures: ApplyResult['failures']): Promise<void> {
    const passwords = new Map<string, string>();
    for (const consumer of environment.services) {
      const connection = consumer.bundledPostgres;
      if (!connection) continue;
      const step = `environments.${environment.name}.services.${consumer.name}.bundledPostgres`;
      const host = physical.get(connection.service);
      const target = serviceIds.get(`${environment.name}/${consumer.name}`);
      if (!host || !target || !serviceIds.has(`${environment.name}/${connection.service}`)) {
        failures.push({ step, code: 'database-not-deployed', message: 'The reviewed bundled PostgreSQL placement could not be verified.' });
        continue;
      }
      try {
        const password = passwords.get(connection.service) ?? await this.appSecret?.({
          environment: environment.name, service: connection.service, name: 'POSTGRES_PASSWORD',
        });
        if (!password) {
          failures.push({ step, code: 'secret-unavailable', message: 'Save the bundled PostgreSQL password in this workspace’s Vault.' });
          continue;
        }
        passwords.set(connection.service, password);
        const url = `postgresql://${encodeURIComponent(connection.username)}:${encodeURIComponent(password)}@${host}.railway.internal:5432/${encodeURIComponent(connection.database)}`;
        await this.upsertVariable(projectId, environmentId, target, 'DATABASE_URL', url, token, true);
        if ((await this.configVariableNames(projectId, environmentId, target)).includes('DATABASE_URL')) continue;
      } catch {
        // Neither driver errors nor the URL may be returned because both can contain the password.
      }
      failures.push({ step, code: 'secret-unavailable', message: 'The spoke could not verify the bundled PostgreSQL connection. Check Vault access and retry.' });
    }
  }

  /**
   * Secrets are verified by name presence from `Environment.config`, measured to redact values
   * (`{ value: null }` even for a variable written moments earlier). Reading through `variables()` would
   * put the value in our memory for no reason, and that is the difference between a claim we can keep and
   * one we cannot.
   */
  private async ensureSecrets(projectId: string, environmentId: string, serviceId: string, service: ServicePlan, envName: string, failures: ApplyResult['failures'], token: RailwayCredential): Promise<void> {
    if (service.secrets.length === 0) return;
    const present = new Set(await this.configVariableNames(projectId, environmentId, serviceId));
    for (const secret of service.secrets) {
      if (this.secretReferences.some(({ targetService, name }) => targetService === service.name && name === secret.name)) continue;
      if ((secret as { source: string }).source === 'platfolio-held') {
        throw new Error(`secret "${secret.name}" declares platfolio-held custody, which the contract forbids (D4: platfolio-held custody was removed before 1.0.0 shipped) (docs/design/03)`);
      }
      const address = { environment: envName, service: service.name, name: secret.name };
      if (!present.has(secret.name) || this.refreshAppSecret?.(address)) {
        let saved: string | undefined;
        if (secret.source === 'preserve' || secret.source === 'customer-held') {
          try { saved = await this.appSecret?.(address); }
          catch {
            failures.push({
              step: `environments.${envName}.services.${service.name}.secrets.${secret.name}`,
              code: 'secret-unavailable',
              message: `The worker could not read "${secret.name}" from the workspace Vault. Verify Vault access, then retry the deployment.`,
            });
            continue;
          }
        }
        const initial = saved ?? (secret.source === 'preserve' ? this.initialSecret?.(address) : undefined);
        if (!initial && secret.required === false) continue;
        if (initial) {
          try {
            await this.upsertVariable(projectId, environmentId, serviceId, secret.name, initial, token, true);
          } catch {
            throw new Error(`Railway rejected the secret for ${envName}/${service.name}.${secret.name}`);
          }
          if ((await this.configVariableNames(projectId, environmentId, serviceId)).includes(secret.name)) continue;
        }
        failures.push({
          // The environment belongs in the step: with two environments this failure was reported twice under an
          // identical step, which tells a tenant nothing about where to set the value (found by the
          // manifest->plan->provider chain test in #84).
          step: `environments.${envName}.services.${service.name}.secrets.${secret.name}`,
          code: 'secret-unavailable',
          message: `no variable named "${secret.name}" exists in this environment (source "${secret.source}"); the deploy is not healthy until the tenant supplies it`,
        });
      }
    }
  }

  private async configVariableNames(projectId: string, environmentId: string, serviceId: string, requireConfig = false, requireRedaction = false): Promise<string[]> {
    const token = await this.credentials.forEnvironment(projectId, await this.environmentName(projectId, environmentId));
    return readRailwayServiceVariableNames({ transport: this.transport, credential: token },
      { projectId, environmentId, serviceId }, requireConfig, requireRedaction);
  }

  private async environmentName(projectId: string, environmentId: string): Promise<string> {
    const credential = await this.credentials.workspace();
    return this.environments(projectId, credential).then((list) => list.find((e) => e.id === environmentId)?.name ?? 'production');
  }

  private async deploy(serviceId: string, environmentId: string, credential: RailwayCredential, failures: ApplyResult['failures']): Promise<boolean> {
    if (this.deploymentsUsed >= this.deployBudget) {
      failures.push({
        step: `service:${serviceId}`,
        code: 'deploy-budget-exhausted',
        message: `this provider instance is limited to ${this.deployBudget} deploys; remaining services were configured but not deployed`,
      });
      return false;
    }
    this.deploymentsUsed += 1;
    await deployRailwayService({ transport: this.transport, credential }, { environmentId, serviceId });
    return true;
  }

  private async awaitDeployment(projectId: string, environmentId: string, serviceId: string, credential: RailwayCredential, failures: ApplyResult['failures'], notes: NonNullable<ApplyResult['notes']>): Promise<{ status: ServiceStateStatus; instanceId: string }> {
    const deadline = Date.now() + this.deployTimeoutMs;
    let last: ServiceStateStatus = 'pending';
    let instanceId = serviceId;
    while (Date.now() < deadline) {
      const seen = await this.instanceStatus(projectId, environmentId, serviceId, credential);
      last = seen ? seen.status : 'pending';
      instanceId = seen?.instanceId ?? instanceId;
      if (!IN_FLIGHT.has(last)) {
        // awaiting-approval is terminal too: it needs a human in the provider UI, and reporting it as
        // "still deploying" would hide exactly the condition the tenant has to act on.
        if (last !== 'live') failures.push({ step: `service:${serviceId}`, code: last === 'awaiting-approval' ? 'deployment-awaiting-approval' : 'deployment-unhealthy', message: `deployment settled as ${last}` });
        return { status: last, instanceId };
      }
      if (seen?.rawStatus && !(seen.rawStatus in STATUS_MAP)) {
        notes.push({ step: `service:${serviceId}`, code: 'unknown-deployment-status', message: `provider reported "${seen.rawStatus}", which this build does not map; treated as in flight` });
      }
      await this.sleep(this.pollIntervalMs);
    }
    failures.push({ step: `service:${serviceId}`, code: 'deployment-timeout', message: `still ${last} after ${this.deployTimeoutMs}ms` });
    return { status: last, instanceId };
  }

  /**
   * Instance state per environment. There is **no root `serviceInstances` query** -- an earlier draft of
   * this method invented one, which is the kind of thing a mock will happily answer and a real API will
   * reject. Instances hang off `Environment`, so one query per environment serves every service in it,
   * keyed by service id.
   */
  private async environmentInstances(projectId: string, environmentId: string, credential: RailwayCredential, requireComplete = false): Promise<Map<string, InstanceInfo>> {
    const data = await this.transport.graphql<{ environment: { serviceInstances: {
      edges: { node: Record<string, unknown> }[]; pageInfo: { hasNextPage: boolean };
    } | null } | null }>({
      operation: 'environment.serviceInstances',
      credential,
      // `CustomDomain.status` is an OBJECT (verified + certificateStatus enum), not a scalar -- a mock
      // that accepted a string here hid it for a whole test cycle. Measured 2026-11-08.
      query: 'query ($projectId: String!, $environmentId: String!) { environment(projectId: $projectId, id: $environmentId) { serviceInstances(first: 100) { edges { node { id serviceId numReplicas source { image repo } latestDeployment { id status meta } activeDeployments { id status } domains { customDomains { id domain syncStatus status { verified certificateStatus verificationDnsHost verificationToken dnsRecords { fqdn hostlabel zone recordType requiredValue currentValue status purpose } } } serviceDomains { id domain syncStatus } } } } pageInfo { hasNextPage } } } }',
      variables: { projectId, environmentId },
    });
    const page = data.environment?.serviceInstances;
    if (requireComplete && (!Array.isArray(page?.edges) || page.pageInfo?.hasNextPage !== false)) {
      throw new Error('Railway service placement inventory is incomplete');
    }
    const out = new Map<string, InstanceInfo>();
    for (const edge of page?.edges ?? []) {
      const node = edge.node;
      const serviceId = typeof node.serviceId === 'string' ? node.serviceId : '';
      if (requireComplete && (!serviceId || out.has(serviceId) || typeof node.id !== 'string' || !Array.isArray(node.activeDeployments))) {
        throw new Error('Railway returned incomplete service placement details');
      }
      if (!serviceId) continue;
      const deployment = node.latestDeployment as { id?: string; status?: string; meta?: { imageDigest?: unknown } } | null;
      const active = node.activeDeployments as Array<{ id?: string; status?: string }> | undefined;
      const deployedDigest = deployment?.meta?.imageDigest;
      const observedDeployment = deployment?.id && deployment.status === 'SUCCESS' &&
        active?.some(({ id, status }) => id === deployment.id && status === 'SUCCESS') &&
        typeof deployedDigest === 'string' && /^sha256:[0-9a-f]{64}$/.test(deployedDigest)
        ? { id: deployment.id, digest: deployedDigest } : undefined;
      const source = node.source as { image?: string; repo?: string } | null;
      const domains = node.domains as {
        customDomains?: RailwayCustomDomain[];
        serviceDomains?: { id?: string; domain: string; syncStatus?: string | null }[];
      } | null;
      out.set(serviceId, {
        instanceId: typeof node.id === 'string' ? node.id : serviceId,
        ...(deployment?.id ? { deploymentId: deployment.id } : {}),
        hasRepository: Boolean(source?.repo),
        rawStatus: typeof deployment?.status === 'string' ? deployment.status : undefined,
        ...(domains?.customDomains ? { customDomains: domains.customDomains } : {}),
        // After removal, Railway clears latestDeployment even though the source image remains configured.
        deploymentsStopped: active?.length === 0 &&
          (deployment === null || deployment?.status === 'REMOVED' || deployment?.status === 'SUCCESS'),
        // Railway can leave a terminal CRASHED deployment in activeDeployments.
        removalStopped: active?.every(({ status }) => terminalRemovalDeployment.has(status ?? '')) === true &&
          (deployment === null || terminalRemovalDeployment.has(deployment?.status ?? '') ||
            active.length === 0 && deployment?.status === 'SUCCESS'),
        // `SUCCESS` is a deployment outcome, not a process state. Measured on our own deployment
        // (2026-11-12): Keycloak exited, and Railway still listed an older SUCCESS deployment as active while
        // the UI called the service "completed". Mapping SUCCESS straight to `live` means a service that has
        // stopped -- including one that exited 0 -- is reported as running, and then `verified` counts it as
        // healthy, and then the controller tells a tenant their platform is up. Nothing running is `stopped`,
        // whatever the last deployment's outcome was.
        status: (() => {
          // A staged service can exist before required secrets are saved and its source is attached.
          // An explicitly empty deployment list on that service means a reviewed apply can continue.
          if (deployment === null && active?.length === 0 && !source?.image && !source?.repo) return 'stopped';
          const mapped = STATUS_MAP[deployment?.status ?? ''] ?? 'pending';
          // Absence of the field is not evidence of absence of the process: a query that does not select
          // `activeDeployments` must not turn every healthy service into `stopped`. That is the mistake this
          // change made first -- applyPlan's other query lacked the field, so a serving control plane was
          // reported stopped while it answered 200 on /healthz. The downgrade needs positive evidence.
          const running = active === undefined ? true : active.some((a) => a.status === 'SUCCESS');
          return mapped === 'live' && !running ? 'stopped' : mapped;
        })(),
        image: source?.image ?? 'unknown',
        ...(observedDeployment ? { observedDeployment } : {}),
        ...(typeof deployedDigest === 'string' && /^sha256:[0-9a-f]{64}$/.test(deployedDigest) ? { latestImageDigest: deployedDigest } : {}),
        numReplicas: typeof node.numReplicas === 'number' ? node.numReplicas : 0,
        ...(() => {
          // Both domain kinds carry real state: service domains a `syncStatus` enum
          // (ACTIVE/CREATING/UPDATING/DELETING/DELETED/UNSPECIFIED) and custom domains a `status` object
          // (verified + certificateStatus enum). An earlier revision inferred issuance from the hostname,
          // which is exactly the kind of comfortable shortcut that reports a certificate as live when it is
          // still issuing.
          const states: InstanceInfo['domainStates'] = {};
          const ids: InstanceInfo['domainIds'] = {};
          const recordsByHost: InstanceInfo['domainRecords'] = {};
          for (const d of domains?.serviceDomains ?? []) {
            const active = d.syncStatus === 'ACTIVE';
            states[d.domain] = { dnsStatus: active ? 'verified' : 'pending', certificateStatus: active ? 'issued' : 'pending' };
            if (d.id) ids[d.domain] = d.id;
          }
          for (const domain of domains?.customDomains ?? []) {
            const { host, records, dnsStatus, certificateStatus } = readRailwayCustomDomain(domain);
            if (records.length) recordsByHost[host] = records;
            states[host] = { dnsStatus, certificateStatus };
            if (domain.id) ids[host] = domain.id;
          }
          return { domainHosts: Object.keys(states), domainStates: states, domainIds: ids, domainRecords: recordsByHost };
        })(),
      });
    }
    return out;
  }

  private async instanceStatus(projectId: string, environmentId: string, serviceId: string, credential: RailwayCredential): Promise<InstanceInfo | null> {
    return (await this.environmentInstances(projectId, environmentId, credential)).get(serviceId) ?? null;
  }

  private async placeNamedAppDomain(projectId: string, environmentId: string, serviceId: string, domain: { host: string; port: number },
    credential: RailwayCredential, failures: ApplyResult['failures']) {
    const transport = this.transport;
    const scope = { environmentId, serviceId };
    try {
      const host = await placeNamedRailwayServiceDomain({ transport, credential }, scope, domain,
        () => this.instanceStatus(projectId, environmentId, serviceId, credential),
        () => createRailwayServiceDomain({ transport, credential }, scope, domain.port),
        this.sleep);
      return { host, dnsStatus: 'pending' as const };
    } catch {
      failures.push({ step: `domains.${domain.host}`, code: 'domain-not-available',
        message: 'Railway could not confirm the reviewed hostname. Check its availability before retrying.' });
      return { host: domain.host, dnsStatus: 'failed' as const };
    }
  }

  private async createDomain(projectId: string, environmentId: string, serviceId: string, domain: { host: string; port: number }, credential: RailwayCredential, failures: ApplyResult['failures']): Promise<{ host: string; dnsStatus: 'pending' | 'verified' | 'failed' }> {
    const isRailwayDomain = railwayGeneratedIngress(domain.host);
    try {
      let actual = domain.host;
      if (isRailwayDomain) {
        actual = await createRailwayServiceDomain({ transport: this.transport, credential }, { environmentId, serviceId }, domain.port);
      } else {
        // Availability is asked before the attach, because it is the only source of a human-readable reason:
        // a refused create returns the bare "Failed to create custom domain, please try again", which cannot
        // be the cause a tenant is shown (D25). An unclaimable host fails with the provider's own text and
        // the create is never attempted.
        const availability = await this.transport.graphql<{ customDomainAvailable: { available: boolean; message: string } }>({
          operation: 'customDomainAvailable',
          credential,
          query: 'query ($domain: String!) { customDomainAvailable(domain: $domain) { available message } }',
          variables: { domain: domain.host },
        });
        if (!availability.customDomainAvailable.available) {
          failures.push({
            step: `domains.${domain.host}`,
            code: 'domain-not-available',
            message: availability.customDomainAvailable.message || `"${domain.host}" is not available`,
          });
          return { host: domain.host, dnsStatus: 'failed' as const };
        }
        await this.transport.graphql({
          operation: 'customDomainCreate',
          credential,
          query: 'mutation ($input: CustomDomainCreateInput!) { customDomainCreate(input: $input) { id domain } }',
          variables: { input: { projectId, environmentId, serviceId, domain: domain.host, targetPort: domain.port } },
        });
      }
      // Custom domains need a TXT record the tenant owns before they resolve: pending, not failed.
      return { host: actual, dnsStatus: isRailwayDomain ? 'verified' : 'pending' };
    } catch (error) {
      failures.push({ step: `domains.${domain.host}`, code: 'domain-create-failed', message: (error as Error).message.slice(0, 200) });
      return { host: domain.host, dnsStatus: 'failed' };
    }
  }

  private async snapshot(projectId: string): Promise<{ services: StateSnapshot['services']; domains: StateSnapshot['domains'] }> {
    const credential = await this.credentials.workspace();
    const environments = this.scopedEnvironments(await this.environments(projectId, credential));
    const services = await this.listServices(projectId, credential);
    const out: StateSnapshot['services'] = [];
    const domains: StateSnapshot['domains'] = [];
    for (const environment of environments) {
      const token = await this.credentials.forEnvironment(projectId, environment.name).catch(() => credential);
      const instances = await this.environmentInstances(projectId, environment.id, token);
      for (const service of services) {
        const info = instances.get(service.id);
        if (!info) continue;
        // Railway services are project-level; the instance is the thing that exists per environment, so
        // it is the identity readState reports -- using the service id here duplicated one identity across
        // two environments and the conformance suite called it a duplicate.
        out.push({ name: service.name, environment: environment.name, externalId: info.instanceId, status: info.status,
          ...(info.rawStatus === undefined ? {} : { rawStatus: info.rawStatus }),
          ...(info.observedDeployment ? { deploymentId: info.observedDeployment.id, deployedDigest: info.observedDeployment.digest } : {}),
          image: info.image, numReplicas: info.numReplicas });
        for (const host of info.domainHosts) {
          const state = info.domainStates[host];
          domains.push({
            host: host as StateSnapshot['domains'][number]['host'],
            dnsStatus: state?.dnsStatus ?? 'pending',
            certificateStatus: state?.certificateStatus ?? 'pending',
            ...(info.domainRecords[host] ? { records: info.domainRecords[host] } : {}),
            targetService: service.name,
            environment: environment.name,
          });
        }
      }
    }
    return { services: out, domains };
  }

  /**
   * Nudge a certificate re-issue by the provider's own domain id. Outside the `infra.provider` contract
   * on purpose -- `OPERATIONS` is five verbs and the conformance suite holds every provider to it -- so it
   * is a Railway-specific capability the composition root can offer, not something the controller may
   * assume exists. Callers reach it through the concrete provider or a capability of their own.
   */
  async retryCertificate(domainId: string): Promise<void> {
    const projectId = this.lastProjectId;
    if (!projectId) throw new Error('retryCertificate needs a project resolved by a prior readState or applyPlan');
    const credential = await this.credentials.workspace();
    const environments = this.scopedEnvironments(await this.environments(projectId, credential));
    for (const environment of environments) {
      const token = await this.credentials.forEnvironment(projectId, environment.name).catch(() => credential);
      const instances = await this.environmentInstances(projectId, environment.id, token);
      // domainIds maps host -> provider id, so the id is a VALUE here; testing membership on the keys
      // made every retry look like a domain that was not attached.
      const attached = [...instances.values()].some((info) => Object.values(info.domainIds).includes(domainId));
      if (!attached) continue;
      await this.transport.graphql({
        operation: 'customDomainIssueCertificate',
        credential: token,
        query: 'mutation ($id: String!) { customDomainIssueCertificate(id: $id) }',
        variables: { id: domainId },
      });
      return;
    }
    throw new Error(`retryCertificate: no custom domain with id "${domainId}" is attached to project "${projectId}"`);
  }

  /** Recorded so a retry can find the project without the caller repeating the mapping. */
  private lastProjectId = '';

  /**
   * Provision a managed database through the template path (OD13). Measured 2026-11-09:
   * `templateDeployV2({ templateId, serializedConfig, projectId, environmentId, workspaceId })` created AND
   * deployed a private PostgreSQL to SUCCESS with no dashboard step. Two details make it work where earlier
   * probes failed: the input type is `TemplateDeployV2Input` (a different, similarly named type exists), and
   * `serializedConfig` is supplied by the caller -- read from the Template itself. Wrong shapes get the same
   * opaque "Problem processing request" that change sets emit, so that message means "could not deserialize",
   * never "cannot be done".
   *
   * The input has no services field and the deploy arrives under the template's own service name, so the
   * config is fetched, renamed to the name THIS environment resolved to, and sent back. Provisioning is
   * asynchronous (operationId/workflowId), so success is observed by reading the deployment back, not by the
   * mutation returning. A database that does not reach SUCCESS fails the apply: a service reported healthy
   * without its database is the worst outcome this contract can produce.
   *
   * The name matters more than it looks: this is the service whose DSN ends up inside every referencing
   * service, and a database shared between two environments is two environments writing one dataset.
   */
  private async provisionDatabase(projectId: string, environmentId: string, envName: string, database: { name: string; kind: string }, environment: { name: string; services: ServicePlan[]; databases: { name: string; kind: string }[] }, physical: Map<string, string>, token: RailwayCredential, serviceIds: Map<string, string>, failures: ApplyResult['failures'], notes: NonNullable<ApplyResult['notes']>, projectServices: ServiceNode[], placed: Map<string, InstanceInfo>, workspaceCredential: RailwayCredential): Promise<void> {
    const step = `databases.${database.name}@${envName}`;
    // The name Railway will show on this database, and the name every reference expression has to spell (D57).
    const databaseName = physical.get(database.name) ?? database.name;
    const templateCode = this.databaseTemplates[database.kind];
    if (!templateCode) {
      failures.push({ step, code: 'unknown-database-kind', message: `${database.kind} has no template code configured on this provider` });
      return;
    }

    // The lookup is by the name the deterministic rule produces, so a legacy database row -- `main`, from the
    // era before the suffix -- is NOT found here and is handled next, before any create. Order matters: a
    // rename changes the name the reference expressions have to spell, so it happens first and `wireReferences`
    // at the end of this method writes the new spelling.
    const workspaceForLookup = await this.credentials.workspace();
    let existing = (await this.listServices(projectId, workspaceForLookup)).find((s) => s.name === databaseName);
    let renamedFrom: string | undefined;
    if (!existing) {
      const legacy = await this.renameLegacyRow(projectId, environmentId, envName, database.name, databaseName, projectServices, placed, workspaceCredential, notes, failures, 'database');
      if (legacy.blocked) return;
      if (legacy.row) {
        renamedFrom = legacy.row.name;
        // Renaming a database is exactly the case that justifies renaming instead of replacing: the volume and
        // the data on it belong to the service, so they follow it. Say so, because the operator otherwise has
        // no way to tell this from the delete path the rule replaced.
        notes.push({
          step,
          code: 'legacy-database-renamed',
          message: `the ${database.kind} "${legacy.row.name}" (service ${legacy.row.id}) was renamed to "${databaseName}" instead of being deleted: its volume and all the data on it were NOT destroyed, its environment instances survived, and nothing about this operation touches a record. The reference expressions for this database are rewritten to the new spelling in this same apply (D57)`,
        });
        existing = { id: legacy.row.id, name: databaseName };
      }
    }
    if (existing) {
      const placedRow = await this.instanceStatus(projectId, environmentId, existing.id, token);
      if (placedRow) {
        serviceIds.set(`${envName}/${database.name}`, existing.id);
        if (placedRow.status !== 'live') {
          // A service that is placed but has never been deployed has `rawStatus: null` -- measured on the
          // duplicated staging environment this replaced, where the instance arrived with no deployment at all and
          // sat at PENDING while the provider waited for one that would never start. Per-environment provisioning
          // creates the database in its own environment and deploys it there, so this branch is now the re-apply
          // case (an interrupted apply, a deploy refused by the ceiling); the read still tells the two apart, so
          // the provider starts what the environment has never run. Budget and idempotency still apply.
          const stopped = placedRow.rawStatus == null || ['REMOVED', 'SKIPPED'].includes(placedRow.rawStatus);
          const started = stopped ? await this.deploy(existing.id, environmentId, token, failures) : true;
          if (started) {
            const outcome = await this.awaitDeployment(projectId, environmentId, existing.id, token, failures, notes);
            if (outcome.status !== 'live') {
              failures.push({ step, code: 'database-not-deployed', message: `${database.kind} reached ${outcome.status} instead of live` });
            }
          }
        }
        await this.wireReferences(projectId, environmentId, database, databaseName, envName, environment, serviceIds, token, failures, notes, step, renamedFrom);
        return;
      }

      // Nothing runs here. Same fork as an ordinary service: a row that runs NOTHING anywhere is the residue of
      // an interrupted apply and is reclaimed so this environment can finally be provisioned, and a row that runs
      // in another environment is that environment's database -- deleting it would be the destructive reading of
      // "resume", so it is reported instead.
      if (await this.reclaimUnplacedService(projectId, environmentId, existing, workspaceForLookup)) {
        notes.push({
          step,
          code: 'database-row-reclaimed',
          message: `the ${database.kind} row "${databaseName}" had no instance in any environment, so it was deleted and this environment is being provisioned its own. Measured: serviceDelete leaves volumes intact -- any disk that database had is NOT attached to the new one, and its data is unreachable until someone re-attaches it (D57)`,
        });
      } else {
        failures.push({
          step,
          code: 'database-instance-missing-in-environment',
          message: `the ${database.kind} service "${databaseName}" exists in this project but has no instance in "${envName}", and it is running in another environment -- deleting it would destroy THAT environment's database, which is not this plan's to do. Delete the service that is not deployed in "${envName}", or give this environment a different name (D57)`,
        });
        return;
      }
    }

    try {
      // The catalog read goes on the workspace grant: every live probe that reached a Template did, while an
      // environment-scoped project token is the grant that gets "Bad Access" on project-level operations.
      const workspaceCredential = await this.credentials.workspace();
      const access = { transport: this.transport, credential: workspaceCredential };
      const template = await readPrivateRailwayDatabase(access, templateCode, databaseName);
      if (!template) {
        failures.push({ step, code: 'template-config-unexpected', message: `template "${templateCode}" must expose exactly one database service` });
        return;
      }

      const deployed = await deployRailwayTemplate(access, {
        templateId: template.id, serializedConfig: template.config, projectId, environmentId, workspaceId: this.workspaceId,
      });
      // Template provisioning is a deployment in everything but the call we made, so the budget has to see
      // it, or a second environment would be free to deploy past the tenant's ceiling.
      this.deploymentsUsed += 1;
      notes.push({ step, code: 'database-provisioning-started', message: `template deploy accepted (operation ${deployed.operationId ?? 'unreported'}); provisioning is asynchronous` });

      // templateDeployV2 is asynchronous (operationId/workflowId) and the service materialises tens of
      // seconds later -- measured. Listing once immediately reported a healthy provisioning as a missing
      // service (issue #77), so we wait for it to appear AND to be placed in this environment.
      const deadline = Date.now() + this.deployTimeoutMs;
      let created: ServiceNode | undefined;
      for (;;) {
        const listed = await this.listServices(projectId, workspaceCredential);
        const candidates = listed.filter((s) => s.name === databaseName);
        for (const candidate of candidates) {
          if (await this.instanceStatus(projectId, environmentId, candidate.id, token)) { created = candidate; break; }
        }
        if (created) break;
        if (Date.now() > deadline) break;
        await this.sleep(this.pollIntervalMs);
      }
      if (!created) {
        failures.push({
          step,
          code: 'database-provision-timeout',
          message: `the ${database.kind} template deploy was accepted but surfaced no placed service within ${this.deployTimeoutMs}ms`,
        });
        return;
      }
      serviceIds.set(`${envName}/${database.name}`, created.id);

      const outcome = await this.awaitDeployment(projectId, environmentId, created.id, token, failures, notes);
      if (outcome.status !== 'live') {
        failures.push({ step, code: 'database-not-deployed', message: `${database.kind} reached ${outcome.status} instead of success` });
        return;
      }

      // Wire every service in this environment that references the database, using Railway's own reference
      // expression so the credential is resolved by the provider: platfolio writes an expression and never
      // sees the value it stands for.
      await this.wireReferences(projectId, environmentId, database, databaseName, envName, environment, serviceIds, token, failures, notes, step);
    } catch (error) {
      failures.push({ step, code: 'database-provision-failed', message: (error as Error).message.slice(0, 240) });
    }
  }

  /**
   * Write Railway's own reference expression for every service that declares a reference to this database,
   * so platfolio never *chooses* the value and never keeps it: the write is the only time it crosses.
   *
   * Measured, and it corrects an assumption I made in the design docs: Railway resolves `${{Service.VAR}}`
   * **on write**, so `variables()` returns the resolved secret. This is therefore NOT a custody mechanism --
   * it does not make reading safe, and it must not be described to a tenant as "we cannot see your secret".
   * The custody guarantee comes from never reading variable values anywhere in this provider
   * (`configVariableNames` takes keys only) and from the D24 tier choice, not from the expression syntax.
   *
   * `databaseName` is the physical service name this environment resolved to, and the expression has to spell
   * THAT, not the plan's logical name: `${{app-db.DATABASE_URL}}` written into staging points at production's
   * database by name, which is the same leak the duplicated environment had, arrived at by a different route
   * (D57).
   */
  private async wireReferences(projectId: string, environmentId: string, database: { name: string; kind: string }, databaseName: string, envName: string, environment: { name: string; services: ServicePlan[] }, serviceIds: Map<string, string>, credential: RailwayCredential, failures: ApplyResult['failures'], notes: NonNullable<ApplyResult['notes']>, stepLabel: string, renamedFrom?: string): Promise<void> {
    const rewritten: { service: string; variable: string; expression: string }[] = [];
    for (const service of environment.services) {
      for (const reference of service.references ?? []) {
        if (reference.database !== database.name) continue;
        const target = serviceIds.get(`${envName}/${service.name}`);
        if (!target) continue;
        const output = reference.output ?? 'DATABASE_URL';
        // #198: the reference mechanism was never the limitation -- `output` already selects which variable on
        // the database service to point at, so a JDBC-style DSN is writable as components today. What was
        // missing is *trust*: nothing checked that the name exists, so a typo would write a reference that
        // resolves to nothing and the service would fail at boot with a message about an unresolvable host.
        // Existence is checked against the provider's own config read, which returns names with values
        // redacted -- the same measured property that keeps secrets out of our memory (see ensureSecrets).
        const sourceId = serviceIds.get(`${envName}/${database.name}`);
        const available = sourceId ? await this.configVariableNames(projectId, environmentId, sourceId) : [];
        if (sourceId && available.length > 0 && !available.includes(output)) {
          failures.push({
            step: `references.${service.name}.${reference.variable}`,
            code: 'reference-output-missing',
            message: `database "${database.name}" (service "${databaseName}") exposes no variable named "${output}"; available: ${[...new Set(available)].sort().slice(0, 12).join(', ')} (names only -- values are redacted by the provider)`,
          });
          continue;
        }
        if (!sourceId || available.length === 0) {
          notes.push({
            step: `references.${service.name}.${reference.variable}`,
            code: 'reference-output-unverified',
            message: `the database service's variable list could not be read, so "${output}" was written without checking it exists`,
          });
        }
        const expression = templateReference(databaseName, output);
        await this.upsertVariable(projectId, environmentId, target, reference.variable, expression, credential);
        rewritten.push({ service: service.name, variable: reference.variable, expression });
      }
    }

    // A reference expression is only as good as the state of its target AT THE MOMENT IT IS WRITTEN.
    // Measured, and this is the load-bearing fact for a rename: Railway expands `${{Service.VAR}}` server-side
    // at store time, not at deploy time (docs/research/railway-token-and-sealing-2026-11-08.md:566-571 -- the
    // read-back returned a fully resolved connection string including the password; restated at
    // railway-provider's own wireReferences comment). Two consequences, both of which the rename path has to
    // survive:
    //
    //  1. Renaming a database does NOT retro-fix the values already expanded into every service that reads it.
    //     The rewrite below is not cosmetic -- re-writing the expression is the only thing that re-expands the
    //     value. So the order in this method is fixed: rename first (in `provisionDatabase`, before this call),
    //     rewrite second. A test asserts that ordering literally, because reasoning about it is how the last
    //     three bugs in this area were shipped.
    //  2. It also explains #242's staging symptom, which was misdiagnosed as a boot-order race. Writing
    //     `${{main-staging.DATABASE_URL}}` while `main-staging` was still provisioning expanded to NOTHING at
    //     write time and stored the empty result. The variable was written and empty, which is why the name was
    //     present, why `verified` was true, and why a redeploy fixed it. Presence of a name is not evidence that
    //     its value resolved -- D55 again, in a place nobody was looking.
    //
    // The running containers therefore still hold the OLD expanded value until they are deployed again, and
    // this apply does not redeploy them: `applyPlan` deploys each service once, before the database loop that
    // rewrites these expressions, and forcing a second deploy per referencing service would spend the tenant's
    // finite daily deploy ceiling a second time for a mutation this method cannot verify. So the remaining
    // step is named here, per service, and never left silent.
    if (renamedFrom !== undefined && rewritten.length > 0) {
      const spelled = rewritten.map((r) => `${r.service}.${r.variable} <- ${r.expression}`).join('; ');
      const targets = rewritten.map((r) => r.service).join(', ');
      notes.push({
        step: stepLabel,
        code: 'legacy-reference-redeploy-required',
        message: `"${databaseName}" was renamed from "${renamedFrom}", so ${String(rewritten.length)} reference expression(s) were rewritten to the new spelling: ${spelled}. Railway expands a reference at WRITE TIME, so the rewrite is stored but the RUNNING containers still hold the value expanded from the old name. Redeploy each referencing service in "${envName}" through Railway before trusting any request that touches this database: ${targets}. A database request that still works right now is reading the OLD expanded value -- it is not proof the rename is complete (D57, #242)`,
      });
    }
  }

  async verifyExistingVolumes(instanceId: string, environment: string, selections: readonly ExistingVolumeSelection[]): Promise<boolean> {
    const options = await this.listExistingVolumes(instanceId, environment, selections);
    return Boolean(options && selections.every(({ service, mountPath, resourceId }) =>
      options.some((option) => option.service === service && option.mountPath === mountPath && option.resourceId === resourceId)));
  }

  async listExistingVolumes(instanceId: string, environment: string, mounts: readonly Omit<ExistingVolumeSelection, 'resourceId'>[]) {
    if (!mounts.length || this.project?.instanceId !== instanceId) return;
    const project = await this.findProject(this.projectName({ instanceId }));
    if (!project || !this.ownsBoundProject(project)) return;
    const credential = await this.credentials.workspace();
    const [environments, services] = await Promise.all([this.environments(project.id, credential), this.listServices(project.id, credential)]);
    const placed = environments.find(({ name }) => name === environment);
    if (!placed) return;
    const inventory = await this.volumeInstances(project.id, placed.id, credential);
    return mounts.flatMap(({ service, mountPath }) => {
      const owner = services.find(({ name }) => name === physicalServiceName(service, environment));
      const attached = owner && matchingVolume(inventory, owner.id, mountPath);
      return attached ? [{ service, mountPath, resourceId: attached.volumeId,
        ...(attached.volume?.name && attached.volume.name.length <= 120 ? { displayName: attached.volume.name } : {}) }] : [];
    });
  }

  private async volumeSelectionsMatch(projectId: string, requested: readonly {
    name: string; selections: readonly ExistingVolumeSelection[];
  }[], credential: RailwayCredential): Promise<boolean> {
    const [environments, services] = await Promise.all([this.environments(projectId, credential), this.listServices(projectId, credential)]);
    for (const { name, selections } of requested) {
      const environment = environments.find((row) => row.name === name);
      if (!environment) return false;
      const mounted = await this.volumeInstances(projectId, environment.id, credential);
      if (!selections.every(({ resourceId, service, mountPath }) => {
        const owner = services.find((row) => row.name === physicalServiceName(service, name));
        return owner && matchingVolume(mounted, owner.id, mountPath, resourceId);
      })) return false;
    }
    return true;
  }

  private async provisionVolume(projectId: string, environmentId: string, volume: EnvironmentVolumePlan, envName: string,
    serviceIds: Map<string, string>, credential: RailwayCredential, failures: ApplyResult['failures'],
    notes: NonNullable<ApplyResult['notes']>, prepareNewVolume?: () => Promise<void>): Promise<void> {
    const step = `volumes.${volume.name}`;
    const serviceId = serviceIds.get(`${envName}/${volume.service}`);
    if (!serviceId) {
      failures.push({ step, code: 'unknown-service', message: `Volume "${volume.name}" has no placed service in "${envName}".` });
      return;
    }
    const instances = await this.volumeInstances(projectId, environmentId, credential).catch(() => undefined);
    if (!instances) {
      failures.push({ step, code: 'volume-inventory-unavailable', message: 'Railway did not return the complete volume inventory. Check the workspace connection and retry.' });
      return;
    }
    if (matchingVolume(instances, serviceId, volume.mountPath, volume.existingVolumeId)) return;
    if (volume.existingVolumeId) {
      failures.push({ step, code: 'existing-volume-changed', message: 'The selected volume no longer owns this mount. Check it before retrying.' });
      return;
    }
    // A fresh bundled database can create its reviewed disk while Railway retains
    // a detached disk for deletion. Keep attached and recoverable disks in the checks.
    const atMount = instances.filter((entry) => entry.mountPath === volume.mountPath &&
      !(prepareNewVolume && entry.serviceId === null && entry.isPendingDeletion));
    const attached = atMount.filter((entry) => entry.serviceId === serviceId);
    if (attached.length) {
      failures.push({ step, code: 'volume-attachment-conflict', message: 'The mount has multiple volumes or a pending deletion. Resolve it in Railway before applying.' });
      return;
    }
    // The provider assigns the name from the physical service. A matching path on another live
    // service is insufficient for adoption. This also keeps same-path sidecar disks independent.
    const expectedName = physicalServiceName(volume.service, envName) + '-volume';
    const survivors = atMount.filter((entry) => entry.volume?.name === expectedName);
    try {
      const survivor = survivors[0];
      const knownOwners = new Set(atMount.length ? (await this.listServices(projectId, credential)).map(({ id }) => id) : []);
      const unclaimed = atMount.filter(({ serviceId }) => !serviceId || !knownOwners.has(serviceId));
      if (survivor ? survivors.length !== 1 || survivor.isPendingDeletion || !unclaimed.includes(survivor) : unclaimed.length > 0) {
        failures.push({ step, code: 'volume-attachment-conflict', message: 'The retained disk has an active owner, a pending deletion, or an ambiguous identity. Review the volume in Railway.' });
        return;
      }
      if (survivor) {
        await this.transport.graphql({
          operation: 'volumeInstanceUpdate',
          credential,
          query: 'mutation ($environmentId: String!, $volumeId: String!, $input: VolumeInstanceUpdateInput!) { volumeInstanceUpdate(environmentId: $environmentId, volumeId: $volumeId, input: $input) }',
          variables: { environmentId, volumeId: survivor.volumeId, input: { serviceId, mountPath: volume.mountPath } },
        });
        await this.confirmVolume(projectId, environmentId, survivor.volumeId, serviceId, volume.mountPath, credential);
        notes.push({ step, code: 'volume-reused', message: `Verified the retained volume at ${volume.mountPath} is attached to "${volume.service}".` });
        return;
      }
      await prepareNewVolume?.();
      const { volumeCreate } = await this.transport.graphql<{ volumeCreate: { id: string } }>({
        operation: 'volumeCreate',
        credential,
        query: 'mutation ($input: VolumeCreateInput!) { volumeCreate(input: $input) { id } }',
        variables: { input: { projectId, environmentId, serviceId, mountPath: volume.mountPath } },
      });
      await this.confirmVolume(projectId, environmentId, volumeCreate.id, serviceId, volume.mountPath, credential);
    } catch {
      failures.push({ step, code: 'volume-unverified', message: 'Railway did not confirm the exact disk attachment. Check the mount in Railway before retrying.' });
    }
  }

  private async confirmVolume(projectId: string, environmentId: string, volumeId: string, serviceId: string, mountPath: string, credential: RailwayCredential) {
    const inventory = await this.volumeInstances(projectId, environmentId, credential);
    if (!matchingVolume(inventory, serviceId, mountPath, volumeId)) {
      throw new Error('Railway did not verify the exact volume attachment');
    }
  }

    /**
     * serviceDelete is slow for template-created services: measured live, deleting the provisioned database
     * exceeded the transport's 25s request deadline and timed out, leaving an orphan, while ordinary services
     * deleted inside the window. One retry with a short pause keeps the surface honest -- if both attempts
     * fail, the reason still lands in DeleteResult.failures rather than in an empty catch.
     */
    private async deleteServiceWithRetry(environment: EnvironmentNode, service: ServiceNode, credential: RailwayCredential): Promise<void> {
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const result = await this.transport.graphql<{ serviceDelete: boolean }>({
            operation: 'serviceDelete',
            credential,
            query: 'mutation ($environmentId: String!, $id: String!) { serviceDelete(environmentId: $environmentId, id: $id) }',
            variables: { environmentId: environment.id, id: service.id },
          });
          if (result.serviceDelete !== true) throw new Error('Railway refused serviceDelete');
          return;
        } catch (error) {
          lastError = error;
          if (attempt === 0) await this.sleep(2_000);
        }
      }
      throw lastError instanceof Error ? lastError : new Error('serviceDelete failed');
    }

  /**
   * Find surviving resources when the project still exists. An unavailable inventory proves nothing.
   */
  private async reachableResources(projectId: string, credential: RailwayCredential): Promise<Set<string> | null> {
    try {
      const [services, bucketNames, volumeNodes, environments] = await Promise.all([
        this.listServices(projectId, credential),
        this.buckets(projectId, credential),
        this.listVolumes(projectId, credential),
        this.environments(projectId, credential),
      ]);
      return new Set<string>([
        ...volumeNodes.map((v) => `volume:${v.name}`),
        ...bucketNames.map((b) => `bucket:${b}`),
        ...environments.flatMap((e) => services.map((s) => `service:${e.name}/${s.name}`)),
      ]);
    } catch {
      return null;
    }
  }

  private async volumeInstances(projectId: string, environmentId: string, credential: RailwayCredential): Promise<VolumeAttachment[]> {
    const attachments = new Map<string, VolumeAttachment>();
    const cursors = new Set<string>();
    const incomplete = 'Railway volume attachment inventory is incomplete';
    let after: string | null = null;

    for (;;) {
      const data: { environment: { volumeInstances: VolumePage | null } | null } = await this.transport.graphql({
        operation: 'environment.volumeInstances',
        credential,
        query: 'query ($projectId: String!, $environmentId: String!, $after: String) { environment(projectId: $projectId, id: $environmentId) { volumeInstances(first: 50, after: $after) { edges { node { id serviceId mountPath volumeId volume { name } isPendingDeletion } } pageInfo { hasNextPage endCursor } } } }',
        variables: { projectId, environmentId, after },
      });
      const page = data.environment?.volumeInstances;
      if (!page || !Array.isArray(page.edges) || typeof page.pageInfo?.hasNextPage !== 'boolean') throw new Error(incomplete);
      for (const { node } of page.edges) {
        if (!node?.volumeId || typeof node.isPendingDeletion !== 'boolean' || attachments.has(node.volumeId)) throw new Error(incomplete);
        attachments.set(node.volumeId, node);
      }
      if (!page.pageInfo.hasNextPage) return [...attachments.values()];
      const cursor = page.pageInfo.endCursor;
      if (!cursor || cursors.has(cursor)) throw new Error(incomplete);
      cursors.add(cursor);
      after = cursor;
    }
  }

  private async listVolumes(projectId: string, credential: RailwayCredential): Promise<{ id: string; name: string }[]> {
    type Row = { id: string; name?: string };
    const volumes: { id: string; name: string }[] = [];
    let after: string | null = null;
    const cursors = new Set<string>();
    const seen = new Set<string>();
    do {
      const data: { project: { volumes: { edges: { node: Row }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } | null } =
        await this.transport.graphql({
          operation: 'project.volumes',
          credential,
          query: 'query ($projectId: String!, $after: String) { project(id: $projectId) { volumes(first: 100, after: $after) { edges { node { id name } } pageInfo { hasNextPage endCursor } } } }',
          variables: { projectId, after },
        });
      const page = data.project?.volumes;
      if (!Array.isArray(page?.edges) || typeof page.pageInfo?.hasNextPage !== 'boolean') {
        throw new Error('Railway project volume inventory is incomplete');
      }
      for (const { node } of page.edges) {
        if (!node?.id || seen.has(node.id)) throw new Error('Railway project volume inventory is incomplete');
        seen.add(node.id);
        volumes.push({ id: node.id, name: node.name ?? node.id });
      }
      if (!page.pageInfo.hasNextPage) return volumes;
      const cursor: string | null = page.pageInfo.endCursor;
      if (!cursor || cursors.has(cursor)) throw new Error('Railway project volume inventory is incomplete');
      cursors.add(cursor);
      after = cursor;
    } while (after);
    return volumes;
  }

  private async buckets(projectId: string, credential: RailwayCredential): Promise<string[]> {
    try {
      const data = await this.transport.graphql<{ project: { buckets: { edges: { node: { id: string } }[] } | null } | null }>({
        operation: 'project.buckets',
        credential,
        query: 'query ($projectId: String!) { project(id: $projectId) { buckets { edges { node { id } } } } }',
        variables: { projectId },
      });
      return (data.project?.buckets?.edges ?? []).map((e) => e.node.id);
    } catch {
      return [];
    }
  }

  /**
   * Does the provider's actual state contain everything the plan declares?
   *
   * Deliberately three nested questions rather than one "are the services healthy" sweep, because the failure
   * this exists to catch is absence, not illness: a missing environment, a service that exists in the project
   * but was never placed in this environment, and a service placed with no domain bound are all invisible to a
   * liveness check over the services that happen to be there.
   */
  private async coverageOf(
    projectId: string,
    environments: InfraPlan['environments'],
    workspaceCredential: RailwayCredential,
  ): Promise<{ covered: boolean; missing: string[] }> {
    const missing: string[] = [];
    const listed = this.scopedEnvironments(await this.environments(projectId, workspaceCredential));
    const projectServices = await this.listServices(projectId, workspaceCredential);
    for (const environment of environments) {
      const env = listed.find((e) => e.name === environment.name);
      if (!env) { missing.push(`environment "${environment.name}"`); continue; }
      const token = await this.credentials.forEnvironment(projectId, env.name);
      const placed = await this.environmentInstances(projectId, env.id, token);
      // Coverage asks the question with the SAME rule the apply uses, and the rule is now a computation: what
      // this environment must hold is `{name}-{environment}`, full stop. Answering it by bare name was the D55
      // mistake generalised -- a service that exists somewhere in the project is not a service that exists in
      // THIS environment -- and under per-environment provisioning the two differ for every environment, so a
      // name-only check would certify a plan whose staging was never built.
      const physical = physicalNames(
        environment.name,
        [...environment.services.map((s) => s.name), ...environment.databases.map((d) => d.name)],
      );
      for (const kind of ['service', 'database'] as const) {
        const declared = kind === 'service' ? environment.services : environment.databases;
        for (const resource of declared) {
          const name = physical.get(resource.name) ?? resource.name;
          const known = projectServices.find((s) => s.name === name);
          if (!known) missing.push(`${kind} "${name}" (project level) for "${environment.name}"`);
          else if (!placed.has(known.id)) missing.push(`${kind} "${name}" is not placed in "${environment.name}"`);
        }
      }
      if (environment.volumes?.length) {
        const attachments = await this.volumeInstances(projectId, env.id, workspaceCredential).catch(() => []);
        for (const volume of environment.volumes) {
          const owner = projectServices.find(({ name }) => name === physical.get(volume.service));
          if (!owner || !matchingVolume(attachments, owner.id, volume.mountPath, volume.existingVolumeId)) {
            missing.push(`volume "${volume.name}" in "${environment.name}"`);
          }
        }
      }
      for (const domain of environment.domains ?? []) {
        const target = projectServices.find((s) => s.name === (physical.get(domain.service) ?? domain.service));
        const hosts = (target && placed.get(target.id)?.domainHosts) || [];
        const assigned = railwayGeneratedIngress(domain.host) && !domain.host.startsWith('platfolio-');
        if (!(assigned ? hosts.some(railwayIngress) : hosts.includes(domain.host))) {
          missing.push(`domain "${domain.host}" for "${domain.service}" in "${environment.name}"`);
        }
      }
    }
    return { covered: missing.length === 0, missing };
  }

  private markerOf(description: string | undefined | null): string | null {
    if (!description) return null;
    const marker = this.planMarker();
    if (this.project?.environment) {
      return description.split(' ').find((entry) => entry.startsWith(marker))?.slice(marker.length) ?? null;
    }
    const index = description.indexOf(MARKER);
    if (index < 0) return null;
    return description.slice(index + MARKER.length).split(/[\s,]/)[0] ?? null;
  }

  private planMarker(): string {
    const bound = this.project?.environment;
    return bound ? `platfolio:plan-${bound.name}=` : MARKER;
  }

  private async writeMarker(projectId: string, planHash: string, credential: RailwayCredential, previous?: string): Promise<void> {
    await updateRailwayProjectDescription({ transport: this.transport, credential }, projectId, this.projectDescription(planHash, previous));
  }
}
