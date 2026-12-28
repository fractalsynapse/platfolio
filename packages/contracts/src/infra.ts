import { z } from 'zod';
import type { SecretPresence } from './secret-writer.ts';

/**
 * The `infra.provider` capability: everything platfolio needs from an infrastructure provider, and
 * nothing it should not have. This module is API-stable (see packages/contracts/api.json); provider
 * implementations import these types and never the framework.
 *
 * Two rules are structural, not advisory:
 *  - Plans and state carry secret **names** only. There is no field in any schema here that can hold a
 *    secret value, so an implementation cannot accidentally receive one (invariant 1 in
 *    docs/design/00-target-architecture.md).
 *  - Every operation is named in OPERATIONS, which is what the conformance suite, the API baseline and
 *    the drift check all key off.
 */

export const CONTRACT_NAME = 'infra.provider' as const;
// D59: the version is DERIVED, never declared. `check-contracts.ts --update` computes it from the
// public-surface diff recorded in packages/contracts/api.json and writes it into the generated file
// below; `check-contracts.ts` without --update reproduces that file from the baseline or fails.
// There is deliberately no version literal in this source tree to edit by hand.
export { CONTRACT_VERSION } from './generated/contract-version.ts';

/** Operations a provider must implement to claim this contract. (Which version they claim it AT is derived -- see CONTRACT_VERSION above, D59.) */
export const OPERATIONS = [
  'describe',
  'validatePlan',
  'applyPlan',
  'readState',
  'deleteInstance',
  // Secret delivery (D53) and its presence read. Both are advertised, so a driver that lacks one is
  // discoverable from `describe()` instead of failing at the first attempt.
  'putSecretValue',
  'secretPresence',
  // The refresh verb (D48). Named here because a provider that cannot restart a service must be discoverable
  // the same way: the API answers 501 from `describe()`, not from a failed attempt.
  'redeploy',
] as const;

export type Operation = (typeof OPERATIONS)[number];

/** Thrown by an implementation that knowingly does not support an operation. */
export class ProviderUnsupported extends Error {
  readonly unsupported = true;
  readonly operation: Operation;
  constructor(operation: Operation, detail?: string) {
    super(`infra.provider operation "${operation}" is not implemented by this provider${detail ? `: ${detail}` : ''}`);
    this.name = 'ProviderUnsupported';
    this.operation = operation;
  }
}

/** Thrown when a provider confirms there is no hosting project for the instance. */
export class HostingProjectNotFound extends Error {
  constructor(instanceId: string) {
    super(`No hosting project for instance "${instanceId}"`);
    this.name = 'HostingProjectNotFound';
  }
}

export class ContractMismatch extends Error {
  readonly contractMismatch = true;
  readonly found: string;
  readonly required: string;
  constructor(found: string, required: string) {
    super(`provider contract ${found} does not satisfy required range ${required}`);
    this.name = 'ContractMismatch';
    this.found = found;
    this.required = required;
  }
}

/* ------------------------------------------------------------------ data shapes */

const HostSchema = z
  .string()
  .min(1)
  .refine((host) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(host), {
    message: 'host must be a lowercase FQDN without scheme, port or wildcard',
  });

const NameSchema = z
  .string()
  .min(1)
  .refine((v) => /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/i.test(v), { message: 'names use letters, digits, dot, underscore, hyphen' });

export const HostingProviderIdSchema = z.string().max(64).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const SecretRefSchema = z.object({
  /** Secret name only. A value here is a validation error by construction. */
  name: NameSchema,
  /** Where the value is resolved from; never a platfolio-held value. */
  source: z.enum(['preserve', 'shared-variable', 'resource', 'platform-internal', 'customer-held']),
  required: z.literal(false).optional(),
});

/**
 * Narrow a plan's declared secret `source` to the two scopes a provider can actually write (D53).
 *
 * Single-sourced here, beside the enum, because both the control-plane handler and the deploy script need the
 * SAME answer and their agreement is a contract, not a coincidence: only `shared-variable` means "write at
 * environment scope and attach the declaring service". Every other source describes a value the tenant placed
 * somewhere already, or a reference the provider assembled, and when platfolio is asked to deliver one it
 * belongs to the service that reads it. Duplicated, the two call sites drift the first time the enum grows --
 * and the drift is invisible, because both versions still typecheck.
 */
export function secretWriteScope(source: string | undefined): 'service' | 'shared-variable' {
  return source === 'shared-variable' ? 'shared-variable' : 'service';
}

