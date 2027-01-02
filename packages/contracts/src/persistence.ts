import type { MarketplaceCoverageInvoice, MarketplaceCoverageStatus } from './marketplace-coverage-billing.ts';
import type { ContributorRecognition, ContributorRecognitionProfile, ContributorRecognitionResult, ContributorRecognitionScope, ContributorRecognitionUpdate } from './contributor-recognition.ts';
import type { IntegrationState } from './integration-state.ts';
import type { CoverageChange, CoverageResult, CoverageScope, CoverageState, PublisherCoverageState } from './marketplace-coverage.ts';
import type { ApprovedHubMarketplacePublication, ApprovedHubMarketplaceSelection, TaggedComposeAutomation, ApprovedMarketplacePublication, ApprovedMarketplaceResult, ApprovedMarketplaceSelection, MarketplaceListingScope, MarketplaceListingAvailability, MarketplaceListingAvailabilityChange } from './marketplace-publication.ts';
import type { SpokeAcquiredRelease, SpokeAcquisitionRequest, SpokeAcquisitionReservation, SpokeRetentionOperation } from './spoke-acquisition.ts';
import type { AppEnvironmentCreate, AppEnvironmentDraft, AppEnvironmentWrite, AppEnvironmentWriteResult } from './app-environment.ts';
import type { AppDraft } from './app-draft.ts';
import type { MarketplaceReauthorization, MarketplaceReauthorizationRequest, MarketplaceReauthorizationRedemption } from './marketplace-reauthorization.ts';
import type { DevelopmentAllocation, DevelopmentContributorCapacity, DevelopmentContributorProfile, DevelopmentPeriod, DevelopmentPrice, DevelopmentSubscription } from './development-subscription.ts';
import type {
  MarketplacePlatformAcquisition, MarketplacePlatformAcquisitionInput, MarketplacePlatformAcquisitionRecord, MarketplacePlatformAlias, MarketplacePlatformCreation,
  MarketplaceCatalogPublication, RetainedCatalogRelease, CatalogRecoveryResult, MarketplacePlatformDescriptor, MarketplacePublishedPlatformRelease, MarketplacePublisherPlatform, MarketplaceReleasePublication,
} from './marketplace-release.ts';
import type { VerifiedMarketplaceInstall } from './marketplace-install.ts';
import type { InstallationJournal } from './installation-journal.ts';
import type { WorkspaceReviews } from './workspace-review.ts';
import type { TeamActivityQuery } from './team-activity.ts';
import type { AppDeployments, AppWorkEntry, AppWorkWindow } from './app-deployment.ts';
import type { AppBuilds } from './app-build.ts';
import type { SpokePublicationDrafts } from './spoke-publication-draft.ts';
import type { SetupOperations } from './setup-operation.ts';
import type { HubLinkRecords } from './hub-link.ts';
import type { PersonalNotifications } from './personal-notifications.ts';
import { z } from 'zod';
import type { IdentityClientTarget } from './shared-identity-execution.ts';
import { AttestationSchema, type Attestation } from './attestation.ts';
import { HostingProviderIdSchema } from './infra.ts';
import { CONTRACT_VERSION } from './generated/contract-version.ts';
import type { MarketplaceReleasePin, MarketplaceReleaseUpdateRecord } from './marketplace-release-update.ts';
import type { MarketplaceRecoveryCheckpoint } from './marketplace-recovery.ts';
import type { MarketplaceOfferRevision } from './marketplace-offer.ts';
import type { MarketplaceCheckout, MarketplaceCheckoutInput, MarketplaceOrder, MarketplaceOrderRecord, MarketplacePaymentEvent,
  MarketplacePaymentObservation, MarketplacePaymentWork, MarketplaceSellerBinding } from './marketplace-order.ts';

/**
 * The control plane's records (`Store`), as a capability rather than a table layout (D15: the kernel is the
 * only place that may know a driver; the app must not know SQL).
 *
 * The shape of this interface is tested by an in-memory double that passes the same conformance suite as the
 * Postgres implementation -- the rule of two (docs/design/10 § the seams). If the interface were accidentally
 * SQL-shaped it would read like transactions and row ids; it reads like the domain, because the double has to
 * satisfy it too.
 *
 * Two invariants are enforced by the schemas, not by discipline:
 *
 * - **No secret values, ever** (D4). A provider connection carries a tier and secret *names*; there is no
 *   field a credential could be put into, so "did we remember to redact" stops being a question.
 * - **Nothing timestamped or identified by callers.** Ids and `createdAt` are assigned by the store, so a
 *   client cannot forge its own audit trail.
 */

export const STORE_CONTRACT = 'control-plane.store';
/**
 * The store seam reports the project's DERIVED contract version (D59) -- it is not independently versioned,
 * so a surface change anywhere in this package moves it too.
 *
 * The `1.0.0` literal that used to sit here was stale by construction rather than merely duplicative: nothing
 * bumped it when this package's emitted surface changed, so the conformance suite compared an implementation
 * against a number that never moved while the contracts had gone to 2.0.0. A version that cannot move is not a
 * compatibility claim, it is a fossil.
 *
 * Typed `string` deliberately, for the second reason D59 found: a literal type publishes a version INTO the
 * emitted surface, so every future bump would classify as a removed declaration -- the gate flagging its own
 * arithmetic as breaking.
 */
export const STORE_CONTRACT_VERSION: string = CONTRACT_VERSION;

/** Names only. A `value` field is deliberately absent: adding one is a contract change, not a slip. */
export const SecretNameSchema = z.object({
  name: z.string().min(1).max(120).regex(/^[A-Z][A-Z0-9_]*$/, 'secret names are upper snake case, as GitHub requires'),
  source: z.enum(['preserve', 'tenant-set', 'generated']).default('preserve'),
  set: z.boolean().default(false),
}).strict();
export type SecretName = z.infer<typeof SecretNameSchema>;

/**
 * The one slug rule for anything that becomes a URL segment or a CLI argument (D45).
 *
 * Defined once and reused for team names and instance names, because this project has already paid for
 * parallel copies of a security-adjacent rule: two patterns drift, one driver enforces its version, and the
 * disagreement surfaces as data that cannot be addressed. The database mirrors it as a CHECK and the shared
 * suite asserts it against both drivers.
 */
export const SLUG_PATTERN = /^[a-z0-9]([a-z0-9-]{0,39}[a-z0-9])?$/;
export const SLUG_MESSAGE = 'names are slugs: lowercase letters, digits and interior hyphens, 1-40 characters';

/** `team/name` addressing means BOTH halves are slugs; a team name with a space is not addressable. */
export const TeamSchema = z.object({
  id: z.string().min(1),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  createdAt: z.string().min(1),
}).strict();
export type Team = z.infer<typeof TeamSchema>;

export const InstanceStateSchema = z.enum(['pending', 'provisioning', 'live', 'degraded', 'paused', 'failed', 'deprovisioning', 'removed']);
export type InstanceState = z.infer<typeof InstanceStateSchema>;

export const InstanceSchema = z.object({
  id: z.string().min(1),
  teamId: z.string().min(1),
  /**
   * Addressed `team/name`, like a repository (D45). Slug rules rather than free text: a name that needs
   * quoting, escaping, or a disambiguating id is a name that will be broken somewhere downstream -- a URL, a
   * CLI argument, a shell. Uniqueness per team is enforced by a database constraint and by the schema check
   * below, so the in-memory double cannot be the only one enforcing it.
   */
  name: z.string().min(1).max(40).regex(SLUG_PATTERN, SLUG_MESSAGE),
  /**
   * The template this instance was created from. This column used to be called `platform` while storing a
   * template identifier, which is the vocabulary collision D45 removes: three different things were called
   * "platform", and one of them was a public API field.
   */
  template: z.string().min(1),
  /** Where the template came from, pinned by commit -- a tag is not a trust anchor (D30 law 3). */
  templateRef: z.object({
    repo: z.string().min(3).max(200),
    commitSha: z.string().regex(/^[0-9a-f]{40}$/, 'record the full commit, not a movable tag'),
  }).strict().optional(),
  state: InstanceStateSchema,
  /** The provider is a swappable capability (D1); the instance records which one it is on. */
  provider: HostingProviderIdSchema.default('railway'),
  desiredPlanHash: z.string().optional(),
  lastAppliedPlanHash: z.string().optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
}).strict();
export type Instance = z.infer<typeof InstanceSchema>;

