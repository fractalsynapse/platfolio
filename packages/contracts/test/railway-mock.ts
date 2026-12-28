import type { ApplyResult, InfraPlan, StateSnapshot } from '../src/index.ts';
import { RAILWAY_ENDPOINT, type RailwayCredential, type RailwayCredentialSource, type RailwayTransport } from '../src/railway-transport.ts';

/**
 * A Railway mock that keeps the *annoying* behaviour the real API was measured with, because a permissive
 * fake would validate nothing:
 *
 * - `serviceCreate` / `variableUpsert` / `serviceInstanceDeploy` / instance reads require an
 *   **environment-scoped** credential; a workspace credential gets `Not Authorized` (measured).
 * - `serviceCreate` and `templateDeployV2` REFUSE a service name the project already holds
 *   (`A service named "api" already exists in this project`, measured against the live API): service names are
 *   unique per project, not per environment, and no mutation places an existing service into a further
 *   environment. That is the fact the provider's per-environment naming rule is built on (D57), and a double
 *   that let the call through would let a provider share one service -- one database -- across environments.
 * - `serviceDelete` / `projectDelete` / token minting require the **workspace** credential.
 * - `variables()` — the one query that returns secret values — throws here, so any provider that tries to
 *   read values through it fails loudly in CI instead of leaking quietly in production.
 * - Deployment status moves DEPLOYING → SUCCESS over polls, and deploys are counted so budget guards can
 *   be tested against a real ceiling.
 */
export interface MockOptions {
  /** Model the spoke's Railway OAuth workspace grant, which also reaches service operations. */
  allowWorkspaceServiceActions?: boolean;
  /** When false, no variable exists for the plan's preserve-references, so they must be reported. */
  secretsPresent?: boolean;
  /** Polls before a deployment settles; lets the timeout path be tested. */
  settleAfter?: number;
  /** The listed domains have a working route while ownership verification is pending. */
  verifiedRoutingFor?: readonly string[];
  /** Status a deployment settles at. */
  outcome?: 'SUCCESS' | 'FAILED' | 'CRASHED';
  /** Buckets that exist when the project is deleted, to prove orphan reporting is honest. */
  buckets?: string[];
  /** Reads before a template-deployed service becomes visible -- models asynchronous provisioning (#77). */
  templateRevealAfter?: number;
  /** A template deploy accepted but whose service never surfaces -- the stuck-provisioning case. */
  templateNeverReveals?: boolean;
  /** Report a successful deployment with nothing running behind it: the exit-0 case measured on our own
   *  stack on 2026-11-12, where Railway called a stopped Keycloak "completed". */
  completedOnly?: boolean;
  /** Refuse serviceDelete for template-created services, modelling #80's survivor. */
  refuseTemplateServiceDelete?: boolean;
  /**
   * Make `serviceUpdate` answer with the OLD name and change nothing. Not invented: it is the measured shape of
   * this API's silent no-op (`serviceInstanceUpdate` on an environment with no instance returns `true` and places
   * nothing, E25), and a rename is only safe if the provider checks the name back rather than trusting the call.
   */
  renameDoesNothing?: boolean;
  /** Model a partial delete: projectDelete answers true but the project remains readable (#111). */
  keepProjectAfterDelete?: boolean;
  refuseProjectDelete?: boolean;
  workspaceReadFailsAfterDelete?: boolean;
  /** Fail the first N serviceDelete calls for template services, to test the retry. */
  templateDeleteFailures?: number;
  /** Model a scheduled capture arriving for each newly enabled schedule. */
  simulateScheduledBackup?: boolean;
  /** Model the managed Postgres template's attached data volume. */
  simulateDatabaseVolume?: boolean;
}

interface MockService { id: string; projectId: string; name: string }
/**
 * The variables a Railway Postgres template actually creates, read from `environment.config` on the live
 * service provisioned for platfolio's own deployment (2026-11-12). Values are redacted by the API -- names are
 * all that is available, and all that a name-existence check needs.
 *
 * The double carries them because #198 added that check: a mock with an empty variable set would either refuse
 * every wiring or verify nothing, and the point is that a typo surfaces as `reference-output-missing` rather
 * than as a service that cannot find its database.
 */
export const TEMPLATE_DATABASE_VARIABLES = [
  'DATABASE_URL', 'DATABASE_PUBLIC_URL', 'PGDATA', 'PGDATABASE', 'PGHOST', 'PGPASSWORD', 'PGPORT', 'PGUSER',
  'POSTGRES_DB', 'POSTGRES_PASSWORD', 'POSTGRES_USER', 'RAILWAY_DEPLOYMENT_DRAINING_SECONDS',
  'RUNTIME_LOCK_WAIT_SECONDS', 'SSL_CA_CERT_DAYS', 'SSL_CERT_DAYS', 'SSL_REQUIRE',
] as const;

/**
 * `deploymentId` is the identity the double hands back for `latestDeployment { id }`. The provider compares it
 * before and after a redeploy to answer `verified` from observation instead of from the mutations own boolean,
 * so a double without an identity would make every redeploy assertion vacuous.
 */
interface MockInstance { instanceId: string; limits?: { cpu: number; memoryMB: number; memoryBytes: number }; settledDomains?: boolean | undefined; verifiedDomains?: boolean | undefined; status: string | null; image: string; numReplicas: number; domains: string[]; polls: number; variables: Set<string>; deploymentId?: string; deployedDigest?: string | undefined }

export class RailwayMock implements RailwayTransport, RailwayCredentialSource {
  readonly endpoint = RAILWAY_ENDPOINT;
  readonly placementWorkspaces = new Map<string, { id: string; name: string }>();
  readonly projects = new Map<string, { id: string; name: string; description: string; workspaceId: string; deletedAt?: string }>();
  readonly environments = new Map<string, { id: string; projectId: string; name: string }>();
  readonly services = new Map<string, MockService>();
  readonly instances = new Map<string, MockInstance>();
  /**
   * Environment-scoped variables, keyed `${environmentId}:${name}` -- what Railway calls a shared variable.
   * Kept separate from service variables on purpose: the provider must write the value HERE and then attach it,
   * and a double that merged the two would let a one-call implementation pass every assertion while leaving a
   * credential the declaring service cannot read.
   */
  readonly sharedVariables = new Map<string, string>();
  /**
   * Service variable values, kept so a later write can be compared against them.
   *
   * This is a deliberate, bounded breach of the rule platfolio enforces on ITSELF: the real provider holds
   * the value and diffs against it, and a double that cannot do that cannot be used to test the claim "the
   * provider decides whether a value changed". It is confined here -- in the transport fake, in memory, never
   * serialised, never reachable from `environment.config` (which stays value-redacted) or from
   * `variables()` (which still throws). The provider under test never reads it back; it only writes.
   */
  readonly variableValues = new Map<string, string>();
  /** Which services see each environment-scoped variable: `${environmentId}:${name}` -> serviceIds. */
  readonly sharedAttachments = new Map<string, Set<string>>();
  readonly tokens = new Map<string, { id: string; projectId: string; environmentId: string; name: string }>;
  readonly buckets = new Map<string, { id: string; name: string; projectId: string }>();
  readonly certRetries: string[] = [];
  /** Hosts the availability check refuses, so a test can prove the create is never attempted. */
  readonly takenDomains = new Set<string>();
  readonly domainCreates: string[] = [];
  /** Template deploys recorded so tests can assert the composed name and the grant used. */
  volumes: { id: string; projectId: string; name: string; serviceId: string; environmentId: string; mountPath: string; pendingDeletion?: boolean }[] = [];
  readonly volumeBackups = new Map<string, { id: string; name: string; createdAt: string; expiresAt: string; scheduleId?: string }[]>();
  readonly backupSchedules = new Map<string, { id: string; kind: string; retentionSeconds: number }[]>();
  /** How many template-created services are still hidden (diagnostics for tests). */
  hiddenServiceCount(): number { return this.hiddenServices.size; }
  /** Services hidden until read N times, so single-shot lookups fail as they do live (#77). */
  private readonly hiddenServices = new Map<string, number>();
  readonly templateServiceIds = new Set<string>();
  private templateDeleteAttempts = new Map<string, number>();
  readonly templateDeploys: { templateId: string; serviceName: string; credentialKind: string }[] = [];
  /**
   * Every successful `serviceUpdate` that changed a name, in order. The legacy-shape path is a rename rather
   * than a recreate, so what a test has to see is WHICH row moved from WHICH name to WHICH name: the final
   * name set alone cannot distinguish "the row holding production's data was renamed" from "that row was
   * deleted and a fresh one created under the same name", and those are opposite claims about data.
   *
   * `at` is the position in `operations` when the rename landed. Reference expressions are expanded by the
   * provider AT WRITE TIME (measured: docs/research/railway-token-and-sealing-2026-11-08.md), so "the rename
   * happened before the reference was written" is the property that decides whether the rewritten value points
   * at the service that now exists. Ordering is the whole claim, so it is recorded rather than inferred from
   * two separately ordered arrays.
   */
  readonly renames: { id: string; from: string; to: string; at: number }[] = [];
  /**
   * Every `environmentCreate` input, in order. A test asserts against this that platfolio never creates an
   * environment from a source (D57) -- the double still implements the source, because the real API does, and
   * recording the call is how "we stopped doing that" stays checked instead of merely unfashionable.
   */
  readonly environmentCreates: { name: string; sourceEnvironmentId?: string }[] = [];