const PostgresIdentifier = z.string().max(63).regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/);

export const BundledPostgresSchema = z.strictObject({
  service: z.string().max(63).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  username: PostgresIdentifier,
  database: PostgresIdentifier,
});

export const ServicePlanSchema = z.object({
  name: NameSchema,
  image: z.string().min(1),
  /** Digest-pinned by the release job; ":latest" is rejected. */
  digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  command: z.string().optional(),
  /** Absent for private background workers with no HTTP listener. */
  port: z.number().int().min(1).max(65535).optional(),
  healthPath: z.string().startsWith('/').optional(),
  preDeployCommand: z.string().optional(),
  /** Owner-approved reservation. The binding worker places the inputs after a separate review. */
  sharedIdentity: z.literal(true).optional(),
  /** Same-environment dependency. Only the database service owns the Vault password. */
  bundledPostgres: BundledPostgresSchema.optional(),
  replicas: z.number().int().min(1),
  limits: z.object({ cpu: z.number().positive(), memoryMB: z.number().int().positive() }),
  env: z.array(z.object({ name: NameSchema, literal: z.string().optional() }).strict()),
  secrets: z.array(SecretRefSchema),
  references: z.array(z.object({ variable: NameSchema, database: NameSchema, output: NameSchema.optional() }).strict()).optional(),
});

export const DomainPlanSchema = z.object({
  host: HostSchema,
  service: NameSchema,
  port: z.number().int().positive(),
  /** TXT verification token expected at the tenant DNS, never a secret value. */
  verificationName: NameSchema,
});

export const ExistingVolumeSelectionSchema = z.strictObject({
  resourceId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/),
  service: NameSchema,
  mountPath: z.string().startsWith('/'),
});
export type ExistingVolumeSelection = z.infer<typeof ExistingVolumeSelectionSchema>;

/**
 * One environment of an instance, described completely: the provider provisions it from this declaration and
 * from nothing else.
 *
 * This schema used to carry `cloneFrom`, which placed a second environment by duplicating a first one. That was
 * wrong, and measured wrong on the live API: `environmentCreate` with a `sourceEnvironmentId` produced a staging
 * whose `api` and `main` carried the SAME service ids as production's, and staging's api then failed its
 * readiness check with `connect ETIMEDOUT` on the database URL. A duplicated environment receives the source's
 * database *configuration*, because a Railway service is project-level and the duplicate only copies the pointer
 * to it -- so a cloned database is not an isolated database, and no value of this field could make one. There is
 * therefore no cloning field here at all: every environment declares its own resources and the provider creates
 * them the way it creates production's (D57).
 */
export const EnvironmentPlanSchema = z.object({
  name: NameSchema,
  services: z.array(ServicePlanSchema).min(1),
  domains: z.array(DomainPlanSchema),
  databases: z.array(z.object({ name: NameSchema, kind: z.enum(['postgres', 'redis', 'mysql']) })),
  buckets: z.array(z.object({ name: NameSchema, region: NameSchema.optional() })),
  /**
   * Volumes outlive the service attached to them -- measured on the live API: `serviceDelete` left both
   * `postgres-volume` and `hibernate-a-volume` intact, and `volumeInstanceUpdate` re-attached a surviving
   * volume to a different service (verified by read-back). That is the hibernate pattern a tenant pays less
   * for, so `retention` states which side of the boundary platfolio respects: `instance` (default) is torn
   * down with the instance; `survive` is kept, attached to nothing, and reported as a survivor.
   *
   * Deletion is **scheduled, not immediate**: a successful `volumeDelete` sets `isPendingDeletion` with a
   * `deletedAt` roughly two days out while the volume stays listed. A caller that treats the mutation's
   * `true` as completion is reporting a fact the provider has not yet performed.
   */
  volumes: z.array(z.object({
    name: NameSchema,
    service: NameSchema,
    mountPath: ExistingVolumeSelectionSchema.shape.mountPath,
    existingVolumeId: ExistingVolumeSelectionSchema.shape.resourceId.optional(),
    sizeMB: z.number().int().positive().optional(),
    /**
     * Optional rather than defaulted: `InfraPlan` is the schema's *output* type, so a `.default()` here
     * would make every plan builder and fixture state retention explicitly. The provider treats absence as
     * `instance` at the point of use, where the decision is actually made.
     */
    retention: z.enum(['instance', 'survive']).optional(),
  })).optional(),
});