/** A verified source-build deployment. It has no workflow nonce or provider credential. */
export const HostedStarterSchema = z.object({
  instanceId: z.string().min(1),
  projectId: z.uuid(),
  deploymentId: z.uuid(),
  state: z.enum(['live', 'paused', 'removed']),
  origin: z.url({ protocol: /^https$/ }).max(240).optional(),
  observedAt: z.iso.datetime(),
}).strict();
export type HostedStarter = z.infer<typeof HostedStarterSchema>;
export type NewHostedStarter = Pick<HostedStarter, 'projectId' | 'observedAt'> &
  Pick<Instance, 'teamId' | 'name' | 'template'> & { templateRef: NonNullable<Instance['templateRef']> } &
  ({ state: 'live' } & Pick<HostedStarter, 'deploymentId' | 'origin'> | { state: 'paused' | 'removed' });


export interface HostedAppCheck {
  instanceId: string;
  deploymentId: string;
  state: 'checking' | 'up' | 'down';
  failures: number;
  checkedAt: string;
}

export const NotificationRuleSchema = z.object({
  id: z.string().min(1),
  instanceId: z.string().min(1),
  event: z.enum(['deployment-failed', 'app-outage', 'secret-updated']),
  enabled: z.boolean(),
  createdAt: z.iso.datetime(),
  environment: z.string().min(1).max(60).optional(),
}).strict();
export type NotificationRule = z.infer<typeof NotificationRuleSchema>;
export type NewNotificationRule = Omit<NotificationRule, 'id' | 'createdAt'> & { id?: string };

export const MarketplaceInstallationSchema = z.object({
  installationId: z.uuid(),
  state: z.enum(['pending', 'connected', 'linked', 'disconnected']),
}).strict();
export type MarketplaceInstallation = z.infer<typeof MarketplaceInstallationSchema>;

/** Repository facts. `actionRef` is the pinned commit -- the trust anchor is a SHA, never a tag (D30 law 3). */
export const RepoConnectionSchema = z.object({
  instanceId: z.string().min(1),
  repo: z.string().min(3).max(200),
  defaultBranch: z.string().min(1).max(100),
  actionRef: z.string().regex(/^[0-9a-f]{40}$/, 'the managed action is pinned by full commit SHA'),
  installedAt: z.string().min(1),
}).strict();
export type RepoConnection = z.infer<typeof RepoConnectionSchema>;

/**
 * Where the provider credential lives, recorded as a tier (D24). `externalId` is a public identifier, not a
 * secret; there is no place to store a token, and the presence check is the only thing we keep about secrets.
 */
export const ProviderConnectionSchema = z.object({
  instanceId: z.string().min(1),
  tier: z.enum(['managed', 'self-custody']),
  workspaceHint: z.string().max(120).optional(),
  projectExternalId: z.string().max(120).optional(),
  secrets: z.array(SecretNameSchema).default([]),
  connectedAt: z.string().min(1),
}).strict();
export type ProviderConnection = z.infer<typeof ProviderConnectionSchema>;

/**
 * A release artifact (D54): what the platform's own build says it published, reported BEFORE a deploy.
 *
 * This is the replacement for a committed digest. `compose.prod.yaml` put a fact about the registry into a
 * repository, so it could -- and did -- go stale, and every fork needed CI that wrote files back to itself. A
 * release is not a fact about source control; it is a fact about what was built. So the builder reports it and
 * `plan/from-repository` reads it back.
 *
 * Note the difference from `AttestationSchema.release`: that block records what a DEPLOY observed, after the
 * fact, and cannot exist before an image's first deploy. This record exists precisely to break that cycle.
 */
export const ArtifactRecordSchema = z.object({
  instanceId: z.string().min(1),
  /** The compose service name the image belongs to, e.g. `web`. */
  service: z.string().min(1).max(60),
  /** Repository without the tag or digest, e.g. `ghcr.io/acme/widget`. */
  image: z.string().min(3),
  digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  /** Commit the artifact was built from -- the identity a plan can be re-derived against. */
  sourceRef: z.string().regex(/^[0-9a-f]{40}$/).optional(),
  version: z.string().min(1).optional(),
  reportedAt: z.string().min(1),
  /** Who reported it. A verified runner identity is #159; today the actor is a person or a dispatch. */
  reportedBy: z.string().min(1),
}).strict();
export type ArtifactRecord = z.infer<typeof ArtifactRecordSchema>;

export const DispatchRecordSchema = z.object({
  id: z.string().min(1),
  instanceId: z.string().min(1),
  nonce: z.string().min(16).max(64),
  planHash: z.string().min(16),
  action: z.enum(['apply', 'destroy']),
  environment: z.string().min(1).max(60),
  issuedAt: z.string().min(1),
  expiresAt: z.string().min(1),
  /** Single use. `null` until a runner fetches it; a second fetch is a replay, not a retry. */
  consumedAt: z.string().nullable().default(null),
  plan: z.unknown(),
}).strict();
export type DispatchRecord = z.infer<typeof DispatchRecordSchema>;

export const AttestationRecordSchema = AttestationSchema.extend({
  receivedAt: z.string().min(1),
  /**
   * The *verified* identity of whoever posted, recorded as claims rather than a token. When #159 lands this
   * becomes meaningful; today a shared secret authenticates, so `actorSubject` is written as 'shared-secret'
   * rather than implying a repository binding we did not check.
   */
  actorKind: z.enum(['runner', 'operator', 'shared-secret']).default('shared-secret'),
  actorRef: z.string().max(200).optional(),
}).strict();
export type AttestationRecord = z.infer<typeof AttestationRecordSchema>;

export const AuditEntrySchema = z.object({
  id: z.string().min(1),
  at: z.string().min(1),
  actorKind: z.enum(['user', 'runner', 'controller', 'system']),
  actorRef: z.string().max(200),
  action: z.string().min(1).max(120),
  target: z.string().min(1).max(200),
  /** Structured, bounded, and never a credential: reason codes and ids, not payloads. */
  detail: z.record(z.string(), z.union([z.string().max(300), z.number(), z.boolean()])).default({}),
}).strict();
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

/**
 * Who belongs to which team, and in what role.
 *
 * This exists because verified authentication is not authorization: the control plane could already prove a
 * token was genuine and signed by the right issuer, and still answer `GET /api/v1/instances` with every
 * team's rows (#173). `subject` is the IdP's stable user id -- the token's `sub` -- because that is the only
 * identity claim this platform is willing to trust, and a second mapping from username or email would be a
 * second source of who someone is.
 */
export const TeamRoleSchema = z.enum(['owner', 'member']);
export type TeamRole = z.infer<typeof TeamRoleSchema>;

export const TeamMemberSchema = z.object({
  teamId: z.string().min(1),
  /**
   * The person, not the proof. A member with two IdPs is one member; removing a proof (someone leaves SSO)
   * must not silently revoke their team access while another proof still stands.
   */
  personId: z.string().min(1),
  role: TeamRoleSchema,
  addedAt: z.string().min(1),
}).strict();
export type TeamMember = z.infer<typeof TeamMemberSchema>;