  deploys = 0;
  readonly operations: string[] = [];
  /**
   * Every variable write, with WHERE it landed. A reference expression like `${{app-db.DATABASE_URL}}` is only
   * proof of isolation when you know which service in which environment received it, and a flat name/value log
   * could not say (D57). Values are the ones the test itself wrote -- this double holds no real credentials.
   */
  /**
   * `at` is the position in `operations` when the write landed. A rename only fixes a reference expression if
   * the rewrite happens AFTER it -- Railway expands the expression at write time -- so ordering between a
   * `serviceUpdate` and a `variableUpsert` is an assertion a test has to be able to make, not a property it
   * has to infer from two separately ordered arrays.
   */
  readonly writtenVariables: { name: string; value: string; environmentId: string; serviceId?: string; skipDeploys?: boolean; at: number }[] = [];
  readonly denied: string[] = [];
  private sequence = 0;

  private readonly workspaceToken = 'mock-workspace-token-AAAAAAAAAAAAAAAAAAAA';
  private readonly projectToken = 'mock-project-token-BBBBBBBBBBBBBBBBBBBBBBBB';
  private readonly options: Required<Pick<MockOptions, 'secretsPresent' | 'settleAfter' | 'outcome' | 'completedOnly'>> & MockOptions;

  constructor(options: MockOptions = {}) {
    // Every option has to be listed here: the normalization below silently drops unknown keys, which is how
    // templateNeverReveals looked "ignored" -- the guard was correct and never received the flag. A double
    // that drops its own configuration is the same failure class as a stub that passes vacuously.
    this.options = {
      simulateScheduledBackup: options.simulateScheduledBackup ?? false,
      simulateDatabaseVolume: options.simulateDatabaseVolume ?? false,
      verifiedRoutingFor: options.verifiedRoutingFor ?? [],
      completedOnly: options.completedOnly ?? false,
      allowWorkspaceServiceActions: options.allowWorkspaceServiceActions ?? false,
      templateRevealAfter: options.templateRevealAfter ?? 2,
      templateNeverReveals: options.templateNeverReveals ?? false,
      refuseTemplateServiceDelete: options.refuseTemplateServiceDelete ?? false,
      renameDoesNothing: options.renameDoesNothing ?? false,
      // Not a whitelist entry: the constructor rebuilds options, and a flag left out here is silently
      // undefined -- the exact bug that once made a test vacuous. Any new option must be threaded through.
      keepProjectAfterDelete: options.keepProjectAfterDelete ?? false,
      refuseProjectDelete: options.refuseProjectDelete ?? false,
      workspaceReadFailsAfterDelete: options.workspaceReadFailsAfterDelete ?? false,
      templateDeleteFailures: options.templateDeleteFailures ?? 0,
      secretsPresent: options.secretsPresent ?? true,
      settleAfter: options.settleAfter ?? 1,
      outcome: options.outcome ?? 'SUCCESS',
      ...(options.buckets ? { buckets: options.buckets } : {}),
    };
  }

  // --- credential source ---------------------------------------------------------------------

  async workspace(): Promise<RailwayCredential> {
    return { kind: 'workspace', token: this.workspaceToken };
  }

  async forEnvironment(projectId: string, environment: string): Promise<RailwayCredential> {
    // Mint lazily, exactly like the broker-backed implementation would.
    const environmentId = this.findEnvironmentId(projectId, environment);
    const name = `platfolio-managed-${environment}`;
    if (!environmentId) throw new Error(`no environment "${environment}" in project "${projectId}"`);
    const existing = [...this.tokens.values()].find((t) => t.projectId === projectId && t.environmentId === environmentId && t.name === name);
    if (!existing) {
      this.tokens.set(`tok-${this.sequence}`, { id: `tok-${this.sequence}`, projectId, environmentId, name });
      this.sequence += 1;
    }
    return { kind: 'project', token: this.projectToken };
  }

  // --- transport -----------------------------------------------------------------------------

  /**
   * The measured deployment semantics of a variable write.
   *
   * Evidence: docs/research/railway-variable-value-redeploy-2026-11-15.md (our own api-staging).
   *   A  skipDeploys:true, value changed  -> no deployment in 120s
   *   B  skipDeploys omitted, changed    -> Railway started one on its own
   *   D  skipDeploys omitted, identical  -> no deployment
   * So the restart is the PROVIDER'S decision, made against the value it holds. The double reproduces that
   * decision rule, not a constant: always-deploy would let a suppressing provider look correct, and
   * never-deploy would make the refresh path untestable.
   */
  private applyMeasuredDeploySemantics(
    environmentId: string,
    serviceId: string,
    name: string,
    value: string,
    skipDeploys: boolean,
  ): void {
    const key = `${environmentId}:${serviceId}:${name}`;
    const prior = this.variableValues.get(key);
    const changed = prior !== undefined && prior !== value;
    this.variableValues.set(key, value);
    if (skipDeploys || !changed) return;
    const instance = this.instances.get(`${environmentId}:${serviceId}`);
    if (!instance) return;
    this.deploys += 1;
    instance.deploymentId = `dep-${String(this.deploys)}`;
    instance.status = 'DEPLOYING';
    instance.polls = 0;
  }