export function existingVolumeSelections(environment: Pick<z.infer<typeof EnvironmentPlanSchema>, 'volumes'>): ExistingVolumeSelection[] {
  return (environment.volumes ?? []).flatMap(({ existingVolumeId, service, mountPath }) =>
    existingVolumeId ? [{ resourceId: existingVolumeId, service, mountPath }] : []);
}

export const InfraPlanSchema = z.object({
  instanceId: NameSchema,
  teamId: NameSchema,
  provider: NameSchema,
  contract: z.string().min(1),
  /** Hash of the rendered desired state; the idempotency key across retries. */
  planHash: z.string().regex(/^[a-f0-9]{16,64}$/),
  manifestRef: z.object({ template: NameSchema, version: NameSchema }),
  environments: z.array(EnvironmentPlanSchema).min(1),
});

/**
 * A DNS record the provider asked for. Every value here comes from the provider's own disclosure and is
 * never derived: the routing target is the provider's host and is not computable from the service
 * hostname, which is why a synthesised record can never validate (D25).
 */
export const DnsRecordStateSchema = z.object({
  /** Short label as a DNS console usually asks for it (`probe`), not the FQDN. */
  host: z.string().min(1),
  fqdn: z.string().min(1),
  /** The zone the record belongs to, because `probe` in one zone is not `probe` in another. */
  zone: z.string().min(1),
  type: z.enum(['A', 'CNAME', 'TXT', 'NS']),
  /** What the provider says to publish. */
  value: z.string().min(1),
  /** What the provider currently observes; absent when it observes nothing. */
  current: z.string().optional(),
  status: z.enum(['requires-update', 'propagated', 'unspecified']),
  purpose: z.enum(['traffic', 'ownership', 'challenge', 'unspecified']),
});

export const DomainStateSchema = z.object({
  host: HostSchema,
  /** pending | verified | failed — mirrors the provider's own DNS/cert reporting. */
  dnsStatus: z.enum(['pending', 'verified', 'failed']),
  certificateStatus: z.enum(['pending', 'issued', 'failed']),
  /** Records the provider asked for, re-read on every poll: the set can grow after attach. */
  records: z.array(DnsRecordStateSchema).optional(),
  targetService: NameSchema,
});

export const HostedCustomDomainSchema = DomainStateSchema.omit({ targetService: true })
  .required({ records: true }).strict();
export type HostedCustomDomain = z.infer<typeof HostedCustomDomainSchema>;

export const ServiceStateSchema = z.object({
  name: NameSchema,
  environment: NameSchema,
  externalId: z.string().min(1),
  /** Provider deployment status, normalized. */
  status: z.enum(['pending', 'building', 'deploying', 'live', 'stopped', 'failed', 'crashed', 'sleeping', 'awaiting-approval', 'removed']),
  /**
   * What the provider literally said, kept beside the normalized value. Needed for the case found on our own
   * deployment: a Railway `SUCCESS` with nothing running behind it normalizes to `stopped`, and an operator
   * reading only `stopped` cannot tell whether the platform finished, crashed, or was never deployed.
   */
  rawStatus: z.string().optional(),
  deploymentId: z.string().min(1).optional(),
  deployedDigest: z.string().regex(/^sha256:[0-9a-f]{64}$/).optional(),
  image: z.string().min(1),
  numReplicas: z.number().int().min(0),
});

export const HostingPlacementSchema = z.strictObject({
  workspaceId: z.string().min(1).max(160),
  workspaceName: z.string().trim().min(1).max(120),
  projectName: z.string().trim().min(1).max(120),
});

export const StateSnapshotSchema = z.object({
  instanceId: NameSchema,
  projectExternalId: z.string().min(1),
  placement: HostingPlacementSchema.optional(),
  capturedAt: z.string().min(1),
  services: z.array(ServiceStateSchema),
  domains: z.array(DomainStateSchema.extend({
    /** The provider environment that serves this address, when observed. */
    environment: NameSchema.optional(),
  })),
  /** Provider-native ceilings the tenant is billed against; for display, never for billing. */
  ceilings: z.array(z.object({ name: NameSchema, cpu: z.number(), memoryMB: z.number() })),
});