/**
 * A capability one instance offers to others (D42). Outputs are recorded as names and kinds, never values --
 * the client secret a shared Keycloak mints lives in the tenant's provider, not here (D4).
 */
export const CapabilityOfferSchema = z.object({
  instanceId: z.string().min(1),
  teamId: z.string().min(1),
  capability: z.string().min(1).max(60),
  outputs: z.array(z.object({
    output: z.string().min(1).max(80),
    kind: z.enum(['url', 'value', 'secret']),
    state: z.enum(['not-issued', 'issued-and-placed', 'placement-unknown', 're-issue-required']).default('not-issued'),
  }).strict()).default([]),
  publishedAt: z.string().min(1),
}).strict();
export type CapabilityOffer = z.infer<typeof CapabilityOfferSchema>;

/** D42: cross-team consumption requires this row. Same-team bindings do not, which is why it is optional. */
export const CapabilityShareSchema = z.object({
  instanceId: z.string().min(1),
  capability: z.string().min(1).max(60),
  /** A team identifier, or `*` for "any team" -- the wildcard is recorded, never implied. */
  toTeamId: z.string().min(1).max(120),
  sharedAt: z.string().min(1),
  sharedBy: z.string().min(1).max(200),
}).strict();
export type CapabilityShare = z.infer<typeof CapabilityShareSchema>;

/**
 * The binding record: which instance consumes which capability, from which provider instance, and into which
 * destinations. This is the thing that made "what breaks if I delete this?" unanswerable (#176) -- it existed
 * only inside rendered manifests, so platfolio could not see its own wiring.
 */
export const BindingRecordSchema = z.object({
  consumerInstanceId: z.string().min(1),
  capability: z.string().min(1).max(60),
  providerInstanceId: z.string().min(1),
  destinations: z.array(z.object({
    output: z.string().min(1).max(80),
    /** Environment entry name(s) the value is written to, as declared in the consumer's inventory. */
    into: z.array(z.string().min(1).max(120)).min(1),
  }).strict()).default([]),
  /** `stale` means the share was revoked: the app keeps running, the intent is withdrawn (D42). */
  state: z.enum(['bound', 'stale']).default('bound'),
  boundAt: z.string().min(1),
  boundBy: z.string().min(1).max(200),
}).strict();
export type BindingRecord = z.infer<typeof BindingRecordSchema>;

/**
 * Write shapes for the capability tables. Deliberately separate from the record types: a schema with defaults
 * (`state: 'bound'`, `publishedAt: now()`) still requires those fields in its *output* type, and an interface
 * that demands them forces every caller to supply values the store exists to decide.
 */
export interface NewCapabilityOffer {
  instanceId: string;
  teamId: string;
  capability: string;
  outputs?: CapabilityOffer['outputs'];
  publishedAt?: string;
}
export interface NewCapabilityShare {
  instanceId: string;
  capability: string;
  toTeamId: string;
  sharedBy: string;
  sharedAt?: string;
}
export interface NewBinding {
  consumerInstanceId: string;
  capability: string;
  providerInstanceId: string;
  destinations?: BindingRecord['destinations'];
  state?: BindingRecord['state'];
  boundBy: string;
  boundAt?: string;
}

/**
 * A person, independent of how they proved it (D44, #177).
 *
 * Membership used to hang off a bare `sub` string from the one issuer platfolio verified. That is correct
 * while there is exactly one Keycloak and wrong the moment a tenant brings an IdP: two realms can mint the
 * same `sub` for different people, and a global key cannot be both. So identity moved from "a string we
 * trust" to "a set of proofs attached to a person", and teams reference the person.
 *
 * `kind` exists because a machine client (a future `platfolio` API token) needs membership too. A second,
 * parallel authorization scheme for non-humans is how platforms end up with a back door that has different
 * rules.
 */
export const PersonSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['human', 'service']).default('human'),
  /** Display hint only -- never an authorization input, and never trusted from a client. */
  label: z.string().max(120).optional(),
  createdAt: z.string().min(1),
}).strict();
export type Person = z.infer<typeof PersonSchema>;

/** One proof: `(issuer, subject)` from a verified token, bound to a person. Unique as a pair. */
export const IdentitySchema = z.object({
  issuer: z.string().min(1),
  subject: z.string().min(1),
  personId: z.string().min(1),
  verifiedAt: z.string().min(1),
}).strict();
export type Identity = z.infer<typeof IdentitySchema>;

export type HubSignInTrust = { issuer: string; clientId: string };


/**
 * One environment's state. The instance keeps a rollup field for compatibility and for "is this thing
 * working at all", but the honest answer is per environment: staging can be degraded while production is
 * live, and a single value forces one of those two lies (#179).
 */
export const InstanceEnvironmentStateSchema = z.object({
  instanceId: z.string().min(1),
  environment: z.string().min(1).max(60),
  state: InstanceStateSchema,
  appliedPlanHash: z.string().optional(),
  attestationId: z.string().optional(),
  updatedAt: z.string().min(1),
}).strict();
export type InstanceEnvironmentState = z.infer<typeof InstanceEnvironmentStateSchema>;

/**
 * Severity order for the rollup, worst last. A total order rather than a boolean, because "is it healthy"
 * has more than two answers and the rollup must be a rule, not a vibe: `degraded` outranks `live` but not
 * `failed`, and a `removed` environment is terminal rather than merely bad.
 */
const SEVERITY: InstanceState[] = ['live', 'paused', 'provisioning', 'pending', 'deprovisioning', 'degraded', 'failed', 'removed'];

/**
 * The rollup rule, stated because it is a product decision and not arithmetic.
 *
 * Production is what the tenant's customers touch, so its state is the headline; without a production row
 * yet, the worst environment wins, because an unverified staging failure is worth surfacing before anything
 * is called healthy. A row that does not exist contributes nothing -- absence is not health, hence the
 * `pending` default at the caller.
 */
export function rollupState(rows: readonly InstanceEnvironmentState[], productionEnvironment = 'production'): InstanceState {
  if (rows.length === 0) return 'pending';
  const production = rows.find((r) => r.environment === productionEnvironment);
  if (production) return production.state;
  return rows.reduce((worst, r) => (SEVERITY.indexOf(r.state) > SEVERITY.indexOf(worst) ? r.state : worst), 'live' as InstanceState);
}

/**
 * An invitation: an intent that some person should become a member (D44).
 *
 * It is NOT a membership. Representing an invited person with a `team_members` row would make "invited"
 * indistinguishable from "allowed", which is the confusion the role split exists to avoid -- and it would give
 * a not-yet-existing person a role in the authorization table.
 *
 * There is deliberately no token or secret in this record. The claim path is "sign in, then ask what is
 * addressed to the email your IdP asserts", so a forwarded invitation email grants nothing to whoever forwards
 * it. The alternative -- a capability link -- makes the mailbox the root of trust, which is the thing D46
 * declines to build.
 */
export const InvitationSchema = z.object({
  id: z.string().min(1),
  teamId: z.string().min(1),
  /** Included when an invitee looks up an invitation before they can read the team. */
  teamName: z.string().min(1).optional(),
  /** The address as the inviter typed it, matched only against an IdP assertion later. Lower-cased on write. */
  email: z.string().min(3).max(320),
  role: TeamRoleSchema,
  state: z.enum(['pending', 'accepted', 'revoked', 'expired']).default('pending'),
  /** The person who sent it, so an audit question has a subject to name. */
  invitedBy: z.string().min(1),
  createdAt: z.string().min(1),
  expiresAt: z.string().min(1),
  acceptedBy: z.string().optional(),
  acceptedAt: z.string().optional(),
  revokedAt: z.string().optional(),
  /** The transport's receipt, so "we never got it" is a lookup rather than a log grep (D46). */
  emailReceipt: z.string().max(200).optional(),
  emailError: z.string().max(300).optional(),
}).strict();
export type Invitation = z.infer<typeof InvitationSchema>;