  private deployTemplateService(input: { projectId: string; environmentId: string; templateId: string },
    spec: { name?: string; source?: { image?: string }; variables?: Record<string, { defaultValue?: string }>;
      volumeMounts?: Record<string, { mountPath: string }> }) {
    if (spec.source?.image?.includes('postgres') && 'networking' in spec) {
      throw new Error('Managed database template must omit public ingress');
    }
    const name = spec.name ?? 'Postgres';
    this.templateDeploys.push({ templateId: input.templateId, serviceName: name, credentialKind: 'workspace' });
    if (!this.projects.has(input.projectId)) throw new Error('railway templateDeployV2: project not found [NOT_FOUND]');
    // Same project-unique name rule as serviceCreate (measured), because a template deploy creates a service
    // too: a provider that asked for a second `app-db` would get a refusal live and a second database here.
    const clash = [...this.services.values()].find((s) => s.projectId === input.projectId && s.name === name);
    if (clash) throw new Error(`railway templateDeployV2: A service named "${name}" already exists in this project [UNPROCESSABLE]`);
    const serviceId = `svc-${this.sequence++}`;
    this.services.set(serviceId, { id: serviceId, name, projectId: input.projectId });
    // Measured: a template deploy provisions AND deploys on its own -- the instance came up
    // DEPLOYING and reached SUCCESS without any serviceInstanceDeploy call from us.
    this.instances.set(`${input.environmentId}:${serviceId}`, {
      instanceId: `inst-${this.sequence++}`,
      status: 'DEPLOYING',
      image: spec.source?.image ?? '',
      deploymentId: `template-dep-${serviceId}`,
      deployedDigest: spec.source?.image?.split('@')[1] ?? `sha256:${'0'.repeat(64)}`,
      numReplicas: 1,
      domains: [],
      polls: 0,
      // The measured template variables are merged in (#198): reference outputs are checked against
      // what the provider can actually see, and an empty set here would make the check vacuous.
      variables: new Set([...Object.keys(spec.variables ?? {}), ...TEMPLATE_DATABASE_VARIABLES]),
    });
    this.templateServiceIds.add(serviceId);
    const mounts = Object.values(spec.volumeMounts ?? {});
    if (!mounts.length && this.options.simulateDatabaseVolume && spec.source?.image?.includes('postgres')) {
      mounts.push({ mountPath: '/var/lib/postgresql/data' });
    }
    for (const { mountPath } of mounts) this.volumes.push({
      id: 'volume-' + this.sequence++, projectId: input.projectId, environmentId: input.environmentId, serviceId, name: name + '-data', mountPath,
    });
    for (const [key, entry] of Object.entries(spec.variables ?? {})) {
      if (entry.defaultValue !== undefined) this.variableValues.set(input.environmentId + ':' + serviceId + ':' + key, entry.defaultValue);
    }
    this.hiddenServices.set(serviceId, this.options.templateNeverReveals ? Number.MAX_SAFE_INTEGER : (this.options.templateRevealAfter ?? 2));
  }