export const ApplyResultSchema = z.object({
  instanceId: NameSchema,
  planHash: z.string().min(1),
  /** No step may report success without read-back evidence. */
  verified: z.boolean(),
  services: z.array(ServiceStateSchema),
  domains: z.array(DomainStateSchema),
  failures: z.array(z.object({ step: z.string().min(1), code: NameSchema, message: z.string().min(1) })),
  // Informational observations that do not contradict the plan. Kept separate from failures
  // on purpose: the first revision of the Railway provider recorded a placement fallback as a
  // failure, which made a correct apply report itself unverified. Notes must never downgrade a
  // claim quietly, and failures must never be demoted to notes to buy a green.
  notes: z.array(z.object({ step: z.string().min(1), code: NameSchema, message: z.string().min(1) })).optional(),
  noop: z.boolean(),
});

export const KEEP_DATA_FEATURE = 'keep-data-on-removal';
export const PINNED_RELEASE_REDEPLOY_FEATURE = 'redeploy-pinned-release';
export const managedPostgresOutputs = { connection_url: 'DATABASE_URL', host: 'PGHOST', port: 'PGPORT',
  database: 'POSTGRES_DB', username: 'POSTGRES_USER', password: 'POSTGRES_PASSWORD' } as const;

export const HostingRemovalSchema = z.object({ data: z.enum(['keep', 'wipe']) }).strict();
export type DeleteOptions = z.infer<typeof HostingRemovalSchema>;
export const HostingRemovalRequestSchema = HostingRemovalSchema.extend({ confirmation: z.string().optional() });

export const DeleteResultSchema = z.object({
  instanceId: NameSchema,
  removed: z.array(z.string().min(1)),
  /** Anything the provider could not remove; a non-empty list must fail the delete. */
  orphans: z.array(z.string().min(1)),
  /** Why a resource could not be removed. Orphans with no reason are unactionable (#80). */
  failures: z.array(z.object({ step: z.string().min(1), code: NameSchema, message: z.string().min(1) })).optional(),
  /**
   * #111: what left because the project did, rather than because we removed it. Kept distinct from both
   * `removed` and `orphans` because the three claims differ: "I deleted this", "this was taken along", and
   * "this is still reachable and nobody dealt with it". On Railway today a bucket and a template-created
   * database both land here -- there is no bucket delete mutation at all, and a database with a volume that
   * goes with its project was never individually deleted either.
   */
  releasedWithProject: z.array(z.string().min(1)).optional(),
  /**
   * Volumes deliberately left in place after a keep-data request. The plan can specify `retention: 'survive'`. Listed separately from
   * `removed` and `orphans` because the third meaning is different again: "we kept this on purpose". They are
   * also not free -- an unattached volume bills -- so the answer has to be visible to whoever asks.
   */
  retained: z.array(z.string().min(1)).optional(),
});

export const CapabilityInfoSchema = z.object({
  provider: NameSchema,
  contract: z.string().min(1),
  operations: z.array(z.enum(OPERATIONS)),
  /** Provider-specific optional features keyed by name, e.g. "volumes", "preview-environments". */
  features: z.array(NameSchema),
});

export type InfraPlan = z.infer<typeof InfraPlanSchema>;
export type StateSnapshot = z.infer<typeof StateSnapshotSchema>;
export type ApplyResult = z.infer<typeof ApplyResultSchema>;
export type DeleteResult = z.infer<typeof DeleteResultSchema>;
export type CapabilityInfo = z.infer<typeof CapabilityInfoSchema>;
export type ServicePlan = z.infer<typeof ServicePlanSchema>;
export type EnvironmentPlan = z.infer<typeof EnvironmentPlanSchema>;

/** Normalized validation output: located, machine-readable, no free-form-only errors. */
export const IssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  code: z.string().min(1),
  message: z.string().min(1),
});
export type Issue = z.infer<typeof IssueSchema>;

/* ------------------------------------------------------------------- interface */

/** Project provider-assigned ingress into optional exact names for human review. */
export type GeneratedDomainNamer = (team: string, app: string, environment: string,
  services: readonly string[], primary: string | undefined) => Readonly<Record<string, string>> | undefined;