/**
 * The ONE address normalisation rule (trim + case-fold), shared by both drivers and the acceptance policy.
 * Written here rather than inline in each implementation because two copies of a security-relevant comparison
 * is how "the double accepted it and production did not" happens -- and the shared suite is what proved both
 * drivers had been lower-casing without trimming.
 */
export function normaliseEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Team and instance names are case-folded too, so `Acme` and `acme` cannot be two teams. */
export function normaliseName(value: string): string {
  return value.trim().toLowerCase();
}

export interface NewInvitation { teamId: string; email: string; role: TeamRole; invitedBy: string; ttlDays?: number }

/**
 * Whether an invitation may be accepted by a given verified address, as one pure function (the rule of two
 * again: a security decision re-implemented per driver is a decision that drifts).
 */
export type AcceptVerdict = { ok: true } | { ok: false; error: StoreError };
export function checkInvitationAcceptance(input: {
  invitation: Invitation | null;
  /** The address the identity provider asserted for the caller -- never a value from the request body. */
  callerEmail: string | undefined;
  /** Whether the provider asserted it is verified. Not asserted is not verified (D46). */
  callerEmailVerified: boolean | undefined;
  now: string;
}): AcceptVerdict {
  if (input.callerEmail === undefined || input.callerEmailVerified !== true) {
    return { ok: false, error: { code: 'conflict', reason: 'your identity does not assert a verified email address, so there is nothing here to match an invitation against' } };
  }
  if (input.invitation === null) return { ok: false, error: { code: 'not-found', what: 'invitation', id: 'none-visible-to-this-address' } };
  const inv = input.invitation;
  if (inv.state === 'accepted') return { ok: false, error: { code: 'conflict', reason: 'this invitation has already been accepted' } };
  if (inv.state === 'revoked') return { ok: false, error: { code: 'conflict', reason: 'this invitation was withdrawn' } };
  if (inv.state === 'expired' || Date.parse(inv.expiresAt) <= Date.parse(input.now)) {
    return { ok: false, error: { code: 'conflict', reason: 'this invitation has expired; ask the inviter to send another' } };
  }
  // The match is on the asserted address and nothing else. It is case-folded because addresses are, and
  // because an invitation typed with capitals must still be claimable by the person who owns it.
  if (inv.email !== normaliseEmail(input.callerEmail)) {
    return { ok: false, error: { code: 'not-found', what: 'invitation', id: 'not-addressed-to-your-verified-email' } };
  }
  return { ok: true };
}

export type StoreError =
  | { code: 'not-found'; what: string; id: string }
  | { code: 'conflict'; reason: string }
  | { code: 'expired'; reason: string }
  | { code: 'consumed'; reason: string };

/** Result union rather than exceptions, because the HTTP layer maps these to status codes by case. */
export type StoreResult<T> = { ok: true; value: T } | ({ ok: false } & StoreError);

/**
 * Why something was refused, as one line, for every variant. Both the HTTP layer and the audit trail need this,
 * and neither should hand-match the union: `not-found` carries what/id while the others carry a reason, so a
 * call site that guesses produces an empty message -- which reads as "no problem" exactly when there is one.
 */
export function reasonOf(error: StoreError): string {
  switch (error.code) {
    case 'not-found': return `${error.what} ${error.id} not found`;
    case 'conflict': return error.reason;
    case 'expired': return error.reason;
    case 'consumed': return error.reason;
  }
}

export interface NewTeam { name: string }
export interface NewInstance { teamId: string; name: string; template: string; templateRef?: { repo: string; commitSha: string }; state?: InstanceState; provider?: Instance['provider'] }

/**
 * The capability. Deliberately free of `query`, `transaction`, `pool` and `row` -- a second implementation
 * (memory today, another database or an embedded store later) must be able to satisfy it without being the
 * first implementation wearing a different name.
 */
export interface NotificationEmailPreference {
  personId: string;
  issuer: string;
  subject: string;
  enabledAt: string;
}

export interface NotificationEmailDelivery {
  auditId: string;
  leaseId: string;
  attempts: number;
  preference: NotificationEmailPreference;
  teamId: string;
  instanceId: string;
  event: NotificationRule['event'];
  environment?: string;
  at: string;
}

export interface Store {
  readonly runtimeIntegrations: IntegrationState;
  readonly spokePackages: import('./spoke-package-catalog.ts').SpokePackageCatalog;
  readonly appCheckpoints: import('./app-checkpoint-journal.ts').AppCheckpointJournal;
  readonly registryHandovers: import('./registry-handover-store.ts').RegistryHandovers;
  readonly serviceDrafts: import('./service-drafts.ts').ServiceDrafts;
  readonly serviceAdvertisements: import('./service-advertisements.ts').ServiceAdvertisements;
  readonly serverRunners: import('./server-runner-store.ts').ServerRunnerStore;
  readonly marketplacePairings: import('./marketplace-pairing.ts').MarketplacePairingStore;
  readonly serviceRelay: import('./service-relay.ts').ServiceRelay;
  readonly serviceRequests: import('./spoke-service-requests.ts').SpokeServiceRequests;
  readonly teamBackupPolicy: import('./team-backup-policy.ts').TeamBackupPolicyJournal;
  readonly personalNotifications: PersonalNotifications;
  readonly notificationInbox: import('./notification-inbox.ts').NotificationInbox;
  readonly workerProcessingReports: import('./worker-processing.ts').WorkerProcessingReports;
  listInstallationJournals(teamId: string, personId: string): Promise<InstallationJournal[]>;
  /** Product workspace reads share a team scope. Undefined hides an absent membership. */
  readWorkspaceLogos(teamId: string, personId: string, ids: string[]): Promise<{ id: string; logo: string | null; revision: string }[]>;
  writeWorkspaceLogo(teamId: string, personId: string, id: string, logo: string | null, expected: string, revision: string): Promise<boolean>;
  readTeamSpokeJournals(teamId: string, personId: string, retiredId?: string): Promise<InstallationJournal[] | undefined>;
  getInstallationJournal(teamId: string, personId: string, id: string): Promise<InstallationJournal | undefined>;
  managedUpdateJournal(id: string): Promise<InstallationJournal | undefined>;
  claimManagedUpdateRetry(id: string, requestDigest: string): Promise<boolean>;
  claimManagedUpdateRead(id: string, nonce: string, expiresAt: string): Promise<boolean>;
  saveInstallationJournal(next: InstallationJournal): Promise<boolean>;
  forgetInstallationJournal(teamId: string, personId: string, id: string, version: number): Promise<boolean>;
  reserveAppDeployment: AppDeployments['reserveAppDeployment'];
  readAppDeployment: AppDeployments['readAppDeployment'];
  latestAppDeployment: AppDeployments['latestAppDeployment'];
  readAppDeploymentEvidence: AppDeployments['readAppDeploymentEvidence'];
  listAppWork(window: AppWorkWindow): Promise<AppWorkEntry[]>;
  pendingAppDeployments: AppDeployments['pendingAppDeployments'];
  writeAppDeployment: AppDeployments['writeAppDeployment'];
  withAppDeploymentExecution: AppDeployments['withAppDeploymentExecution'];
  hasAppRemovalFence: AppDeployments['hasAppRemovalFence'];
  hasAppRemovalDependants: AppDeployments['hasAppRemovalDependants'];
  reserveAppBuild: AppBuilds['reserveAppBuild'];
  readAppBuild: AppBuilds['readAppBuild'];
  findVerifiedAppBuild: AppBuilds['findVerifiedAppBuild'];
  pendingAppBuilds: AppBuilds['pendingAppBuilds'];
  writeAppBuild: AppBuilds['writeAppBuild'];
  reserveWorkspaceReview: WorkspaceReviews['reserveWorkspaceReview'];
  findWorkspaceReviewByRequest: WorkspaceReviews['findWorkspaceReviewByRequest'];
  workspaceReviewCompleted: WorkspaceReviews['workspaceReviewCompleted'];
  readWorkspaceReview: WorkspaceReviews['readWorkspaceReview'];
  approveWorkspaceReview: WorkspaceReviews['approveWorkspaceReview'];
  completeWorkspaceReview: WorkspaceReviews['completeWorkspaceReview'];
  submitManagedWorkspaceUpdate: WorkspaceReviews['submitManagedWorkspaceUpdate'];
  finishManagedWorkspaceUpdate: WorkspaceReviews['finishManagedWorkspaceUpdate'];
  rejectLocalWorkspaceUpdate: WorkspaceReviews['rejectLocalWorkspaceUpdate'];
  latestLocalWorkspaceUpdate: WorkspaceReviews['latestLocalWorkspaceUpdate'];
  recordAppDomainExecution: WorkspaceReviews['recordAppDomainExecution'];
  recordAppHealthExecution: WorkspaceReviews['recordAppHealthExecution'];
  recordAppAccessExecution: WorkspaceReviews['recordAppAccessExecution'];
  latestAppHealthExecution: WorkspaceReviews['latestAppHealthExecution'];
  reserveSetupOperation: SetupOperations['reserveSetupOperation'];
  readSetupOperation: SetupOperations['readSetupOperation'];
  latestSetupOperation: SetupOperations['latestSetupOperation'];
  finishSetupOperation: SetupOperations['finishSetupOperation'];
  saveSetupPreference: SetupOperations['saveSetupPreference'];
  readSetupPreference: SetupOperations['readSetupPreference'];