  async graphql<T>(args: { query: string; variables?: Record<string, unknown>; credential: RailwayCredential; operation: string }): Promise<T> {
    const { credential } = args;
    const operation = ({
      installationServices: 'environment.serviceInstances',
      'app custom domain status': 'environment.serviceInstances',
      'attach app custom domain': 'customDomainCreate',
    } as Record<string, string>)[args.operation] ?? args.operation;
    this.operations.push(`${operation}:${credential.kind}`);
    const v = args.variables ?? {};

    // The measured authorization split. Getting this wrong is how a provider "works" against a fake and
    // fails on the first real call.
    const needsProject = ['serviceCreate', 'serviceInstanceUpdate', 'serviceInstanceLimits', 'serviceInstanceLimitsUpdate', 'variableUpsert', 'variableCollectionUpsert', 'variableDelete', 'serviceInstanceDeploy', 'environment.serviceInstances', 'environment.config', 'serviceDomainCreate', 'serviceDomainUpdate', 'customDomainCreate', 'customDomainIssueCertificate', 'sharedVariableConfigure'];
    const needsWorkspace = ['projects', 'project', 'projectCreate', 'projectUpdate', 'projectDelete', 'projectScheduleDelete', 'projectScheduleDeleteForce', 'project.appRemoval', 'project.environments', 'environmentCreate', 'project.services', 'projectTokenCreate', 'projectTokens', 'projectTokenDelete', 'serviceDelete', 'project.buckets', 'bucketCreate', 'project.bucketsList'];
    if (needsProject.includes(operation) && credential.kind !== 'project' && !this.options.allowWorkspaceServiceActions) {
      this.denied.push(operation);
      throw new Error(`railway ${operation}: Not Authorized [INTERNAL_SERVER_ERROR]`);
    }
    if (needsWorkspace.includes(operation) && credential.kind !== 'workspace') {
      this.denied.push(operation);
      throw new Error(`railway ${operation}: Not Authorized [INTERNAL_SERVER_ERROR]`);
    }
    /**
     * The real API rejects unknown input fields at validation, which is how E25 caught `isPrivate` in
     * `environmentCreate` -- a field invented confidently enough to pass every test the mock was asked to
     * answer. These allowlists come from live introspection; extend them deliberately, never by deleting.
     */
    const inputFields: Record<string, string[]> = {
      projectCreate: ['name', 'workspaceId', 'isPublic', 'description', 'defaultEnvironmentName', 'prDeploys', 'isMonorepo', 'repo', 'runtime'],
      projectUpdate: ['name', 'description', 'isPublic', 'baseEnvironmentId', 'prDeploys', 'botPrEnvironments', 'focusedPrEnvironments'],
      templateDeployV2: ['environmentId', 'existingRootServiceId', 'projectId', 'serializedConfig', 'stageOnly', 'templateId', 'workspaceId'],
      environmentCreate: ['projectId', 'name', 'sourceEnvironmentId', 'skipInitialDeploys', 'applyChangesInBackground', 'ephemeral', 'stageInitialChanges'],
      projectTokenCreate: ['projectId', 'environmentId', 'name'],
      serviceCreate: ['projectId', 'environmentId', 'name', 'source', 'templateId', 'templateServiceId', 'variables', 'branch', 'icon', 'registryCredentials'],
      // Captured from the introspected schema, not guessed: `Mutation.serviceUpdate(id: String!, input:
      // ServiceUpdateInput!)` returns `Service!`, and `ServiceUpdateInput` has exactly two fields -- `icon` and
      // `name`. That is why a rename is a SERVICE-level operation: `ServiceInstanceUpdateInput` carries no
      // `name` at all, and `ServiceInstance` has `serviceId`/`serviceName` but no name of its own.
      serviceUpdate: ['icon', 'name'],
      serviceInstanceUpdate: ['numReplicas', 'healthcheckPath', 'healthcheckTimeout', 'source', 'startCommand', 'buildCommand', 'preDeployCommand', 'region', 'restartPolicyType', 'sleepApplication', 'watchPatterns', 'cronSchedule', 'dockerfilePath', 'buildpacks', 'nixpacksPlan', 'registryCredentials'],
      variableUpsert: ['projectId', 'environmentId', 'serviceId', 'name', 'value', 'skipDeploys'],
      variableCollectionUpsert: ['projectId', 'environmentId', 'serviceId', 'variables', 'replace', 'skipDeploys'],
      variableDelete: ['projectId', 'environmentId', 'serviceId', 'name'],
      // Captured from `SharedVariableConfigureInput`: there is NO value field here, only which services the
      // already-written environment-scoped variable is enabled or disabled for. Any provider that treats this
      // call as the write is wrong, and the double refuses it rather than quietly agreeing.
      sharedVariableConfigure: ['projectId', 'environmentId', 'name', 'enabledServiceIds', 'disabledServiceIds'],
      serviceDomainCreate: ['environmentId', 'serviceId', 'targetPort'],
      serviceDomainUpdate: ['environmentId', 'serviceId', 'serviceDomainId', 'domain', 'targetPort'],
      customDomainCreate: ['projectId', 'environmentId', 'serviceId', 'domain', 'targetPort'],
      serviceInstanceLimitsUpdate: ['environmentId', 'serviceId', 'memoryGB', 'vCPUs'],
    };
    /**
     * Which input fields the API REQUIRES, per operation. Captured from live introspection: every field of
     * `SharedVariableConfigureInput` is NON_NULL, including BOTH `enabledServiceIds` and `disabledServiceIds` --
     * so an attachment call that omits the empty second list is not a shorthand, it is an invalid mutation.
     *
     * This map exists because the allowlist above can only reject names that ARE present. It happily accepted
     * the omission my provider code shipped, and the live API answered `Variable "$input" got invalid value`:
     * a double that agrees with a wrong assumption is worse than no double, because it converts a bug into
     * evidence. Requiredness is the other half of a schema, and I had only modelled half of it.
     */
    const requiredFields: Record<string, string[]> = {
      sharedVariableConfigure: ['projectId', 'environmentId', 'name', 'enabledServiceIds', 'disabledServiceIds'],
      // From the same captured introspection: `EnvironmentCreateInput` requires projectId and name and NOTHING
      // else -- `sourceEnvironmentId` is optional, which is the schema's own answer to the claim that a second
      // environment has to be made from a first one (D57). A provider that stops passing a source must still be
      // able to create the environment.
      environmentCreate: ['projectId', 'name'],
    };

    const inputKey = ['projectCreate', 'projectUpdate', 'environmentCreate', 'projectTokenCreate', 'serviceCreate', 'serviceUpdate', 'serviceInstanceUpdate', 'variableUpsert', 'variableCollectionUpsert', 'variableDelete', 'serviceDomainCreate', 'serviceDomainUpdate', 'customDomainCreate', 'serviceInstanceLimitsUpdate', 'sharedVariableConfigure', 'templateDeployV2'].includes(operation) ? 'input' : null;
    if (inputKey) {
      const allowed = inputFields[operation];
      const payload = (v[inputKey] ?? {}) as Record<string, unknown>;
      const unknown = allowed ? Object.keys(payload).filter((k) => !allowed.includes(k)) : [];
      if (unknown.length) throw new Error(`railway ${operation}: Field ${JSON.stringify(unknown[0])} is not defined by ${operation} input (the real API rejects this)`);
      // Requiredness, for operations whose captured input is all-NON_NULL. The name allowlist above cannot
      // catch an omission, and an omission is what the live API threw on: my double validated my own
      // misreading rather than the provider, which is how a bug becomes evidence.
      const missing = (requiredFields[operation] ?? []).filter((k) => payload[k] === undefined);
      if (missing.length) {
        throw new Error(`railway ${operation}: Field ${JSON.stringify(missing[0])} of type String! is not defined. Expected a value (the real API rejects an absent NON_NULL input field)`);
      }
    }

    // Guard the class of bug E26 exposed: mutations returning an OBJECT are rejected by the real API
    // unless they select a subfield. The mock used to accept the query and never notice.
    const objectReturning = ['projectCreate', 'environmentCreate', 'serviceCreate', 'projectUpdate', 'serviceUpdate', 'serviceDomainCreate', 'customDomainCreate', 'sharedVariableConfigure'];
    // Match the *field's* own closing paren, not the mutation's variable list -- a first version used
    // `/\)\s*\{/`, which the outer `mutation (...) {` always satisfied, so the guard could not fail.
    const fieldSelection = new RegExp(`${operation}\\s*\\([^)]*\\)\\s*\\{`);
    if (objectReturning.includes(operation) && !fieldSelection.test(args.query)) {
      throw new Error(`railway ${operation}: Field must have a selection of subfields (the real API rejects this at validation)`);
    }

    if (operation === 'variables' || operation === 'variables.unrendered') {
      throw new Error('railway mock: variables() returns secret values and must never be called by a provider');
    }

    switch (operation) {
      case 'projects': {
        if (this.options.workspaceReadFailsAfterDelete && this.operations.includes('projectDelete:workspace')) {
          throw new Error('Railway workspace inventory timed out');
        }
        const workspaceId = v.workspaceId as string;
        const nodes = [...this.projects.values()].filter((p) => p.workspaceId === workspaceId).map((project) => ({
          ...project,
          environments: { edges: [...this.environments.values()].filter(({ projectId }) => projectId === project.id).map((node) => ({ node })) },
        }));
        return { projects: { edges: nodes.map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } } as T;
      }
      case 'project': {
        const found = [...this.projects.values()].find((p) => p.id === (v.id as string));
        return { project: found ? { ...found, environments: { edges: [...this.environments.values()]
          .filter(({ projectId }) => projectId === found.id).map((node) => ({ node })) } } : null } as T;
      }
      case 'project.appRemoval': {
        const id = v.id as string;
        const project = this.projects.get(id);
        const page = (rows: { id: string }[]) => ({
          edges: rows.map(({ id }) => ({ node: { id } })), pageInfo: { hasNextPage: false },
        });
        return { project: project ? { ...project, deletedAt: project.deletedAt ?? null,
          environments: page([...this.environments.values()].filter(({ projectId }) => projectId === id)),
          services: page([...this.services.values()].filter(({ projectId }) => projectId === id)),
          volumes: page(this.volumes.filter(({ projectId }) => projectId === id)),
          buckets: page([...this.buckets.values()].filter(({ projectId }) => projectId === id)),
        } : null } as T;
      }
      case 'project.placement': {
        const found = this.projects.get(v.id as string);
        return { project: found ? { ...found, workspace: this.placementWorkspaces.get(found.workspaceId) ?? null } : null } as T;
      }
      case 'projectCreate': {
        const input = v.input as { name: string; workspaceId: string; description?: string; defaultEnvironmentName?: string };
        if (!input.name.length || input.name.length > 32) {
          throw new Error('railway projectCreate: Project names must be between 1 and 32 characters [BAD_USER_INPUT]');
        }
        if ([...this.projects.values()].some((p) => p.workspaceId === input.workspaceId && p.name === input.name)) {
          throw new Error('railway projectCreate: name already exists in workspace [BAD_USER_INPUT]');
        }
        const id = `proj-${this.sequence++}`;
        this.projects.set(id, { id, name: input.name, workspaceId: input.workspaceId, description: input.description ?? '' });
        const environmentId = `env-${this.sequence++}`;
        this.environments.set(environmentId, { id: environmentId, projectId: id, name: input.defaultEnvironmentName ?? 'production' });
        return { projectCreate: { id } } as T;
      }
      case 'projectUpdate': {
        const project = this.projects.get(v.id as string);
        const input = v.input as { description?: string };
        if (project && input.description !== undefined) project.description = input.description;
        return { projectUpdate: project ? { id: project.id } : null } as T;
      }
      case 'projectScheduleDelete': {
        const project = this.projects.get(v.id as string);
        if (!project || this.options.refuseProjectDelete) return { projectScheduleDelete: false } as T;
        project.deletedAt = '2026-05-01T12:00:00Z';
        return { projectScheduleDelete: true } as T;
      }
      case 'projectScheduleDeleteForce':
        if (!this.projects.get(v.id as string)?.deletedAt) return { projectScheduleDeleteForce: false } as T;
        // Fall through to the same project teardown as an ordinary deletion.
      case 'projectDelete': {
        if (this.options.refuseProjectDelete) return { [operation]: false } as T;
        if (!this.options.keepProjectAfterDelete) {
          const id = v.id as string;
          this.projects.delete(id);
          this.volumes = this.volumes.filter((volume) => volume.projectId !== id);
          for (const [bucketId, bucket] of this.buckets) {
            if (bucket.projectId === id) this.buckets.delete(bucketId);
          }
          for (const [serviceId, service] of this.services) {
            if (service.projectId === id) this.services.delete(serviceId);
          }
          for (const [environmentId, environment] of this.environments) {
            if (environment.projectId !== id) continue;
            this.environments.delete(environmentId);
            for (const key of this.instances.keys()) {
              if (key.startsWith(`${environmentId}:`)) this.instances.delete(key);
            }
          }
        }
        return { [operation]: true } as T;
      }
      case 'deploymentRemove': {
        const instance = [...this.instances.values()].find(({ deploymentId }) => deploymentId === v.id);
        if (!instance) return { deploymentRemove: false } as T;
        instance.status = 'REMOVED';
        return { deploymentRemove: true } as T;
      }
      case 'environment.removableDeployments': {
        const edges = [...this.instances].filter(([key]) => key.startsWith(`${String(v.environmentId)}:`))
          .map(([key, instance]) => ({ node: {
            id: instance.instanceId,
            serviceId: key.slice(String(v.environmentId).length + 1),
            source: { image: instance.image },
            activeDeployments: [],
            latestDeployment: instance.deploymentId ? { id: instance.deploymentId, status: instance.status } : null,
          } }));
        return { environment: { serviceInstances: { edges, pageInfo: { hasNextPage: false, endCursor: null } } } } as T;
      }
      case 'project.environments': {
        if (!this.projects.has(v.projectId as string)) throw new Error(`railway project.environments: Project not found [INTERNAL_SERVER_ERROR]`);
        const projectId = v.projectId as string;
        const nodes = [...this.environments.values()].filter((e) => e.projectId === projectId).map((node) => ({ node }));
        return { project: { environments: { edges: nodes, pageInfo: { hasNextPage: false } } } } as T;
      }
      case 'environmentCreate': {
        const input = v.input as { projectId: string; name: string; sourceEnvironmentId?: string };
        const id = `env-${this.sequence++}`;
        this.environments.set(id, { id, projectId: input.projectId, name: input.name });
        // Recorded so a test can hold the provider to the rule: platfolio never creates an environment from a
        // source, because the source's services -- including its database -- arrive with it (D57).
        this.environmentCreates.push({ name: input.name, ...(input.sourceEnvironmentId ? { sourceEnvironmentId: input.sourceEnvironmentId } : {}) });
        if (input.sourceEnvironmentId) {
          // Kept because the live API does this, not because platfolio asks for it. Measured on our own project
          // when staging was created from production: the duplicated environment's `api` and `main` carried the
          // SAME service ids as production's, and staging's api then timed out on a DSN that pointed at a
          // database it does not own. So the copy is faithful -- including the part that makes it dangerous:
          // the serviceId travels, only the instance is new.
          for (const [key, instance] of this.instances) {
            if (!key.startsWith(`${input.sourceEnvironmentId}:`)) continue;
            const cloneKey = `${id}:${key.split(':')[1]}`;
            // A duplicated environment gets its OWN instances -- reusing the source's id made readState
            // report two services with one externalId, which is the duplicate the conformance suite is
            // right to reject.
            this.instances.set(cloneKey, { ...instance, instanceId: `inst-${this.sequence++}`, variables: new Set(instance.variables), status: null, polls: 0 });
          }
        }
        return { environmentCreate: { id } } as T;
      }
      case 'project.volumes': {
        if (!this.projects.has(v.projectId as string)) throw new Error(`railway project.volumes: Project not found [INTERNAL_SERVER_ERROR]`);
        const projectId = v.projectId as string;
        return { project: { volumes: { edges: this.volumes.filter((x) => x.projectId === projectId).map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } } } as T;
      }
      case 'volumeCreate': {
        const input = v.input as { projectId: string; environmentId: string; serviceId: string, mountPath: string };
        if (!this.services.has(input.serviceId)) throw new Error('railway volumeCreate: unknown service [NOT_FOUND]');
        if (!this.instances.has(`${input.environmentId}:${input.serviceId}`)) {
          // The captured schema makes `VolumeInstance.environmentId` NON_NULL: a volume instance belongs to one
          // environment's service. Attaching one where the service does not run is not a thing the API does, and
          // a double that allowed it would let a shared disk pass as per-environment storage (D57).
          throw new Error('railway volumeCreate: service has no instance in this environment [NOT_FOUND]');
        }
        const id = `vol-${String(this.sequence).padStart(4, '0')}`;
        this.sequence += 1;
        // Named like the real API, which derives `<service>-volume` and ignores whatever label the plan used.
        // The double used to invent `volume-<id>`, and that difference is what made a match-by-name provider
        // path look fine in CI and be dead code against production. With per-environment services the derived
        // name differs per environment too, which is the honest consequence of the naming rule.
        const owner = this.services.get(input.serviceId);
        const volumeName = `${owner?.name ?? 'orphan'}-volume`;
        this.volumes.push({ id, projectId: input.projectId, name: volumeName, serviceId: input.serviceId, environmentId: input.environmentId, mountPath: input.mountPath });
        return { volumeCreate: { id, name: volumeName } } as T;
      }
      case 'environment.retainedVolumes':
        return { environment: { volumeInstances: {
          edges: this.volumes.filter(({ environmentId }) => environmentId === v.environmentId)
            .map(({ id, pendingDeletion }) => ({ node: { volumeId: id, isPendingDeletion: pendingDeletion ?? false } })),
          pageInfo: { hasNextPage: false, endCursor: null },
        } } } as T;
      case 'volumeInstance': {
        const volume = this.volumes.find(({ id }) => 'attachment-' + id === v.id);
        if (!volume) return { volumeInstance: null } as T;
        return { volumeInstance: { ...volume, id: v.id, volumeId: volume.id, serviceId: volume.serviceId || null,
          isPendingDeletion: volume.pendingDeletion ?? false } } as T;
      }
      case 'environment.volumeInstances': {
        // Scoped to the ENVIRONMENT, not to the project: `VolumeInstance.environmentId` is NON_NULL, so asking
        // what is mounted here must not answer with what is mounted somewhere else. The double used to filter
        // by project, which made production's surviving disk visible to staging's re-attach path.
        const environmentId = v.environmentId as string;
        const attachments = this.volumes.filter((volume) => volume.environmentId === environmentId);
        const offset = Number(v.after ?? 0);
        const end = offset + 50;
        return {
          environment: {
            volumeInstances: {
              edges: attachments.slice(offset, end).map((x) => ({
                node: { id: 'attachment-' + x.id, volumeId: x.id, serviceId: x.serviceId || null, mountPath: x.mountPath,
                  volume: { name: x.name }, isPendingDeletion: x.pendingDeletion ?? false },
              })),
              pageInfo: { hasNextPage: end < attachments.length, endCursor: end < attachments.length ? String(end) : null },
            },
          },
        } as T;
      }
      case 'volumeInstanceUpdate': {
        const input = v.input as { serviceId: string; mountPath: string };
        const target = this.volumes.find((x) => x.id === v.volumeId);
        if (!target) throw new Error('railway volumeInstanceUpdate: no such volume [NOT_FOUND]');
        // Read-back must change what the next query reports, or this double cannot tell an applied re-attach
        // from the silent `true` that Railway itself returns for an unplaced instance.
        target.serviceId = input.serviceId;
        target.mountPath = input.mountPath;
        return { volumeInstanceUpdate: true } as T;
      }
      case 'volumeInstanceBackupList':
        return { volumeInstanceBackupList: [...this.volumeBackups.get(String(v.volumeInstanceId)) ?? []] } as T;
      case 'volumeInstanceBackupCreate': {
        const volume = String(v.volumeInstanceId);
        if (!this.volumes.some(({ id }) => 'attachment-' + id === volume)) throw new Error('No such volume attachment');
        const id = 'backup-' + this.sequence++;
        const createdAt = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 6 * 86_400_000).toISOString();
        this.volumeBackups.set(volume, [...this.volumeBackups.get(volume) ?? [], { id, name: String(v.name), createdAt, expiresAt }]);
        return { volumeInstanceBackupCreate: { workflowId: id } } as T;
      }
      case 'volumeInstanceBackupScheduleList':
        return { volumeInstanceBackupScheduleList: [...this.backupSchedules.get(String(v.volumeInstanceId)) ?? []] } as T;
      case 'volumeInstanceBackupScheduleUpdate': {
        const volume = String(v.volumeInstanceId);
        if (!this.volumes.some(({ id }) => 'attachment-' + id === volume)) throw new Error('No such volume attachment');
        const retention: Record<string, number> = { DAILY: 6, WEEKLY: 27, MONTHLY: 89 };
        const current = this.backupSchedules.get(volume);
        const schedules = (v.kinds as string[]).map((kind) => current?.find((entry) => entry.kind === kind) ??
          ({ id: 'schedule-' + this.sequence++, kind, retentionSeconds: retention[kind]! * 86_400 }));
        this.backupSchedules.set(volume, schedules);
        if (this.options.simulateScheduledBackup) for (const schedule of schedules) {
          if (current?.includes(schedule)) continue;
          const now = Date.now();
          const backup = { id: 'backup-' + this.sequence++, name: 'Scheduled', scheduleId: schedule.id,
            createdAt: new Date(now).toISOString(), expiresAt: new Date(now + schedule.retentionSeconds * 1000).toISOString() };
          this.volumeBackups.set(volume, [...this.volumeBackups.get(volume) ?? [], backup]);
        }
        return { volumeInstanceBackupScheduleUpdate: true } as T;
      }
      case 'volumeDelete': {
        const volumeId = v.volumeId as string;
        const volumesBefore = this.volumes.length;
        this.volumes = this.volumes.filter((x) => x.id !== volumeId);
        if (this.volumes.length === volumesBefore) throw new Error('railway volumeDelete: no such volume [NOT_FOUND]');
        return { volumeDelete: true } as T;
      }
      case 'project.services': {
        if (!this.projects.has(v.projectId as string)) throw new Error(`railway project.services: Project not found [INTERNAL_SERVER_ERROR]`);
        const projectId = v.projectId as string;
        // Async provisioning modelled honestly (#77): a template-created service is invisible until it has
        // been read a few times, so a provider that lists once, immediately, gets nothing and must wait.
        // Decrement is per read, so a very large counter is effectively "never" -- but the never-reveals
        // flag is absolute, because a counter that a fast poll loop could drain would make the stuck case
        // depend on machine speed, which is not a test anybody can trust.
        for (const [id, remaining] of [...this.hiddenServices]) {
          if (this.options.templateNeverReveals) continue;
          const left = remaining - 1;
          if (left <= 0) this.hiddenServices.delete(id);
          else this.hiddenServices.set(id, left);
        }
        const visible = [...this.services.values()].filter((s) => s.projectId === projectId && !this.hiddenServices.has(s.id));
        const nodes = visible.map((node) => ({ node: { id: node.id, name: node.name } }));
        return { project: { services: { edges: nodes } } } as T;
      }
      case 'serviceCreate': {
        const input = v.input as { projectId: string; environmentId: string; name: string; source?: { image: string } };
        // Measured against the live API: a name the project already holds is REFUSED, whatever environment the
        // call names -- `A service named "api" already exists in this project`. The double used to accept the
        // call and hand back the existing service, which is how a provider could "place" a second environment's
        // api by pointing it at production's service and still pass every test. Names are the only thing that
        // keeps two environments' services apart (D57), so the double enforces the one fact that makes the rule
        // necessary.
        const clash = [...this.services.values()].find((s) => s.projectId === input.projectId && s.name === input.name);
        if (clash) throw new Error(`railway serviceCreate: A service named "${input.name}" already exists in this project [UNPROCESSABLE]`);
        const id = `svc-${this.sequence++}`;
        this.services.set(id, { id, projectId: input.projectId, name: input.name });
        this.instances.set(`${input.environmentId}:${id}`, {
          instanceId: `inst-${this.sequence++}`,
          status: null,
          image: input.source?.image ?? '',
          numReplicas: 1,
          domains: [],
          polls: 0,
          variables: new Set(this.options.secretsPresent ? ['STRIPE_WEBHOOK_SECRET'] : []),
        });
        return { serviceCreate: { id } } as T;
      }
      case 'serviceUpdate': {
        const input = v.input as { name?: string; icon?: string };
        const service = this.services.get(v.id as string);
        if (!service) throw new Error('railway serviceUpdate: service not found [NOT_FOUND]');
        // The measured silent no-op, in this mutation's shape: the call answers, the object comes back, and the
        // name did not move. A provider that trusts the call rather than the answer provisions on top of a row
        // that never changed.
        if (this.options.renameDoesNothing) return { serviceUpdate: { id: service.id, name: service.name } } as T;
        if (input.name !== undefined && input.name !== service.name) {
          // DERIVED, not measured for this mutation: service names are unique per project (measured against
          // `serviceCreate` and `templateDeployV2`), and the uniqueness is a property of the project's service
          // set rather than of the call that changes it, so a rename onto a held name cannot be accepted. The
          // provider refuses before ever asking, so no test depends on this refusal -- it exists so that a
          // future change which DID rely on the API to arbitrate fails here instead of passing on an
          // assumption. Uniqueness on rename has not been observed on the live API and must not be quoted as
          // if it had.
          const clash = [...this.services.values()].find((s) => s.projectId === service.projectId && s.name === input.name);
          if (clash) throw new Error(`railway serviceUpdate: A service named "${input.name}" already exists in this project [UNPROCESSABLE]`);
          this.renames.push({ id: service.id, from: service.name, to: input.name, at: this.operations.length });
          service.name = input.name;
        }
        return { serviceUpdate: { id: service.id, name: service.name } } as T;
      }
      case 'serviceInstanceUpdate': {
        const key = `${v.environmentId}:${v.serviceId}`;
        const instance = this.instances.get(key);
        const input = v.input as { numReplicas?: number; source?: { image?: string }; healthcheckPath?: string };
        // Measured in E25: the real API returns true for an environment that has no instance and
        // creates nothing. A mock that threw NOT_FOUND hid exactly that, so it now reproduces the
        // silent no-op and the provider has to detect it on its own.
        if (!instance) return { serviceInstanceUpdate: true } as T;
        if (input.numReplicas !== undefined) instance.numReplicas = input.numReplicas;
        if (input.source?.image) instance.image = input.source.image;
        return { serviceInstanceUpdate: true } as T;
      }
      case 'serviceInstanceLimits': {
        const instance = this.instances.get(`${v.environmentId}:${v.serviceId}`);
        if (!instance?.limits) throw new Error('railway serviceInstanceLimits: no limits [NOT_FOUND]');
        return { serviceInstanceLimits: { containers: { cpu: instance.limits.cpu, memoryBytes: instance.limits.memoryBytes, pidLimit: 1000 } } } as T;
      }
      case 'serviceInstanceLimitsUpdate': {
        const lim = v.input as { environmentId: string; serviceId: string };
        const key = `${lim.environmentId}:${lim.serviceId}`;
        const instance = this.instances.get(key);
        if (!instance) throw new Error('railway serviceInstanceLimitsUpdate: no instance [NOT_FOUND]');
        const input = v.input as { memoryGB?: number; vCPUs?: number };
        const memoryGB = input.memoryGB ?? 0;
        instance.limits = { cpu: input.vCPUs ?? 0, memoryMB: Math.round(memoryGB * 1024), memoryBytes: Math.round(memoryGB * 1e9) };
        return { serviceInstanceLimitsUpdate: true } as T;
      }
      case 'template': {
        // Keyed by CODE, the authorized read for public catalog entries (#75). The double accepted the
        // id only because I chose it, which is how a wrong lookup passed every offline test.
        const code = v.code as string;
        if (code !== 'postgresql') throw new Error('railway template: not found [NOT_FOUND]');
        return {
          template: {
            id: 'c27544e8-a7e7-450d-9314-bdaa25c734aa',
            serializedConfig: {
              services: {
                '36d08c1e-1bcb-4de6-a199-3749dc83dff3': {
                  name: 'Postgres',
                  source: { image: 'ghcr.io/ncontiero/postgres-ssl:18.6', type: 'image' },
                  variables: { POSTGRES_PASSWORD: { isSensitive: true, generateValue: true } },
                  networking: { tcpProxies: { 5432: {} } },
                },
              },
            },
          },
        } as T;
      }
      case 'templateDeployV2': {
        // Measured: a workspace-grant operation that provisions asynchronously.
        if (credential.kind !== 'workspace') throw new Error('railway templateDeployV2: Bad Access [UNPROCESSABLE]');
        const input = v.input as { templateId: string; serializedConfig: { services: Record<string, { name?: string; source?: { image?: string }; variables?: Record<string, unknown> }> }; projectId: string; environmentId: string };
        const specs = Object.values(input.serializedConfig.services) as Array<{
          name?: string; source?: { image?: string }; variables?: Record<string, { defaultValue?: string }>;
          volumeMounts?: Record<string, { mountPath: string }>;
        }>;
        for (const spec of specs) this.deployTemplateService(input, spec);
        const name = specs[0]?.name ?? 'Postgres';
        return { templateDeployV2: { operationId: `op-${name}`, workflowId: `deployTemplate/${input.projectId}/mock` } } as T;
      }
      case 'customDomainAvailable': {
        const domain = v.domain as string;
        if (this.takenDomains.has(domain)) {
          return { customDomainAvailable: { available: false, message: `"${domain}" is already attached to another project` } } as T;
        }
        return { customDomainAvailable: { available: true, message: 'Available' } } as T;
      }
      case 'customDomainIssueCertificate': {
        const id = v.id as string;
        if (!id.startsWith('cdom-')) throw new Error('railway customDomainIssueCertificate: domain not found [NOT_FOUND]');
        this.certRetries.push(id);
        for (const instance of this.instances.values()) {
          if (instance.domains.some((d) => `cdom-${d}` === id)) { instance.verifiedDomains = true; instance.settledDomains = true; }
        }
        return { customDomainIssueCertificate: true } as T;
      }
      case 'variableCollectionUpsert':
      case 'variableDelete': {
        const input = v.input as { environmentId: string; serviceId: string; name: string; variables: Record<string, string>; replace: boolean; skipDeploys: boolean };
        const instance = this.instances.get(`${input.environmentId}:${input.serviceId}`);
        if (!instance) throw new Error('No service in this environment');
        if (operation === 'variableDelete') {
          return { variableDelete: instance.variables.delete(input.name) } as T;
        }
        if (input.replace) instance.variables.clear();
        for (const [name, value] of Object.entries(input.variables)) {
          instance.variables.add(name);
          this.writtenVariables.push({ name, value, serviceId: input.serviceId, environmentId: input.environmentId,
            skipDeploys: input.skipDeploys, at: this.operations.length });
          this.applyMeasuredDeploySemantics(input.environmentId, input.serviceId, name, value, input.skipDeploys);
        }
        return { variableCollectionUpsert: true } as T;
      }
      case 'variableUpsert': {
        const input = v.input as { environmentId: string; serviceId?: string; name: string; value: string; skipDeploys?: boolean };
        // Railway defaults this to false, and the default is the whole story (see
        // applyMeasuredDeploySemantics): an UNSUPPRESSED write whose value differs starts a deployment, and
        // an unsuppressed write of the identical value does not. Measured 2026-11-15 against our own
        // api-staging, arms A/B/D. A double that ignored the flag would let the provider be tested against
        // a fiction.
        const skip = input.skipDeploys === true;
        // Omitting serviceId is exactly how Railway distinguishes a shared variable from a service one.
        if (!input.serviceId) {
          if (!this.environments.has(input.environmentId)) throw new Error('railway variableUpsert: no environment [NOT_FOUND]');
          this.sharedVariables.set(`${input.environmentId}:${input.name}`, input.value);
          this.writtenVariables.push({ name: input.name, value: input.value, environmentId: input.environmentId, skipDeploys: skip, at: this.operations.length });
          return { variableUpsert: true } as T;
        }
        const instance = this.instances.get(`${input.environmentId}:${input.serviceId}`);
        if (!instance) throw new Error('railway variableUpsert: no instance [NOT_FOUND]');
        instance.variables.add(input.name);
        this.writtenVariables.push({ name: input.name, value: input.value, environmentId: input.environmentId, serviceId: input.serviceId, skipDeploys: skip, at: this.operations.length });
        this.applyMeasuredDeploySemantics(input.environmentId, input.serviceId, input.name, input.value, skip);
        return { variableUpsert: true } as T;
      }
      case 'sharedVariableConfigure': {
        const input = v.input as { environmentId: string; name: string; enabledServiceIds?: string[]; disabledServiceIds?: string[] };
        const key = `${input.environmentId}:${input.name}`;
        if (!this.sharedVariables.has(key)) {
          // The real API cannot attach a variable that was never written at this scope. Modelling the refusal is
          // what stops a provider calling configure alone and describing that as delivery.
          throw new Error(`railway sharedVariableConfigure: no shared variable "${input.name}" in this environment [NOT_FOUND]`);
        }
        const attached = this.sharedAttachments.get(key) ?? new Set<string>();
        for (const id of input.disabledServiceIds ?? []) attached.delete(id);
        for (const id of input.enabledServiceIds ?? []) attached.add(id);
        this.sharedAttachments.set(key, attached);
        return { sharedVariableConfigure: { id: `sv-${this.sequence++}` } } as T;
      }
      case 'environment.config': {
        const environmentId = v.environmentId as string;
        const services: Record<string, { variables: Record<string, { value: null }> }> = {};
        for (const [key, instance] of this.instances) {
          if (!key.startsWith(`${environmentId}:`)) continue;
          const serviceId = key.split(':')[1]!;
          // What the service actually sees: its own variables PLUS every environment-scoped variable attached to
          // it. Values stay redacted exactly as the real API does, and a shared variable that was written but
          // never attached is deliberately absent -- that is the failure a correct delivery has to avoid.
          const visible = new Set(instance.variables);
          for (const [sharedKey, attached] of this.sharedAttachments) {
            if (!sharedKey.startsWith(`${environmentId}:`)) continue;
            if (attached.has(serviceId)) visible.add(sharedKey.slice(environmentId.length + 1));
          }
          services[serviceId] = { variables: Object.fromEntries([...visible].map((name) => [name, { value: null }])) };
        }
        return { environment: { config: { services } } } as T;
      }
      case 'serviceInstanceDeploy': {
        const key = `${v.environmentId}:${v.serviceId}`;
        const instance = this.instances.get(key);
        if (!instance) throw new Error('railway serviceInstanceDeploy: no instance [NOT_FOUND]');
        this.deploys += 1;
        instance.polls = 0;
        // A fresh deployment identity per deploy, as the real API gives one (measured against our own staging
        // service on 2026-11-15: `deployments(input:)` returns a distinct id and createdAt per restart).
        // Without it, a provider that verifies a restart by comparing deployment identity could never see
        // movement and would answer `verified: false` for a restart that did happen -- the mirror image of the
        // failure that matters more, which is answering `true` for one that did not.
        instance.deploymentId = `dep-${String(this.deploys)}`;
        instance.deployedDigest = instance.image.split('@')[1];
        instance.status = 'DEPLOYING';
        return { serviceInstanceDeploy: true } as T;
      }
      case 'environment.serviceInstances': {
        const environmentId = v.environmentId as string;
        const nodes: unknown[] = [];
        for (const [key, instance] of this.instances) {
          if (!key.startsWith(`${environmentId}:`)) continue;
          instance.polls += 1;
          if (instance.status === 'DEPLOYING' && instance.polls > this.options.settleAfter) {
          instance.status = this.options.outcome;
          // Domains go live with the deployment, as they do on Railway -- before that, syncStatus is
          // CREATING and the provider must report pending rather than issued.
          if (this.options.outcome === 'SUCCESS') instance.settledDomains = true;
        }
          // A duplicated instance has NO latestDeployment in the real API (measured in E25), so the double
          // must not invent PENDING: that made "never deployed" look identical to "deploying", and the
          // provider then waited forever instead of starting the deployment a clone actually needs.
          const svc = this.services.get(key.split(':')[1]!);
          nodes.push({
            node: {
              id: instance.instanceId,
              serviceId: key.split(':')[1],
              serviceName: svc?.name,
              numReplicas: instance.numReplicas,
              source: instance.image ? { image: instance.image } : null,
              latestDeployment: instance.deploymentId
                ? { status: instance.status, id: instance.deploymentId, meta: { imageDigest: instance.deployedDigest } } : null,
              // What is actually RUNNING. The real API returns this (measured 2026-11-12 on our own
              // deployment: a service whose process had exited still showed an older SUCCESS deployment as
              // active), and a mock that always invented an active deployment would let the provider keep
              // mapping "finished" to "live" forever. `completedOnly` simulates the exit-0 case.
              activeDeployments: instance.status === 'SUCCESS' && this.options.completedOnly === false
                ? [{ status: 'SUCCESS', id: instance.deploymentId }]
                : [],
              // Mirrors the measured API: custom status is an object, service syncStatus an enum.
              domains: {
                // Records mirror Railway's disclosure: a routing host that is NOT the service hostname,
                // an ownership TXT pair outside dnsRecords, and REQUIRES_UPDATE until the domain settles.
                customDomains: instance.domains.filter((d) => !d.endsWith('.up.railway.app')).map((domain) => {
                  // Nothing is published by the mock, so the honest default is "not yet verified":
                  // a fresh attach must look like work the tenant still has to do.
                  const verified = instance.verifiedDomains === true;
                  const routed = verified || this.options.verifiedRoutingFor?.includes(domain);
                  const label = domain.split('.')[0] ?? domain;
                  const zone = domain.split('.').slice(-2).join('.');
                  return {
                    id: `cdom-${domain}`,
                    domain,
                    syncStatus: instance.settledDomains ? 'ACTIVE' : 'CREATING',
                    status: {
                      verified,
                      certificateStatus: verified ? 'CERTIFICATE_STATUS_TYPE_VALID' : 'CERTIFICATE_STATUS_TYPE_VALIDATING_OWNERSHIP',
                      verificationDnsHost: `_railway-verify.${label}`,
                      verificationToken: `railway-verify=${'a'.repeat(64)}`,
                      dnsRecords: [{
                        fqdn: domain, hostlabel: label, zone,
                        recordType: 'DNS_RECORD_TYPE_CNAME',
                        requiredValue: 'verify-target.up.railway.app',
                        ...(routed ? { currentValue: 'verify-target.up.railway.app' } : {}),
                        status: routed ? 'DNS_RECORD_STATUS_PROPAGATED' : 'DNS_RECORD_STATUS_REQUIRES_UPDATE',
                        purpose: 'DNS_RECORD_PURPOSE_TRAFFIC_ROUTE',
                      }],
                    },
                  };
                }),
                serviceDomains: instance.domains.filter((d) => d.endsWith('.up.railway.app')).map((domain) => ({ id: `sdom-${domain}`, domain, syncStatus: instance.settledDomains ? 'ACTIVE' : 'CREATING' })),
              },
            },
          });
          void svc;
        }
        return { environment: { id: environmentId, projectId: this.environments.get(environmentId)?.projectId, serviceInstances: { edges: nodes, pageInfo: { hasNextPage: false } } } } as T;
      }
      case 'serviceDomainUpdate': {
        const input = v.input as { environmentId: string; serviceId: string; serviceDomainId: string; domain: string };
        const instance = this.instances.get(`${input.environmentId}:${input.serviceId}`);
        const index = instance?.domains.findIndex((host) => `sdom-${host}` === input.serviceDomainId) ?? -1;
        const taken = [...this.instances.values()].some(({ domains }) => domains.includes(input.domain));
        if (!instance || index < 0 || taken) return { serviceDomainUpdate: false } as T;
        instance.domains[index] = input.domain;
        return { serviceDomainUpdate: true } as T;
      }
      case 'serviceDomainCreate': {
        const input = v.input as { environmentId: string; serviceId: string };
        const instance = this.instances.get(`${input.environmentId}:${input.serviceId}`);
        instance?.domains.push(`service-${input.serviceId}.up.railway.app`);
        return { serviceDomainCreate: { id: `dom-${this.sequence++}`, domain: `service-${input.serviceId}.up.railway.app` } } as T;
      }
      case 'customDomainCreate': {
        this.domainCreates.push(String((v.input as { domain?: string }).domain ?? ''));
        const input = v.input as { environmentId: string; serviceId: string; domain: string };
        const instance = this.instances.get(`${input.environmentId}:${input.serviceId}`);
        instance?.domains.push(input.domain);
        return { customDomainCreate: { id: `dom-${this.sequence++}`, domain: input.domain } } as T;
      }
      case 'customDomainDelete': {
        for (const instance of this.instances.values()) {
          instance.domains = instance.domains.filter((host) => `cdom-${host}` !== v.id);
        }
        return { customDomainDelete: true } as T;
      }
      case 'serviceDelete': {
        // Measured, and narrower than my first version of this rule. A template-created database is refused
        // while its volume exists; an ORDINARY service with an attached volume deletes fine (probed 2026-11-10:
        // `hibernate-a` deleted with its volume intact and the volume survived). The double used to refuse
        // every attached volume, which encoded an over-generalisation from one database case and would have
        // made the provider's blanket volumes-first ordering look like a requirement instead of a caution.
        if (this.templateServiceIds.has(v.id as string) && this.volumes.some((x) => x.serviceId === v.id)) {
          throw new Error('railway serviceDelete: Problem processing request [UNPROCESSABLE]');
        }
        if (this.options.refuseTemplateServiceDelete && this.templateServiceIds.has(v.id as string)) {
          throw new Error('railway serviceDelete: Bad Access for template-created service [FORBIDDEN]');
        }
        // Measured live: deleting a template-created database exceeded the 25s request deadline, so the
        // double can fail the first attempts and let the retry succeed (#80).
        const attempts = (this.templateDeleteAttempts.get(v.id as string) ?? 0) + 1;
        this.templateDeleteAttempts.set(v.id as string, attempts);
        if (attempts <= (this.options.templateDeleteFailures ?? 0)) {
          throw new Error('railway transport: serviceDelete failed to reach the API (TimeoutError) [NETWORK]');
        }
        const key = `${v.environmentId}:${v.id}`;
        this.instances.delete(key);
        const service = this.services.get(v.id as string);
        const siblings = [...this.instances.keys()].filter((k) => k.endsWith(`:${v.id}`));
        if (service && siblings.length === 0) this.services.delete(v.id as string);
        return { serviceDelete: true } as T;
      }
      case 'project.buckets': {
        if (!this.projects.has(v.projectId as string)) throw new Error(`railway project.buckets: Project not found [INTERNAL_SERVER_ERROR]`);
        const ids = (this.options.buckets ?? []).map((id) => ({ node: { id } }));
        return { project: { buckets: ids.length ? { edges: ids } : null } } as T;
      }
      case 'bucketCreate': {
        const input = v.input as { projectId: string; environmentId: string; name: string };
        const id = `bkt-${this.sequence++}`;
        this.buckets.set(id, { id, name: input.name, projectId: input.projectId });
        return { bucketCreate: { id, name: input.name } } as T;
      }
      case 'project.bucketsList': {
        const nodes = [...this.buckets.values()].filter(({ projectId }) => projectId === v.projectId)
          .map(({ id, name }) => ({ node: { id, name } }));
        return { project: { buckets: { edges: nodes } } } as T;
      }
      case 'projectTokenCreate': {
        const input = v.input as { projectId: string; environmentId: string; name: string };
        this.tokens.set(`tok-${this.sequence}`, { id: `tok-${this.sequence}`, projectId: input.projectId, environmentId: input.environmentId, name: input.name });
        this.sequence += 1;
        return { projectTokenCreate: this.projectToken } as T;
      }
      case 'projectTokens': {
        const nodes = [...this.tokens.values()].filter((t) => t.projectId === (v.projectId as string)).map((node) => ({ node }));
        return { projectTokens: { edges: nodes } } as T;
      }
      case 'projectTokenDelete': {
        this.tokens.delete(v.id as string);
        return { projectTokenDelete: true } as T;
      }
      default:
        throw new Error(`railway mock: unhandled operation "${operation}" — extend the mock deliberately, never silently`);
    }
  }

  private findEnvironmentId(projectId: string, environment: string): string | null {
    return [...this.environments.values()].find((e) => e.projectId === projectId && e.name === environment)?.id ?? null;
  }

  /** Convenience for tests that want to assert on the applied shape. */
  instanceFor(plan: InfraPlan, environment: string, service: string): MockInstance | undefined {
    const project = [...this.projects.values()].find((p) => p.name === `platfolio-${plan.instanceId}`);
    const environmentId = project ? this.findEnvironmentId(project.id, environment) : null;
    const svc = [...this.services.values()].find((s) => s.name === service);
    if (!environmentId || !svc) return undefined;
    return this.instances.get(`${environmentId}:${svc.id}`);
  }
}

/** Types re-exported so tests read the same shapes the provider returns. */
export type { ApplyResult, StateSnapshot };