export interface InfraProvider {
  /** The provider's identity and supported subset. Must not throw. */
  describe(): CapabilityInfo;
  /** Pure check: no writes, no external calls. Empty array means the plan is valid. */
  validatePlan(plan: InfraPlan): Issue[];
  nameGeneratedDomains?: GeneratedDomainNamer;
  /** Idempotent for the same planHash; must verify by read-back before reporting success. */
  applyPlan(plan: InfraPlan): Promise<ApplyResult>;
  /** Throw HostingProjectNotFound only when the provider confirms the project is absent. */
  readState(instanceId: string): Promise<StateSnapshot>;
  deleteInstance(instanceId: string): Promise<DeleteResult>;
  deleteInstance(instanceId: string, options: DeleteOptions): Promise<DeleteResult>;
  /**
   * Deliver one secret value into the tenant's own provider environment (D53). The value is a pass-through:
   * it is written and forgotten, never stored by platfolio, never echoed back, never logged. This is D34's
   * `client_secret` rule ("relay once, keep nothing") promoted to the product's secret path, and it is what
   * lets platfolio configure its OWN deployment through the same interface a tenant uses.
   *
   * Optional on the interface because a provider that cannot write configuration must say so through
   * `describe().operations` rather than pretend; the API answers 501 when the verb is absent.
   *
   * `refresh` answers the maintainer's actual question -- "updating secret values should update the services as
   * well" -- and its default is `suppress`, which is what every caller did before the question was asked. That
   * default is deliberate and is the honest one: the platform cannot know whether the VALUE differed (D4 forbids
   * reading it back), so it must not silently start restarting things on a write that changes nothing. With
   * `auto`, the write is sent WITHOUT `skipDeploys`, and the provider's own value diff decides: measured arm B
   * started a deployment for a changed value, arm D started nothing for an identical one. The platform does not
   * detect the change -- the provider does, on the side that holds the value -- and reports what happened.
   */
  putSecretValue?(input: {
    instanceId: string;
    environment: string;
    service: string;
    name: string;
    value: string;
    source?: 'service' | 'shared-variable';
    refresh?: 'suppress' | 'auto';
  }): Promise<SecretWriteResult>;

  /**
   * Presence only -- never the value. The provider itself redacts secret values on read (measured for
   * Railway: `{ value: null }` even moments after a write), which is why presence is the only honest read.
   */
  secretPresence?(input: { instanceId: string; environment: string; service: string; names: string[] }): Promise<Record<string, SecretPresence>>;
  /**
   * Redeploy one service, or every service in one environment, on an operator's decision (D48).
   *
   * This is NOT a re-run of `applyPlan`, and the distinction is the reason it exists. A plan whose content has
   * not changed is a NOOP by design -- the planHash matches the marker, coverage is complete, and the provider
   * correctly refuses to redeploy the world. Asking the apply path for a refresh would therefore either do
   * nothing or, worse, be made to do something by perturbing the plan hash, which is faking a configuration
   * change to get a restart.
   *
   * What the provider cannot answer is "did the value change?". Measured 2026-11-15
   * (docs/research/railway-variable-value-redeploy-2026-11-15.md): Railway starts a new deployment for a
   * variable VALUE change only when the write is not suppressed with `skipDeploys`, and an identical value does
   * not start one at all -- the diffing happens on their side, against the value they hold and we may never
   * read (D4). So `applyPlan` is already correct (it writes with `skipDeploys: true` and then deploys
   * deliberately, budgeted); the paths that write configuration WITHOUT a plan -- secret delivery, and any
   * variable an operator sets in the provider console -- are the ones that can leave a running container
   * holding an old value. This operation is how those cases are closed: not by detecting the change, but by
   * letting whoever knows about it ask for the restart.
   */
  redeploy?(input: { instanceId: string; environment: string; service?: string; expectedDeployment?: { projectId: string; deploymentId: string } }): Promise<RedeployResult>;
}

export type SecretWriteResult =
  | {
      ok: true;
      verified: boolean;
      /**
       * What the write did to the running service, when the caller asked for a refresh.
       *
       * `redeployed` is an OBSERVATION of a new deployment identity, never an inference from the write having
       * succeeded. `unchanged` is the measured behaviour worth naming: Railway compares the value it already
       * holds and starts nothing when the delivered value is identical, so re-delivering a credential is free
       * (docs/research/railway-variable-value-redeploy-2026-11-15.md, arm D). `unknown` means the read-back did
       * not answer -- an observation we could not make is reported as such rather than rounded to either
       * outcome, because a false "unchanged" would let a stale container look up to date.
       */
      refresh?: 'redeployed' | 'unchanged' | 'unknown';
    }
  | { ok: false; code: string; reason: string };