  readonly driver: string;
  describe(): { driver: string; contract: string; schemaReady: boolean };
  ping(): Promise<boolean>;

  /** First ownership wins. A tombstoned link requires a new installation ID to connect again. */
  connectMarketplaceInstallation(teamId: string, installationId: string): Promise<boolean>;
  listMarketplaceInstallations(teamId: string): Promise<MarketplaceInstallation[]>;
  marketplaceInstallationConnected(teamId: string, installationId: string): Promise<boolean>;
  disconnectMarketplaceInstallation(teamId: string, installationId: string): Promise<boolean>;
  revokeMarketplaceCredential(installationId: string, registryDigest: string): Promise<boolean>;
  issueMarketplaceEnrollment(teamId: string, installationId: string, enrollmentDigest: string, expiresAt: string): Promise<boolean>;
  redeemMarketplaceEnrollment(installationId: string, enrollmentDigest: string, registryDigest: string, now: string): Promise<boolean>;
  reserveMarketplaceReauthorization(input: MarketplaceReauthorizationRequest): Promise<MarketplaceReauthorization | undefined>;
  redeemMarketplaceReauthorization(input: MarketplaceReauthorizationRedemption): Promise<boolean>;
  listMarketplacePlatformAliases(): Promise<MarketplacePlatformAlias[]>;
  createMarketplacePlatform(teamId: string, input: MarketplacePlatformCreation): Promise<StoreResult<MarketplacePublisherPlatform>>;
  getMarketplacePublisherPlatformBySlug(teamId: string, slug: string): Promise<MarketplacePublisherPlatform | undefined>;
  getMarketplacePublisherPlatform(teamId: string, platformId: string): Promise<MarketplacePublisherPlatform | undefined>;
  publishMarketplacePlatformRelease(teamId: string, descriptor: MarketplacePlatformDescriptor): Promise<'created' | 'existing' | 'conflict' | 'not-found'>;
  listMarketplacePublishedPlatformReleases(): Promise<MarketplacePublishedPlatformRelease[]>;
  readTaggedComposeAutomation(publisherTeamId: string, platformId: string): Promise<TaggedComposeAutomation | undefined>;
  recordApprovedHubMarketplacePublication(input: ApprovedHubMarketplacePublication): Promise<CatalogRecoveryResult>;
  findApprovedHubMarketplacePublication(selection: ApprovedHubMarketplaceSelection): Promise<ApprovedMarketplaceResult>;
  recordApprovedMarketplacePublication(input: ApprovedMarketplacePublication): Promise<CatalogRecoveryResult>;
  findApprovedMarketplacePublication(selection: ApprovedMarketplaceSelection): Promise<ApprovedMarketplaceResult>;
  readMarketplaceListingAvailability(scope: MarketplaceListingScope): Promise<MarketplaceListingAvailability | undefined>;
  changeMarketplaceListingAvailability(change: MarketplaceListingAvailabilityChange): Promise<MarketplaceListingAvailability | 'conflict' | undefined>;
  readMarketplacePublisherCoverage(scope: CoverageScope): Promise<PublisherCoverageState | undefined>;
  readMarketplaceBuyerCoverage(scope: Pick<CoverageScope, 'buyerTeamId' | 'platformId' | 'spokeId' | 'registryDigest'>): Promise<CoverageState | undefined>;
  changeMarketplaceCoverage(change: CoverageChange): Promise<CoverageResult>;
  recoverMarketplaceCatalogRelease(input: RetainedCatalogRelease): Promise<CatalogRecoveryResult>;
  readMarketplaceCatalogPublications(): Promise<MarketplaceCatalogPublication[]>;
  getMarketplacePublisherRelease(teamId: string, platformId: string, version: string): Promise<MarketplacePlatformDescriptor | undefined>;
  saveMarketplaceOfferRevision(revision: MarketplaceOfferRevision, actorRef: string): Promise<StoreResult<MarketplaceOfferRevision>>;
  getMarketplaceOffer(offerId: string): Promise<MarketplaceOfferRevision | undefined>;
  listMarketplaceOffers(projectId: string): Promise<MarketplaceOfferRevision[]>;
  getMarketplaceSellerScope(teamId: string): Promise<MarketplaceSellerBinding | undefined>;
  setMarketplaceSellerScope(teamId: string, scope: string, enabled: boolean): Promise<boolean>;
  listSellerMarketplaceOffers(teamId: string): Promise<MarketplaceOfferRevision[]>;
  getMarketplaceSellerOrder(teamId: string, orderId: string): Promise<MarketplaceOrderRecord | undefined>;
  listMarketplaceSellerOrders(teamId: string): Promise<MarketplaceOrderRecord[]>;
  beginMarketplaceCheckout(teamId: string, input: MarketplaceCheckoutInput, actorRef: string, providerScope?: string): Promise<StoreResult<MarketplaceCheckout>>;
  beginMarketplaceCheckoutWithSeller(teamId: string, input: MarketplaceCheckoutInput, actorRef: string, providerScope?: string,
    connect?: { teamId: string; scope: string },
    privateRelease?: { buyerTeamId: string; offerId: string }): Promise<StoreResult<MarketplaceCheckout>>;
  getDevelopmentSubscription(teamId: string, projectId: string): Promise<DevelopmentSubscription | undefined>;
  findDevelopmentSubscription(id: string, scope: string): Promise<DevelopmentSubscription | undefined>;
  recordDevelopmentSubscription(subscription: DevelopmentSubscription): Promise<void>;
  rememberDevelopmentPrice(scope: string, projectId: string, price: DevelopmentPrice): Promise<boolean>;
  getDevelopmentPrice(scope: string, projectId: string, stripePriceId: string): Promise<DevelopmentPrice | undefined>;
  recordDevelopmentPeriod(period: DevelopmentPeriod): Promise<void>;
  getDevelopmentPeriod(teamId: string, projectId: string, cycleStart: string): Promise<DevelopmentPeriod | undefined>;
  listDevelopmentPeriods(teamId: string, projectId: string, scope: string, subscriptionId: string): Promise<DevelopmentPeriod[]>;

  getDevelopmentAllocatedCredits(scope: string, invoiceRef: string): Promise<number>;
  putDevelopmentAllocation(teamId: string, projectId: string, now: string, allocation: DevelopmentAllocation): Promise<StoreResult<DevelopmentAllocation>>;
  getContributorRecognition(teamId: string, projectId: string): Promise<ContributorRecognitionProfile | undefined>;
  saveContributorRecognition(scope: ContributorRecognitionScope, update: ContributorRecognitionUpdate): Promise<ContributorRecognitionResult>;
  listContributorRecognition(projectId: string, startsAt: string, asOf: string): Promise<ContributorRecognition[]>;
  getDevelopmentContributor(teamId: string, projectId: string): Promise<DevelopmentContributorProfile | undefined>;
  setDevelopmentContributor(teamId: string, projectId: string, profile: DevelopmentContributorProfile | undefined): Promise<void>;
  listDevelopmentContributorCapacity(projectId: string, cycleStart: string): Promise<DevelopmentContributorCapacity[]>;
  listMarketplaceBuyerOrders(teamId: string, limit: number, afterId?: string): Promise<MarketplaceOrderRecord[] | undefined>;
  getMarketplaceOrder(teamId: string, orderId: string): Promise<MarketplaceOrderRecord | undefined>;
  recordMarketplaceCheckoutSession(teamId: string, orderId: string, sessionRef: string): Promise<StoreResult<MarketplaceOrderRecord>>;
  /** Bind the provider scope to one existing order. The same order can recover after a lost response. */
  reserveMarketplacePilotOrder(scope: string, orderId: string): Promise<boolean>;
  recordMarketplacePayment(teamId: string, orderId: string, evidence: MarketplacePaymentObservation): Promise<StoreResult<MarketplaceOrderRecord>>;
  fulfillMarketplaceOrder(teamId: string, orderId: string): Promise<StoreResult<MarketplaceOrder>>;
  recordMarketplaceCoverage(teamId: string, orderId: string, scope: string, status: MarketplaceCoverageStatus,
    invoice?: MarketplaceCoverageInvoice): Promise<StoreResult<MarketplaceOrder>>;
  listMarketplaceCoverageInvoices(teamId: string, orderId: string): Promise<MarketplaceCoverageInvoice[]>;
  enqueueMarketplacePaymentEvent(event: MarketplacePaymentEvent): Promise<void>;
  claimMarketplacePaymentEvent(scope: string): Promise<MarketplacePaymentWork | undefined>;
  finishMarketplacePaymentEvent(work: MarketplacePaymentWork, success: boolean): Promise<void>;
  withMarketplacePaymentExecution<T>(orderId: string, execute: () => Promise<T>): Promise<T | undefined>;
  acquireMarketplacePlatformRelease(installationId: string, registryDigest: string,
    release: MarketplacePlatformAcquisitionInput, requiresMaintenance?: boolean): Promise<MarketplacePlatformAcquisitionRecord | undefined>;
  reserveSpokeAcquisition(input: SpokeAcquisitionRequest): Promise<SpokeAcquisitionReservation>;
  saveSpokeAcquisition(input: SpokeAcquisitionRequest, acquired: SpokeAcquiredRelease): Promise<SpokeAcquisitionReservation>;
  listSpokeAcquisitions(teamId: string): Promise<SpokeAcquiredRelease[]>;
  reserveSpokeRetention(operation: SpokeRetentionOperation): Promise<SpokeRetentionOperation | undefined>;
  reserveSpokeRetentionRetry(id: string, personId: string, requestDigest: string): Promise<boolean>;
  readSpokeRetention(id: string, personId: string): Promise<SpokeRetentionOperation | undefined>;
  readSpokeAcquisition(teamId: string, receiptId: string): Promise<SpokeAcquiredRelease | undefined>;
  findMarketplaceAcquisition(installationId: string, registryDigest: string, receiptId: string):
    Promise<{ receipt: MarketplacePlatformAcquisitionRecord; release: MarketplacePlatformAcquisitionInput; preview?: true } | undefined>;
  hasMarketplaceAcquisition(installationId: string, registryDigest: string, release: MarketplacePlatformAcquisitionInput): Promise<boolean>;
  setMarketplaceMaintenance(publisherTeamId: string, platformId: string, buyerTeamId: string, through: string): Promise<boolean>;
  listMarketplaceReleases(): Promise<MarketplaceReleasePublication[]>;
  publishMarketplaceRelease(release: MarketplaceReleasePublication): Promise<'created' | 'existing' | 'conflict'>;
  readMarketplaceLinkRevision(teamId: string, installationId: string): Promise<string | undefined>;
  verifyMarketplaceCredential(installationId: string, registryDigest: string): Promise<boolean>;

  createTeam(input: NewTeam): Promise<StoreResult<Team>>;
  /** Create the installation workspace and its first owner together. A retry must preserve later membership changes. */
  seedInstallationTeam(input: import('./team-directory.ts').TeamSeed): Promise<StoreResult<Team>>;
  getTeam(id: string): Promise<StoreResult<Team>>;
  /** Oldest first: teams are a small, stable listing, not a feed. */
  listTeams(): Promise<Team[]>;
  readTeamDirectory(personId: string): Promise<import('./team-directory.ts').TeamDirectoryEntry[]>;
  readTeamPresentation(teamId: string): Promise<import('./team-directory.ts').TeamPresentation | undefined>;
  readPublicTeamPresentation(slug: string): Promise<import('./team-directory.ts').TeamPresentation | undefined>;
  updateTeamPresentation(input: import('./team-directory.ts').TeamProfileUpdate):
    Promise<StoreResult<import('./team-directory.ts').TeamDirectoryEntry>>;

  createInstance(input: NewInstance): Promise<StoreResult<Instance>>;
  /** Atomically retain the verified acquisition and its initial image plan with the new instance. */
  recordMarketplaceInstall(instance: Instance, verified: VerifiedMarketplaceInstall): Promise<StoreResult<Instance>>;
  getMarketplaceInstall(teamId: string, name: string): Promise<{ instance: Instance; receipt: MarketplacePlatformAcquisition } | undefined>;
  getInstance(id: string): Promise<StoreResult<Instance>>;
  /** Atomically register verified staging evidence. Never adopt a pre-existing instance or another team's project. */
  recordHostedStarter(input: NewHostedStarter): Promise<StoreResult<Instance>>;
  getMarketplaceReleasePin(instanceId: string, environment: MarketplaceReleasePin['environment']): Promise<MarketplaceReleasePin | undefined>;
  listMarketplaceRecoveryCheckpoints(instanceId: string): Promise<MarketplaceRecoveryCheckpoint[]>;
  getMarketplaceRecoveryCheckpoint(instanceId: string, checkpointId: string): Promise<MarketplaceRecoveryCheckpoint | undefined>;
  recordMarketplaceRecoveryCheckpoint(instanceId: string, checkpoint: MarketplaceRecoveryCheckpoint): Promise<StoreResult<MarketplaceRecoveryCheckpoint>>;
  getMarketplaceReleaseUpdate(instanceId: string, operationId: string): Promise<MarketplaceReleaseUpdateRecord | undefined>;
  latestStagingMarketplaceReleaseUpdate(instanceId: string): Promise<MarketplaceReleaseUpdateRecord | undefined>;
  latestStagingMarketplaceRecovery(instanceId: string): Promise<MarketplaceReleaseUpdateRecord | undefined>;
  latestProductionMarketplacePromotion(instanceId: string): Promise<MarketplaceReleaseUpdateRecord | undefined>;
  withMarketplaceReleaseExecution<T>(instanceId: string, execute: () => Promise<T>): Promise<T | undefined>;
  cancelMarketplacePromotion(instanceId: string, operationId: string): Promise<StoreResult<MarketplaceReleaseUpdateRecord>>;
  findMarketplaceReleaseUpdate(instanceId: string, idempotencyKey: string): Promise<MarketplaceReleaseUpdateRecord | undefined>;
  findRetainedMarketplaceRelease(instanceId: string, release: MarketplacePlatformAcquisitionInput): Promise<VerifiedMarketplaceInstall | undefined>;
  recordMarketplaceReleaseUpdate(record: MarketplaceReleaseUpdateRecord): Promise<StoreResult<MarketplaceReleaseUpdateRecord>>;
  verifyMarketplaceReleaseUpdate(instanceId: string, operationId: string, evidence: MarketplaceReleasePin): Promise<StoreResult<MarketplaceReleaseUpdateRecord>>;
  getHostedStarter(instanceId: string): Promise<StoreResult<HostedStarter>>;
  recordHostedAppCheck(input: Pick<HostedAppCheck, 'instanceId' | 'deploymentId' | 'checkedAt'> & { passing: boolean }): Promise<void>;
  getHostedAppCheck(instanceId: string): Promise<HostedAppCheck | undefined>;
  /** Oldest first, so a tenant's platforms keep the order they were created in. */
  listInstances(teamId?: string): Promise<Instance[]>;
  updateInstanceState(id: string, state: InstanceState, patch?: { desiredPlanHash?: string; lastAppliedPlanHash?: string }): Promise<StoreResult<Instance>>;