/**
 * The redeploy answer. `services` are PHYSICAL names (D57) in the order the provider acted on them, so the
 * result says which container was restarted rather than which logical service somebody named. `refused` and
 * `budgetSkipped` are separate because they are separate facts: "there is nothing there by that name" and "I
 * was not allowed to spend another deploy" must not collapse into one silent omission.
 */
export const RedeployResultSchema = z.object({
  instanceId: z.string().min(1),
  environment: z.string().min(1),
  services: z.array(z.string().min(1)),
  refused: z.array(z.object({ service: z.string().min(1), code: z.string().min(1), reason: z.string().min(1) }).strict()).default([]),
  budgetSkipped: z.array(z.string().min(1)).default([]),
  /** True when every named service was observed to have a fresh deployment after the calls. */
  verified: z.boolean(),
});
export type RedeployResult = z.infer<typeof RedeployResultSchema>;

// `SecretPresence` is imported, not re-declared: 'set' | 'missing' | 'unverifiable' already has one home in
// secret-writer.ts, and a second definition of the same three states is how two modules start disagreeing
// about what "we could not check" means.
export type { SecretPresence };

/**
 * Minimal semver range support for `"^1.0.0"`, `">=1.0.0 <2"`, `"1.x"` and `"*"`, enough for the
 * contract resolution rules in docs/design/10. Kept here so contracts, kernel and tests agree.
 */
export function satisfiesRange(version: string, range: string): boolean {
  const parse = (v: string): number[] => v.replace(/^v/, '').split('+')[0]!.split('-')[0]!.split('.').map((n) => Number(n) || 0);
  const [major, minor, patch] = parse(version);
  const cmp = (a: [number, number, number], b: [number, number, number]): number =>
    a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  const v: [number, number, number] = [major ?? 0, minor ?? 0, patch ?? 0];
  const trimmed = range.trim();
  if (trimmed === '*' || trimmed === 'x') return true;
  if (trimmed.startsWith('^')) {
    const base = parse(trimmed.slice(1));
    const b: [number, number, number] = [base[0] ?? 0, base[1] ?? 0, base[2] ?? 0];
    // npm caret semantics: ^1.2.3 := >=1.2.3 <2.0.0 ; ^0.9.0 := >=0.9.0 <0.10.0 ; ^0.0.3 := >=0.0.3 <0.0.4
    if (cmp(v, b) < 0) return false;
    if (b[0] > 0) return v[0] === b[0];
    if (b[1] > 0) return v[0] === 0 && v[1] === b[1];
    return v[0] === 0 && v[1] === 0 && v[2] === b[2];
  }
  return trimmed
    .split(/\s+/)
    .filter(Boolean)
    .every((clause) => {
      // Partial versions are allowed in comparators: "<2" means "<2.0.0".
      const m = clause.match(/^(>=|<=|>|<|=)?v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/);
      if (!m) return false;
      const op = m[1] ?? '=';
      const t: [number, number, number] = [Number(m[2]), Number(m[3] ?? 0), Number(m[4] ?? 0)];
      const c = cmp(v, t);
      return op === '>=' ? c >= 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : op === '<' ? c < 0 : c === 0;
    });
}

/**
 * Cross-field checks that no single-field schema can express. Shared by every provider on purpose:
 * duplicating these per implementation is how one provider ends up accepting a plan another rejects.
 */
export function managedDatabaseIssues(plan: InfraPlan, supported: readonly string[]): Issue[] {
  return plan.environments.flatMap((environment) => environment.databases
    .filter(({ kind }) => !supported.includes(kind))
    .map(({ name, kind }) => ({ path: ['environments', environment.name, 'databases', name],
      code: 'unsupported-database-kind', message: `This hosting provider cannot provision managed ${kind}.` })));
}