  listAppEnvironments(teamId: string, appId: string): Promise<AppEnvironmentDraft[]>;
  createAppEnvironment(input: AppEnvironmentCreate): Promise<AppEnvironmentWriteResult>;
  writeAppEnvironment(input: AppEnvironmentWrite): Promise<AppEnvironmentWriteResult>;
  reserveAppDraft(input: AppDraft): Promise<AppDraft | undefined>;
  reviseAppDraft(input: AppDraft, expectedOperationId: string): Promise<AppDraft | undefined>;
  findAppDefinition(teamId: string, appId: string, digest: string): Promise<AppDraft | undefined>;
  listPublicationDrafts: SpokePublicationDrafts['listPublicationDrafts'];
  readPublicationDraft: SpokePublicationDrafts['readPublicationDraft'];
  writePublicationDraft: SpokePublicationDrafts['writePublicationDraft'];
  findAppDraft(teamId: string, address: { id: string } | { slug: string }): Promise<AppDraft | undefined>;
  findAppDraftByRequest(teamId: string, authorId: string, requestDigest: string): Promise<AppDraft | undefined>;
  findAppDraftByOperation(operationId: string): Promise<AppDraft | undefined>;
  listAppDrafts(teamId: string): Promise<AppDraft[]>;

  /** Idempotent by instance: reconnecting a repository replaces the record, it does not accumulate history. */
  putRepoConnection(conn: RepoConnection): Promise<StoreResult<RepoConnection>>;
  getRepoConnection(instanceId: string): Promise<StoreResult<RepoConnection>>;
  putProviderConnection(conn: ProviderConnection): Promise<StoreResult<ProviderConnection>>;
  getProviderConnection(instanceId: string): Promise<StoreResult<ProviderConnection>>;

  /**
   * The desired state a dispatch authorises. Stored beside the instance, and *copied into* the dispatch when
   * one is issued: a runner must get the plan that was current at issue time, not whatever changed while its
   * workflow sat in a queue.
   */
  putPlan(instanceId: string, plan: unknown, planHash: string): Promise<StoreResult<{ instanceId: string; planHash: string }>>;
  getPlan(instanceId: string): Promise<StoreResult<{ instanceId: string; planHash: string; plan: unknown }>>;

  /** Record what a release published. The newest report per (instance, service) is the one that counts. */
  putArtifact(artifact: Omit<ArtifactRecord, 'reportedAt'> & { reportedAt?: string }): Promise<StoreResult<ArtifactRecord>>;
  /** Every service's current artifact for an instance, newest first per service. */
  listArtifacts(instanceId: string): Promise<ArtifactRecord[]>;

  // ---------- invitations (D44) ----------
  /** Create a pending invitation. The team must exist; the address need not belong to anyone yet. */
  createInvitation(input: NewInvitation): Promise<StoreResult<Invitation>>;
  writeTeamInvitation(input: import('./team-directory.ts').TeamInvitationWrite):
    Promise<StoreResult<{ invitation: Invitation; created: boolean }>>;
  getInvitation(id: string): Promise<StoreResult<Invitation>>;
  listInvitations(teamId: string): Promise<Invitation[]>;
  /**
   * Pending invitations addressed to a specific (already verified) address. This is the only way an outside
   * person discovers an invitation, which is why the address is matched exactly and case-folded.
   */
  findInvitationsForEmail(email: string): Promise<Invitation[]>;
  /**
   * Accept an invitation as a person. Atomic by contract: the membership and the accepted state either both
   * happen or neither does -- a half-accepted invitation is a person with a role nobody recorded, or a
   * recorded acceptance that grants nothing.
   */
  acceptInvitation(invitationId: string, personId: string): Promise<StoreResult<{ invitation: Invitation; member: TeamMember }>>;
  revokeInvitation(id: string): Promise<StoreResult<Invitation>>;
  /** Record what the transport said, so delivery is a fact about the row rather than about a log file (D46). */
  setInvitationEmailResult(id: string, result: { receipt?: string; error?: string }): Promise<StoreResult<Invitation>>;
  claimInvitationResend(input: { id: string; invitationId: string; teamId: string; actorId: string }): Promise<boolean>;

  // ---------- capability bindings (#176, D42) ----------
  /** Idempotent by instance+capability: republishing refreshes outputs rather than accumulating offers. */
  publishCapability(offer: NewCapabilityOffer): Promise<StoreResult<CapabilityOffer>>;
  /** Create an offer once, or return the offer already recorded for that instance and capability. */
  ensureCapabilityOffer(offer: NewCapabilityOffer): Promise<StoreResult<CapabilityOffer>>;
  getCapabilityOffer(instanceId: string, capability: string): Promise<StoreResult<CapabilityOffer>>;
  listCapabilityOffers(teamId?: string): Promise<CapabilityOffer[]>;

  /** Grants or revokes cross-team consumption. Revoking marks bound consumers `stale`; it does not delete them. */
  shareCapability(share: NewCapabilityShare): Promise<StoreResult<CapabilityShare>>;
  revokeCapabilityShare(instanceId: string, capability: string, toTeamId: string): Promise<StoreResult<{ revoked: boolean }>>;
  listCapabilityShares(instanceId: string, capability?: string): Promise<CapabilityShare[]>;
  /** Which offers this team may bind to right now -- its own, plus anything shared to it. */
  availableOffersForTeam(teamId: string, capability?: string): Promise<CapabilityOffer[]>;

  /** Validated against offers and shares by `checkBindingPolicy` before it is ever reached. */
  bindCapability(binding: NewBinding): Promise<StoreResult<BindingRecord>>;
  /** Record a dependency once, or return the binding already recorded for the consumer and capability. */
  ensureCapabilityBinding(binding: NewBinding): Promise<StoreResult<BindingRecord>>;
  getBinding(consumerInstanceId: string, capability: string): Promise<StoreResult<BindingRecord>>;
  listBindings(consumerInstanceId: string): Promise<BindingRecord[]>;
  /** The deletion guard's question, answered: who consumes this provider? */
  listConsumers(providerInstanceId: string, capability?: string): Promise<BindingRecord[]>;
  unbindCapability(consumerInstanceId: string, capability: string): Promise<StoreResult<{ removed: boolean }>>;
  reserveIdentityClient(target: IdentityClientTarget): Promise<IdentityClientTarget | undefined>;
  getIdentityClient(consumerInstanceId: string, environment: IdentityClientTarget['environment']): Promise<IdentityClientTarget | undefined>;
  releaseIdentityClient(target: IdentityClientTarget): Promise<void>;