export function planIssues(plan: unknown): Issue[] {
  const parsed = InfraPlanSchema.safeParse(plan);
  if (!parsed.success) {
    return parsed.error.issues.map((i) => ({ path: i.path as (string | number)[], code: 'schema', message: i.message }));
  }
  const data = parsed.data;
  const issues: Issue[] = [];
  const names = data.environments.map((e) => e.name);
  if (new Set(names).size !== names.length) issues.push({ path: ['environments'], code: 'duplicate-environment', message: 'environment names must be unique' });
  for (const env of data.environments) {
    const services = new Map(env.services.map((s) => [s.name, s]));
    // Uniqueness of the DECLARED names, not of the resolved ones. The provider maps a logical name to a
    // physical service name deterministically (`{name}-{environment}`), so two declarations that differ can
    // never resolve to one service, and the only remaining way to ask for the same Railway service twice is
    // to declare the same logical name twice. That is reachable here and nowhere upstream: `spec.services` in
    // a manifest is a keyed map, so a rendered plan cannot carry it -- but `InfraPlan.services` is an ARRAY,
    // and this schema is exactly what the API and `plan/from-repository` hand to a provider. A plan is a
    // provider input in its own right, so the invariant is asserted at that boundary rather than inherited
    // from a renderer that happens to obey it.
    const serviceNames = env.services.map((s) => s.name);
    for (const name of new Set(serviceNames.filter((n, i) => serviceNames.indexOf(n) !== i))) {
      issues.push({ path: ['environments', env.name, 'services', name], code: 'duplicate-service', message: `service "${name}" is declared more than once in "${env.name}"` });
    }
    const databaseNames = env.databases.map((d) => d.name);
    for (const name of new Set(databaseNames.filter((n, i) => databaseNames.indexOf(n) !== i))) {
      issues.push({ path: ['environments', env.name, 'databases', name], code: 'duplicate-database', message: `database "${name}" is declared more than once in "${env.name}"` });
    }

    const databases = new Set(env.databases.map((d) => d.name));
    for (const service of env.services) {
      if (service.port === undefined && service.healthPath) {
        issues.push({ path: ['environments', env.name, 'services', service.name, 'healthPath'],
          code: 'health-port-required', message: 'An HTTP health check needs a declared container port.' });
      }
      const connection = service.bundledPostgres;
      if (connection) {
        const source = services.get(connection.service);
        if (!source || source === service || source.bundledPostgres || source.replicas !== 1 ||
            source.command || source.preDeployCommand || source.port !== 5432 ||
            source.env.some(({ name }) => ['PGPORT', 'POSTGRES_HOST_AUTH_METHOD', 'POSTGRES_INITDB_ARGS', 'POSTGRES_PASSWORD_FILE'].includes(name)) ||
            env.domains.some(({ service: exposed }) => exposed === source.name) ||
            !source.secrets.some(({ name, source: custody }) => name === 'POSTGRES_PASSWORD' &&
              (custody === 'preserve' || custody === 'customer-held')) ||
            (source.env.find(({ name }) => name === 'POSTGRES_USER')?.literal ?? 'postgres') !== connection.username ||
            (source.env.find(({ name }) => name === 'POSTGRES_DB')?.literal ?? connection.username) !== connection.database ||
            service.env.some(({ name }) => name === 'DATABASE_URL') ||
            service.secrets.some(({ name }) => name === 'DATABASE_URL') ||
            service.references?.some(({ variable }) => variable === 'DATABASE_URL')) {
          issues.push({ path: ['environments', env.name, 'services', service.name, 'bundledPostgres'],
            code: 'invalid-postgres-dependency', message: 'Use one private PostgreSQL service with its own declared Vault password and no other DATABASE_URL source.' });
        }
      }
      for (const reference of service.references ?? []) {
        if (!databases.has(reference.database)) {
          issues.push({ path: ['environments', env.name, 'services', service.name, 'references', reference.variable], code: 'unknown-database', message: `references database "${reference.database}" is not declared by "${env.name}"` });
        }
      }
    }
    for (const volume of env.volumes ?? []) {
      if (!services.has(volume.service)) {
        issues.push({ path: ['environments', env.name, 'volumes', volume.name, 'service'], code: 'unknown-service', message: `volume "${volume.name}" mounts into unknown service "${volume.service}"` });
      }
    }
    for (const d of env.domains) {
      const service = services.get(d.service);
      if (!service) {
        issues.push({ path: ['environments', env.name, 'domains', d.host], code: 'unknown-service', message: `domain targets service "${d.service}" which is not in environment "${env.name}"` });
      } else if (service.port === undefined) {
        issues.push({ path: ['environments', env.name, 'domains', d.host], code: 'domain-port-mismatch',
          message: `A domain needs a declared container port on service "${d.service}".` });
      }
    }
    for (const s of env.services) {
      for (const pair of s.env) {
        if (pair.literal === undefined) {
          issues.push({ path: ['environments', env.name, 'services', s.name, 'env', pair.name], code: 'empty-literal', message: 'non-secret env entry requires a literal value; secrets belong in secrets[] by name' });
        }
      }
    }
  }
  return issues;
}