  /**
   * Membership. `put` is idempotent by (teamId, subject): re-adding a member updates the role rather than
   * accumulating rows, because an audit of "who could see this" must have one answer.
   */
  // ---------- per-environment state (#179) ----------
  /**
   * Record one environment's state. The instance rollup is recomputed by the caller (or by the controller),
   * never derived inside the driver -- a second implementation that quietly disagrees about the rollup is
   * exactly the drift this project keeps paying to avoid.
   */
  setInstanceEnvironment(input: { instanceId: string; environment: string; state: InstanceState; appliedPlanHash?: string; attestationId?: string }): Promise<StoreResult<InstanceEnvironmentState>>;
  getInstanceEnvironment(instanceId: string, environment: string): Promise<StoreResult<InstanceEnvironmentState>>;
  listInstanceEnvironments(instanceId: string): Promise<InstanceEnvironmentState[]>;

  // ---------- persons and identities (#177, D44) ----------
  /**
   * Find or create the person behind a verified claim pair. Idempotent on `(issuer, subject)`, and called on
   * the request path by the scope guard -- which is why it takes the *verified* issuer from the claims rather
   * than trusting a caller to name one.
   */
  resolvePerson(input: { issuer: string; subject: string; kind?: Person['kind']; label?: string }): Promise<StoreResult<{ person: Person; created: boolean }>>;
  /** Preserve the local realm's subject mappings when its public issuer address changes. */
  rebindLocalIdentityIssuer(previous: string, current: string): Promise<void>;
  getPerson(id: string): Promise<StoreResult<Person>>;
  readPersonProfile(personId: string): Promise<import('./person-profile.ts').ProfileSnapshot | undefined>;
  readPublicPersonProfile(handle: string): Promise<import('./person-profile.ts').PersonProfile | undefined>;
  readProfileAvatar(id: string, personId?: string): Promise<Uint8Array | undefined>;
  writePersonProfile(input: import('./person-profile.ts').PersonProfileWrite):
    Promise<StoreResult<import('./person-profile.ts').ProfileSnapshot>>;
  listPersons(): Promise<Person[]>;
  /** A person may hold several proofs; dropping one must not orphan the teams the person belongs to. */
  linkIdentity(input: { personId: string; issuer: string; subject: string }): Promise<StoreResult<Identity>>;
  unlinkIdentity(issuer: string, subject: string): Promise<StoreResult<{ removed: boolean }>>;
  unlinkOwnedIdentity(issuer: string, subject: string, personId: string): Promise<StoreResult<{ removed: boolean }>>;
  listIdentities(personId: string): Promise<Identity[]>;
  getPersonByIdentity(issuer: string, subject: string): Promise<StoreResult<Person>>;
  getHubSignIn(teamId: string): Promise<HubSignInTrust | undefined>;
  hubLinkRecords: HubLinkRecords;
  withHubIdentityExecution<T>(teamId: string, execute: () => Promise<T>): Promise<T | undefined>;
  setHubSignIn(teamId: string, trust: HubSignInTrust | undefined): Promise<void>;

  // ---------- membership ----------
  putTeamMember(member: Omit<TeamMember, 'addedAt'> & { addedAt?: string }): Promise<StoreResult<TeamMember>>;
  getTeamMember(teamId: string, personId: string): Promise<StoreResult<TeamMember>>;
  readTeamMemberRevision(teamId: string, personId: string): Promise<{ member: TeamMember; revision: string } | undefined>;
  listTeamMembers(teamId: string): Promise<TeamMember[]>;
  /** Recheck the acting owner atomically with the change. An owner changes only other memberships. */
  changeTeamMember(teamId: string, actorId: string, personId: string, role: TeamRole | null,
    proof?: import('./team-directory.ts').TeamMemberChangeProof): Promise<StoreResult<TeamMember>>;
  /**
   * The authorization question, asked once: which teams may this person act for? An empty array means
   * authenticated and belonging to nothing -- a valid state, not an error, and the reason this returns a list
   * instead of throwing.
   */
  teamsForPerson(personId: string): Promise<string[]>;

  createDispatch(input: Omit<DispatchRecord, 'id' | 'consumedAt'> & { id?: string }): Promise<StoreResult<DispatchRecord>>;
  getDispatch(id: string): Promise<StoreResult<DispatchRecord>>;
  /** The single-use gate, in the store rather than the handler, so no code path can forget it. */
  consumeDispatch(id: string, at?: string): Promise<StoreResult<DispatchRecord>>;
  /** Newest first (see `recentAudit`). */
  listDispatches(instanceId: string, limit?: number): Promise<DispatchRecord[]>;

  /** Rejected here if the dispatch is unknown, consumed, expired, or the hash moved (policy in `checkAttestation`). */
  recordAttestation(attestation: Attestation, receivedAt?: string, actor?: { kind?: AttestationRecord['actorKind']; ref?: string }): Promise<StoreResult<AttestationRecord>>;
  getAttestation(dispatchId: string): Promise<StoreResult<AttestationRecord>>;
  latestAttestation(instanceId: string): Promise<StoreResult<AttestationRecord>>;
  /** Newest first (see `recentAudit`). */
  listAttestations(instanceId: string, limit?: number): Promise<AttestationRecord[]>;
  listEnvironmentAttestations(instanceId: string, environment: string, limit?: number): Promise<AttestationRecord[]>;

  /** StoreResult, not a bare entry: an audit write that throws would abort the controller loop it is trying
   *  to record, so a failed record must be a value the caller can decide about. */
  appendAudit(entry: Omit<AuditEntry, 'id' | 'at'> & { at?: string }): Promise<StoreResult<AuditEntry>>;
  /**
   * Newest first, always -- and ties are broken by insertion order rather than left to chance. Both halves were
   * learned the hard way: the double returned insertion order where Postgres sorted by `at` (the suite caught
   * that by asserting a position), and then CI caught the other half, where three rows shared one statement
   * timestamp and `ORDER BY at DESC` between them was a coin flip. A contract that says "recent" has to say
   * what happens when two things are equally recent.
   */
  recentAudit(limit?: number): Promise<AuditEntry[]>;
  /** Filter by authorized targets before limiting the result. */
  recentAuditForTargets(targets: readonly string[], limit: number): Promise<AuditEntry[]>;
  listTeamActivity(query: TeamActivityQuery): Promise<AuditEntry[]>;
  saveNotificationRule(personId: string, input: NewNotificationRule): Promise<StoreResult<NotificationRule>>;
  listNotificationRules(personId: string): Promise<NotificationRule[]>;
  removeNotificationRule(personId: string, instanceId: string, id: string): Promise<boolean>;
  getNotificationEmailPreference(personId: string): Promise<NotificationEmailPreference | undefined>;
  setNotificationEmailPreference(personId: string, preference: Omit<NotificationEmailPreference, 'personId'> | null): Promise<boolean>;
  leaseNotificationEmails(issuer: string, now: string): Promise<NotificationEmailDelivery[]>;
  settleNotificationEmail(delivery: Pick<NotificationEmailDelivery, 'auditId' | 'leaseId' | 'preference'>, retryAt: string | null): Promise<void>;

  close(): Promise<void>;
}

/** Collision-resistant ids assigned by the store, never by the caller. */
export function newId(prefix: string): string {
  const bytes = new Uint8Array(9);
  // Node 22 ships WebCrypto globally; reaching for `node:crypto` via require() inside an ESM module would
  // resolve only by accident, so the standard API is used instead.
  crypto.getRandomValues(bytes);
  return `${prefix}-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
