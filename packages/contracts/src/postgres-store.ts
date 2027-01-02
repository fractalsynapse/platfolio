import { MarketplaceCoverageInvoiceSchema, MarketplaceCoverageStatusSchema, monthlyCoverage, updateMarketplaceCoverage, type MarketplaceCoverageStatus, type MarketplaceCoverageInvoice } from './marketplace-coverage-billing.ts';
import { feedbackFileLimit, type StagedSupportFile, type SupportFileScope, type SupportFileUpload } from './support-attachment.ts';
import type { ContributorRecognition, ContributorRecognitionProfile, ContributorRecognitionResult, ContributorRecognitionScope,
  ContributorRecognitionUpdate } from './contributor-recognition.ts';
import { postgresServerRunners } from './server-runner-store.ts';
import { postgresIntegrationState } from './postgres-integration-state.ts';
import { postgresSpokePackages } from './postgres-spoke-packages.ts';
import { postgresMarketplacePairing } from './postgres-marketplace-pairing.ts';
import { nextCoverageGrant, publisherCoverage, type CoverageChange, type CoverageResult, type CoverageScope } from './marketplace-coverage.ts';
import { readMarketplaceBuyerCoverage, readMarketplaceCoverageGrant, saveMarketplaceCoverageGrant } from './postgres-marketplace-coverage.ts';
import { marketplaceListingAvailability, changeMarketplaceListingAvailability, lockMarketplaceListingVisibility } from './postgres-listing-availability.ts';
import { recordApprovedHubMarketplacePublication, recordApprovedMarketplacePublication } from './postgres-approved-publication.ts';
import type { ApprovedHubMarketplacePublication, ApprovedHubMarketplaceSelection, TaggedComposeAutomation, ApprovedMarketplacePublication, ApprovedMarketplaceResult, ApprovedMarketplaceSelection, MarketplaceListingScope, MarketplaceListingAvailabilityChange } from './marketplace-publication.ts';
import { sameAcquisitionRequest, SpokeAcquiredReleaseSchema, SpokeAcquisitionRequestSchema,
  type SpokeAcquiredRelease, type SpokeAcquisitionRequest, type SpokeAcquisitionReservation, type SpokeRetentionOperation } from './spoke-acquisition.ts';
import { AppEnvironmentDraftSchema, appEnvironmentReplay, mergeAppEnvironmentWrite, type AppEnvironmentCreate,
  type AppEnvironmentWrite, type AppEnvironmentWriteResult } from './app-environment.ts';
import { AppDraftSchema, appDraftDefinitionDigest, type AppDraft } from './app-draft.ts';
import { postgresAppDeployments } from './postgres-app-deployments.ts';
import { postgresAppCheckpoints } from './postgres-app-checkpoints.ts';
import { postgresRegistryHandovers } from './postgres-registry-handovers.ts';
import { postgresServiceDrafts } from './postgres-service-drafts.ts';
import { postgresServiceAdvertisements } from './postgres-service-advertisements.ts';
import { postgresServiceRelay } from './postgres-service-relay.ts';
import { postgresSpokeServiceRequests } from './postgres-spoke-service-requests.ts';
import { postgresTeamBackupPolicy } from './postgres-team-backup-policy.ts';
import type { AppDeployments } from './app-deployment.ts';
import type { AppBuilds } from './app-build.ts';
import type { PublicationDraftRecord } from './spoke-publication-draft.ts';
import { postgresAppBuilds } from './postgres-app-builds.ts';
import { postgresAppWork } from './postgres-app-work.ts';
import { activityTransaction, postgresTeamActivity, type WriteTeamActivity } from './postgres-team-activity.ts';
import { recoverMarketplaceCatalogRelease } from './postgres-catalog-recovery.ts';
import type { MarketplaceReauthorizationRequest, MarketplaceReauthorizationRedemption } from './marketplace-reauthorization.ts';
import { migrationLedgerIsCurrent } from './migrations.ts';
import { ineligibleSharedFollows, staleProfile, type PersonProfile, type PersonProfileWrite, type ProfileSnapshot } from './person-profile.ts';
import { initialTeamPresentation, lastOwnerRequired, pendingTeamInvitation, staleMembership, staleTeamProfile,
  type TeamDirectoryEntry, type TeamInvitationWrite, type TeamMemberChangeProof, type TeamPresentation, type TeamProfileUpdate, type TeamSeed } from './team-directory.ts';
import type { FeedbackCredit, ProposalDeliveryStep, ProposalMilestone, ProposalNotice, SupportContact } from './proposal-delivery.ts';
import { ballotValue, checkProposalBallot, sortProposals, type ProposalBallotActor, type ProposalBallotInput, type ProposalReview, type ProposalStatus, type RankedProposal } from './proposal-voting.ts';
import type { PublicProposalEdition, PublicProposalEditionInput } from './public-proposal-edition.ts';
import { supportCreditDigest, supportReservationView, type SupportIntent,
  type SupportIntentWrite, type SupportPriorityError, type SupportPriorityApproval, type SupportPriorityClock, type SupportReservation,
  type SupportSettlement } from './support-priority.ts';
import { fundTeamVotes, planTeamPriority, fundedTeamPriorityState, type FundedVote, type TeamPriorityStore } from './team-priority.ts';
import type { AgentRun, AgentRunClaim, AgentRunOutcome } from './agent.ts';
import type { SupportCase, SupportGrant, SupportProposal, SupportReportRecord, SupportWork } from './support.ts';
import { developmentCycle, DevelopmentAllocationSchema, DevelopmentContributorProfileSchema, DevelopmentPeriodSchema, DevelopmentPriceSchema, DevelopmentSubscriptionSchema,
  type DevelopmentAllocation, type DevelopmentContributorProfile, type DevelopmentPeriod, type DevelopmentPrice, type DevelopmentSubscription } from './development-subscription.ts';
import type { HubSignInTrust, Identity } from './persistence.ts';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { applyMarketplacePayment, marketplaceQuoteMatches, marketplaceCheckoutAccess, marketplaceConnectFee, MarketplaceCheckoutInputSchema, marketplaceOrderAudit, marketplaceOrderProject,
  MarketplaceOrderSchema, marketplaceOrderTerm, MarketplacePaymentObservationSchema, marketplacePaymentRef, type MarketplaceCheckout,
  type MarketplaceCheckoutInput, type MarketplaceOrder, type MarketplaceOrderRecord, type MarketplacePaymentEvent,
  type MarketplacePaymentObservation, type MarketplacePaymentWork, type MarketplaceSellerBinding } from './marketplace-order.ts';
import { MarketplaceOfferRevisionSchema, marketplaceOfferRevisionAudit, marketplaceOfferAnchor, type MarketplaceOfferRevision } from './marketplace-offer.ts';
import { MarketplaceRecoveryCheckpointSchema, sameRecoverySelection, type MarketplaceRecoveryCheckpoint } from './marketplace-recovery.ts';
import {
  MarketplaceAcquisitionReceiptSchema, MarketplacePlatformAliasSchema, MarketplacePlatformDescriptorSchema, MarketplacePublisherPlatformSchema, MarketplaceReleasePublicationSchema,
  type MarketplaceCatalogPublication, type RetainedCatalogRelease, type MarketplacePlatformAcquisitionInput, type MarketplacePlatformCreation, type MarketplacePlatformDescriptor, type MarketplaceReleasePublication,
} from './marketplace-release.ts';
import { MarketplaceInstallRecordSchema, type VerifiedMarketplaceInstall } from './marketplace-install.ts';
import { InstallationJournalSchema, type InstallationJournal } from './installation-journal.ts';
import { postgresWorkspaceReviews } from './postgres-workspace-reviews.ts';
import type { WorkspaceReviews } from './workspace-review.ts';
import type { SetupOperations } from './setup-operation.ts';
import { postgresSetupOperations } from './postgres-setup-operations.ts';
import type { HubLinkRecords } from './hub-link.ts';
import { postgresHubLinkRecords } from './postgres-hub-link.ts';
import { postgresPersonalNotifications } from './postgres-personal-notifications.ts';
import { postgresNotificationInbox } from './postgres-notification-inbox.ts';
import type { NotificationInbox } from './notification-inbox.ts';
import type { PersonalNotifications } from './personal-notifications.ts';
import { z } from 'zod';
import { postgresWorkerProcessingReports } from './postgres-worker-processing.ts';
import type { WorkerProcessingReports } from './worker-processing.ts';
import { IdentityClientTargetSchema, type IdentityClientTarget } from './shared-identity-execution.ts';
import { Pool, type PoolClient } from 'pg';
import {
  HostedStarterSchema, MarketplaceInstallationSchema, NotificationRuleSchema, rollupState, type NewNotificationRule, type NotificationRule, type HostedStarter, type NewHostedStarter, type HostedAppCheck,
  ArtifactRecordSchema, AttestationRecordSchema, AuditEntrySchema, BindingRecordSchema, CapabilityOfferSchema, CapabilityShareSchema, DispatchRecordSchema, IdentitySchema, PersonSchema, TeamMemberSchema, InstanceEnvironmentStateSchema, InstanceSchema, InvitationSchema, ProviderConnectionSchema, RepoConnectionSchema, TeamSchema, newId,
  type ArtifactRecord, type AttestationRecord, type AuditEntry, type BindingRecord, type CapabilityOffer, type NewBinding, type NewCapabilityOffer, type NewCapabilityShare, type DispatchRecord, type Instance, type InstanceEnvironmentState, type Invitation, type NewInvitation, type ProviderConnection, type RepoConnection, type Store, type StoreError, type NewInstance, type StoreResult, type Team, type Person, type TeamMember, type TeamRole,
} from './persistence.ts';
import { reasonOf } from './persistence.ts';
import { normaliseEmail, normaliseName, SLUG_MESSAGE, SLUG_PATTERN } from './persistence.ts';
import { checkAttestationPolicy } from './dispatch-policy.ts';
import type { Attestation } from './attestation.ts';
import { nextAppCheck } from './hosted-availability.ts';
import { notificationEvents } from './notification-events.ts';
import type { NotificationEmailDelivery, NotificationEmailPreference } from './persistence.ts';
import { CONTRACT_VERSION } from './generated/contract-version.ts';
import { MarketplaceReleasePinSchema, MarketplaceReleaseUpdateRecordSchema, releaseEvidenceMatches, releaseUpdateConflict,
  type MarketplaceReleasePin, type MarketplaceReleaseUpdateRecord } from './marketplace-release-update.ts';

/**
 * The Postgres implementation of `Store`. This is the case that decides whether the `Store` interface is real:
 * it runs the same conformance suite as the memory double, and where the database is *stronger* -- a conditional
 * `UPDATE ... WHERE consumed_at IS NULL` makes dispatch single-use atomic across processes, which the double
 * can only approximate -- the suite still passes because the interface asks for the behaviour, not the
 * mechanism (docs/design/10 § the seams).
 *
 * Column layout is this file's business. Nothing above it sees SQL.
 */
export interface PostgresStoreOptions {
  connectionString?: string;
  /**
   * Pool sizing as plain data, deliberately NOT `pg`'s PoolConfig: a driver's type appearing in this
   * interface would put the dependency in the public surface of the capability, so every consumer would need
   * the driver's typings to compile -- which is the seam leaking.
   */
  pool?: { maxConnections?: number; idleTimeoutMs?: number };
  /** Default `platfolio`; kept configurable so a tenant's own database can host it without renaming tables. */
  schema?: string;
  statementTimeoutMs?: number;
}

const ok = <T>(value: T): StoreResult<T> => ({ ok: true, value });
const err = (e: StoreError): StoreResult<never> => ({ ok: false, ...e });
/** Unwrap the rows that parsed. A malformed row is dropped rather than thrown: one bad record must not make
 *  an entire list endpoint fail, and a list of nothing is a signal in itself. */
function values<T>(results: StoreResult<T>[]): T[] {
  return results.flatMap((r) => (r.ok ? [r.value] : []));
}


/**
 * Timestamps as RFC 3339. node-postgres hands back `Date` objects and `String(date)` is
 * "Wed Nov 11 2026 12:00:00 GMT+0000" -- not a date-time, so every response carrying one was refused by the
 * OpenAPI gate as `response-violates-spec`. The gate caught a serialization bug the fake-store tests could not
 * see, because the double never returns a Date.
 */
const iso = (value: unknown): string => (value instanceof Date ? value : new Date(String(value))).toISOString();

function admit<T>(schema: { safeParse: (v: unknown) => { success: boolean; data?: T; error?: { issues: { path: (string | number | symbol)[]; message: string }[] } } }, value: unknown, label: string): { accepted: true; value: T } | { accepted: false; reason: string } {
  const parsed = schema.safeParse(value);
  if (!parsed.success || parsed.data === undefined) {
    const issues = parsed.error?.issues ?? [];
    return { accepted: false, reason: `${label} is not admissible: ${issues.map((i) => `${(i.path ?? []).join('.') || '<root>'} ${i.message}`).join('; ')}`.slice(0, 240) };
  }
  return { accepted: true, value: parsed.data };
}

interface Row { [column: string]: unknown }

export class PostgresStore implements Store {
  readonly runtimeIntegrations: Store['runtimeIntegrations'];
  readonly spokePackages: Store['spokePackages'];
  readonly appCheckpoints: Store['appCheckpoints'];
  readonly registryHandovers: Store['registryHandovers'];
  readonly serviceDrafts: Store['serviceDrafts'];
  readonly serviceAdvertisements: Store['serviceAdvertisements'];
  readonly serverRunners: Store['serverRunners'];
  readonly marketplacePairings: Store['marketplacePairings'];
  readonly serviceRelay: Store['serviceRelay'];
  readonly serviceRequests: Store['serviceRequests'];
  readonly teamBackupPolicy: Store['teamBackupPolicy'];
  readonly personalNotifications: PersonalNotifications;
  readonly notificationInbox: NotificationInbox;
  readonly workerProcessingReports: WorkerProcessingReports;
  private readonly inbox: ReturnType<typeof postgresNotificationInbox>;
  readonly driver = 'postgres';
  private readonly pool: Pool;
  private readonly releaseExecutionPool: Pool;
  private readonly schema: string;
  private readonly workspaceReviews: WorkspaceReviews;
  private readonly setupOperations: SetupOperations;
  readonly hubLinkRecords: HubLinkRecords;
  private readonly appDeployments: ReturnType<typeof postgresAppDeployments>;
  private readonly appBuilds: AppBuilds;
  readonly listAppWork: Store['listAppWork'];
  readonly listTeamActivity: Store['listTeamActivity'];
  private closed = false;
  private closing: Promise<void> | undefined;

  constructor(options: PostgresStoreOptions = {}) {
    this.schema = /^[a-z_][a-z0-9_]*$/.test(options.schema ?? 'platfolio') ? (options.schema ?? 'platfolio') : 'platfolio';
    const user = options.pool ?? {};
    this.pool = new Pool({
      max: user.maxConnections ?? 10,
      idleTimeoutMillis: user.idleTimeoutMs ?? 30_000,
      ...(options.connectionString ? { connectionString: options.connectionString } : {}),
    });
    const recordActivity: WriteTeamActivity = async (client, event) => {
      if (event && !(await this.appendAuditRecord(client, event)).ok) throw new Error('Cannot record team activity');
    };
    this.runtimeIntegrations = postgresIntegrationState(this.pool, {
      artifacts: this.q('integration_artifacts'), publications: this.q('integration_publications'), revisions: this.q('integration_revisions'),
      validations: this.q('integration_validations'), submissions: this.q('integration_submissions'), decisions: this.q('integration_decisions'),
    });
    this.spokePackages = postgresSpokePackages(this.pool, this.q('spoke_package_grants'), recordActivity);
    this.workspaceReviews = postgresWorkspaceReviews(this.pool, { reviews: this.q('workspace_reviews'), membership: this.q('team_members') }, recordActivity);
    this.setupOperations = postgresSetupOperations(this.pool, this.q('setup_operations'), this.q('setup_preferences'));
    this.hubLinkRecords = postgresHubLinkRecords(this.pool, this.q('hub_link_continuations'));
    this.personalNotifications = postgresPersonalNotifications(this.pool, {
      people: this.q('persons'), settings: this.q('personal_notification_settings'), requests: this.q('personal_notification_requests'),
      inboxItems: this.q('notification_inbox_items'), profiles: this.q('person_profiles'),
    });
    const inbox = postgresNotificationInbox(this.pool, {
      signals: this.q('notification_signals'), items: this.q('notification_inbox_items'), requests: this.q('notification_inbox_requests'),
      membership: this.q('team_members'), settings: this.q('personal_notification_settings'), app: this.q('app_drafts'),
      environment: this.q('app_environments'), deployment: this.q('app_deployments'), availability: this.q('app_availability_checks'),
      journals: this.q('installation_journals'), people: this.q('persons'),
    });
    this.inbox = inbox;
    this.notificationInbox = inbox;
    this.workerProcessingReports = postgresWorkerProcessingReports(this.pool, this.q('worker_processing_reports'));
    this.appDeployments = postgresAppDeployments(this.pool, { deployments: this.q('app_deployments'), reviews: this.q('workspace_reviews'),
      environments: this.q('app_environments'), apps: this.q('app_drafts'), membership: this.q('team_members') }, recordActivity, inbox.publish);
    this.appCheckpoints = postgresAppCheckpoints(this.pool, this.q('app_checkpoints'), this.q('team_members'));
    this.registryHandovers = postgresRegistryHandovers(this.pool, this.workspaceReviews.readWorkspaceReview, {
      handovers: this.q('registry_handovers'), reviews: this.q('workspace_reviews'),
      membership: this.q('team_members'), deployments: this.q('app_deployments'),
    });
    this.serviceDrafts = postgresServiceDrafts(this.pool, { drafts: this.q('service_drafts'), apps: this.q('app_drafts'),
      environments: this.q('app_environments'), members: this.q('team_members'), reviews: this.q('workspace_reviews'), deployments: this.q('app_deployments') });
    this.serviceAdvertisements = postgresServiceAdvertisements(this.pool, {
      advertisements: this.q('hub_service_advertisements'), links: this.q('marketplace_links'),
    });
    this.serverRunners = postgresServerRunners(this.pool, this.q('server_runner_teams'), this.q('team_members'));
    this.marketplacePairings = postgresMarketplacePairing(this.pool, { pairings: this.q('marketplace_pairings'),
      links: this.q('marketplace_links'), members: this.q('team_members'), journals: this.q('installation_journals') });
    this.serviceRelay = postgresServiceRelay(this.pool, {
      advertisements: this.q('hub_service_advertisements'), links: this.q('marketplace_links'),
      keys: this.q('hub_service_relay_keys'), messages: this.q('hub_service_relay_messages'),
    }, Date.now);
    this.serviceRequests = postgresSpokeServiceRequests(this.pool, { requests: this.q('spoke_service_requests'),
      apps: this.q('app_drafts'), environments: this.q('app_environments'), members: this.q('team_members') });
    this.teamBackupPolicy = postgresTeamBackupPolicy(this.pool, this.q('team_backup_policies'), this.q('team_members'));
    this.appBuilds = postgresAppBuilds(this.pool, { builds: this.q('app_builds'), apps: this.q('app_drafts'),
      environments: this.q('app_environments'), membership: this.q('team_members') }, recordActivity);
    this.listAppWork = postgresAppWork(this.pool, { deployments: this.q('app_deployments'), builds: this.q('app_builds'),
      reviews: this.q('workspace_reviews'),
      membership: this.q('team_members') });
    this.listTeamActivity = postgresTeamActivity(this.pool, { audit: this.q('audit_log'), membership: this.q('team_members') });
    // Execution can spend minutes at the provider and still needs ordinary store reads/writes.
    // Keep these lock connections separate from the Store's request pool.
    this.releaseExecutionPool = new Pool({ max: 4, connectionTimeoutMillis: 3_000,
      ...(options.connectionString ? { connectionString: options.connectionString } : {}) });
  }

  private q(table: string): string {
    return `${this.schema}.${table}`;
  }

  async getAgentConfiguration(projectId: string) {
    const { rows } = await this.pool.query<{ revision: number; yaml: string }>(
      `SELECT revision, yaml FROM ${this.q('agent_configuration')} WHERE project_id = $1`, [projectId]);
    return rows[0];
  }

  async saveAgentConfiguration(projectId: string, current: number, yaml: string) {
    const table = this.q('agent_configuration');
    const result = current === 0
      ? await this.pool.query(`INSERT INTO ${table} (project_id, revision, yaml) VALUES ($1, 1, $2) ON CONFLICT DO NOTHING`, [projectId, yaml])
      : await this.pool.query(`UPDATE ${table} SET revision = revision + 1, yaml = $2 WHERE project_id = $1 AND revision = $3`, [projectId, yaml, current]);
    return result.rowCount === 1;
  }

  async listAgentRuns(projectId: string) {
    const { rows } = await this.pool.query<{ record: AgentRun }>(`SELECT
      CASE WHEN finished_at IS NULL AND started_at <= clock_timestamp() - interval '5 minutes'
        THEN record || '{"status":"interrupted"}'::jsonb ELSE record END AS record
      FROM ${this.q('agent_runs')} WHERE project_id = $1 ORDER BY started_at DESC, id DESC LIMIT 20`, [projectId]);
    return rows.map(row => row.record);
  }

  async claimAgentRun({ projectId, run, batchKey, inputKeys, concurrency, intervalMinutes }: AgentRunClaim) {
    const table = this.q('agent_runs');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [this.schema + '/agent/' + projectId]);
      const interrupted = { status: 'interrupted', finishedAt: new Date().toISOString() };
      await client.query(`UPDATE ${table} SET finished_at = clock_timestamp(), record = record || $2::jsonb
        WHERE project_id = $1 AND finished_at IS NULL AND started_at <= clock_timestamp() - interval '5 minutes'`,
      [projectId, interrupted]);
      const result = await client.query(`INSERT INTO ${table} (project_id, id, batch_key, input_keys, record)
        SELECT $1, $2, $3, $4, $5
        WHERE (SELECT count(*) FROM ${table} WHERE project_id = $1 AND finished_at IS NULL) < $6
          AND NOT EXISTS (SELECT 1 FROM ${table} WHERE project_id = $1 AND
            ((finished_at IS NULL AND input_keys && $4) OR
             (batch_key = $3 AND record ->> 'status' NOT IN ('retry', 'interrupted') AND started_at > clock_timestamp() - make_interval(mins => $7))))`,
      [projectId, run.id, batchKey, inputKeys, run, concurrency, intervalMinutes]);
      await client.query('COMMIT');
      return result.rowCount === 1;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async isAgentRunActive(projectId: string, runId: string) {
    const result = await this.pool.query(`SELECT id FROM ${this.q('agent_runs')}
      WHERE project_id = $1 AND id = $2 AND finished_at IS NULL AND started_at > clock_timestamp() - interval '5 minutes'`,
    [projectId, runId]);
    return result.rowCount === 1;
  }

  async finishAgentRun(projectId: string, runId: string, outcome: AgentRunOutcome) {
    await this.pool.query(`UPDATE ${this.q('agent_runs')} SET finished_at = clock_timestamp(), record = record || $3::jsonb
      WHERE project_id = $1 AND id = $2 AND finished_at IS NULL`,
    [projectId, runId, { ...outcome, finishedAt: new Date().toISOString() }]);
  }

  async getSupportEmbedOrigins(projectId: string) {
    const { rows } = await this.pool.query<{ revision: number; origins: string[] }>(
      `SELECT revision,origins FROM ${this.q('support_embed_origins')} WHERE project_id=$1`, [projectId]);
    return rows[0];
  }

  async saveSupportEmbedOrigins(projectId: string, revision: number, origins: string[]) {
    const table = this.q('support_embed_origins');
    const args = [projectId, JSON.stringify(origins)];
    const result = revision === 0 ? await this.pool.query(`INSERT INTO ${table} (project_id,revision,origins)
      VALUES ($1,1,$2) ON CONFLICT DO NOTHING`, args) : await this.pool.query(`UPDATE ${table} SET origins=$2,revision=revision+1
      WHERE project_id=$1 AND revision=$3`, [...args, revision]);
    return result.rowCount === 1;
  }

  async getSupportContact(projectId: string, reporter: string) {
    const { rows } = await this.pool.query<{ person_id: string; hub_alias: string | null }>(
      `SELECT person_id, hub_alias FROM ${this.q('support_contacts')} WHERE project_id=$1 AND reporter=$2`, [projectId, reporter]);
    const row = rows[0];
    return row && { personId: row.person_id, ...(row.hub_alias ? { hubAlias: row.hub_alias } : {}) };
  }

  async putSupportContact(projectId: string, reporter: string, value: SupportContact) {
    await this.pool.query(`INSERT INTO ${this.q('support_contacts')} (project_id,reporter,person_id,hub_alias)
      VALUES ($1,$2,$3,$4) ON CONFLICT (project_id,reporter)
      DO UPDATE SET hub_alias=EXCLUDED.hub_alias WHERE support_contacts.person_id=EXCLUDED.person_id`,
    [projectId, reporter, value.personId, value.hubAlias ?? null]);
  }

  private async feedbackCredit(client: Pool | PoolClient, projectId: string, id: string): Promise<FeedbackCredit | undefined> {
    const { rows } = await client.query<{ person_id: string; actor_kind: FeedbackCredit['actorKind']; actor_id: string;
      cycle_start: Date; credits: number; proposal_id: string | null; released: boolean }>(
      `SELECT person_id,actor_kind,actor_id,cycle_start,credits,proposal_id,released FROM ${this.q('support_credits')}
        WHERE project_id=$1 AND id=$2`, [projectId, id]);
    const row = rows[0];
    return row && { id, personId: row.person_id, actorKind: row.actor_kind, actorId: row.actor_id,
      cycleStart: row.cycle_start.toISOString(), credits: row.credits,
      ...(row.proposal_id ? { proposalId: row.proposal_id } : {}), ...(row.released ? { released: true } : {}) };
  }

  getFeedbackCredit(projectId: string, id: string) {
    return this.feedbackCredit(this.pool, projectId, id);
  }

  async reserveFeedbackCredit(projectId: string, value: FeedbackCredit, now: string) {
    const actor = { kind: value.actorKind, id: value.actorId };
    const cycle = developmentCycle(new Date(now));
    const write = async (client: PoolClient) => {
      await this.lockProposalProject(client, projectId);
      const prior = await this.feedbackCredit(client, projectId, value.id);
      if (prior) return ok(prior.personId === value.personId && prior.actorId === value.actorId &&
        prior.credits === value.credits && !prior.released);
      if (actor.kind === 'team') {
        await client.query(`SELECT invoice_ref FROM ${this.q('development_periods')}
          WHERE team_id=$1 AND project_id=$2 AND cycle_start=$3 FOR UPDATE`, [actor.id, projectId, cycle.cycleStart]);
      }
      const { ballot, period } = await this.proposalBallotBudget(client, projectId, actor, cycle);
      if (value.cycleStart !== cycle.cycleStart || ballot.available < value.credits) return ok(false);
      await client.query(`INSERT INTO ${this.q('support_credits')}
        (project_id,id,person_id,actor_kind,actor_id,cycle_start,scope,invoice_ref,credits)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [projectId, value.id, value.personId, value.actorKind, value.actorId,
        value.cycleStart, period?.scope ?? null, period?.invoiceRef ?? null, value.credits]);
      return ok(true);
    };
    const result = await (actor.kind === 'team' ? this.withMarketplaceBuyer(actor.id, write) : this.inTransaction(write));
    return result.ok && result.value;
  }

  async settleFeedbackCredit(projectId: string, id: string, now: string, proposalId?: string) {
    const result = await this.inTransaction(async client => {
      await this.lockProposalProject(client, projectId);
      const cycle = developmentCycle(new Date(now));
      await client.query(`UPDATE ${this.q('support_credits')} c SET proposal_id=$4, released=($4::uuid IS NULL)
        WHERE c.project_id=$1 AND c.id=$2 AND c.cycle_start=$3 AND c.proposal_id IS NULL AND NOT c.released
        AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM ${this.q('support_proposals')} WHERE project_id=$1 AND id=$4))
        AND (c.actor_kind='person' OR EXISTS (SELECT 1 FROM ${this.q('development_periods')} p
          WHERE p.scope=c.scope AND p.invoice_ref=c.invoice_ref AND p.payment='paid'))`,
      [projectId, id, cycle.cycleStart, proposalId ?? null]);
      return ok(await this.feedbackCredit(client, projectId, id));
    });
    return result.ok ? result.value : undefined;
  }

  async trackFeedbackCredit(projectId: string, reportId: string) {
    await this.pool.query(`INSERT INTO ${this.q('support_credit_links')} (project_id,report_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
      [projectId, reportId]);
  }

  async listTrackedFeedbackCredits(projectId: string) {
    const { rows } = await this.pool.query<{ report_id: string }>(
      `SELECT report_id FROM ${this.q('support_credit_links')} WHERE project_id=$1`, [projectId]);
    return rows.map(row => row.report_id);
  }

  async untrackFeedbackCredit(projectId: string, reportId: string) {
    await this.pool.query(`DELETE FROM ${this.q('support_credit_links')} WHERE project_id=$1 AND report_id=$2`, [projectId, reportId]);
  }

  async listProposalReporters(projectId: string, id: string) {
    const { rows } = await this.pool.query<{ reporter: string }>(
      `SELECT DISTINCT reporter FROM ${this.q('support_reports')} WHERE project_id=$1
        AND report_record ->> 'proposalRef'=$2 AND report_record ->> 'published'='true'`, [projectId, id]);
    return rows.map(row => row.reporter);
  }

  async listProposalVoters(projectId: string, id: string) {
    const { rows } = await this.pool.query<{ person_id: string }>(`
      WITH voters AS (
        SELECT DISTINCT actor_kind, actor_id, cast_by FROM ${this.q('proposal_ballots')} b
        WHERE project_id=$1 AND allocations @> jsonb_build_array(jsonb_build_object('proposalId', $2::text))
      )
      SELECT coalesce(cast_by,actor_id) AS person_id FROM voters WHERE cast_by IS NOT NULL OR actor_kind='person'
      UNION
      SELECT m.person_id FROM voters v JOIN ${this.q('team_members')} m ON m.team_id=v.actor_id
        WHERE v.actor_kind='team' AND v.cast_by IS NULL AND m.role='owner'
      UNION
      SELECT person_id FROM ${this.q('support_credits')} WHERE project_id=$1 AND proposal_id=$2::uuid
      UNION
      SELECT b.cast_by FROM ${this.q('team_priority_periods')} b
        JOIN ${this.q('team_members')} m ON m.team_id=b.team_id AND m.person_id=b.cast_by AND m.role='owner'
        WHERE b.project_id=$1 AND b.allocations @> jsonb_build_array(jsonb_build_object('proposalId', $2::text))
      UNION
      SELECT reporter_id FROM ${this.q('priority_credit_support')}
        WHERE project_id=$1 AND proposal_id=$2::uuid AND state='converted' AND credits>reversed_units`, [projectId, id]);
    return rows.map(row => row.person_id);
  }

  async listProposalDelivery(projectId: string, id: string) {
    const { rows } = await this.pool.query<{ record: ProposalDeliveryStep }>(
      `SELECT record FROM ${this.q('proposal_delivery')} WHERE project_id=$1 AND proposal_id=$2 ORDER BY revision`, [projectId, id]);
    return rows.map(row => row.record);
  }

  async listPendingProposalDelivery(projectId: string) {
    const { rows } = await this.pool.query<{ proposal_id: string; record: ProposalDeliveryStep }>(
      `SELECT proposal_id, record FROM ${this.q('proposal_delivery')} WHERE project_id=$1 AND NOT projected
        AND record ->> 'action' IN ('start','stage','request-changes','publish') ORDER BY revision`, [projectId]);
    return rows.map(row => ({ proposalId: row.proposal_id, event: row.record }));
  }

  async confirmProposalProjection(projectId: string, eventId: string) {
    await this.pool.query(`UPDATE ${this.q('proposal_delivery')} SET projected=true WHERE project_id=$1 AND event_id=$2`, [projectId, eventId]);
  }

  async saveProposalDelivery(projectId: string, id: string, event: ProposalDeliveryStep) {
    const table = this.q('proposal_delivery');
    const result = await this.pool.query(`INSERT INTO ${table} (project_id,proposal_id,revision,event_id,record)
      SELECT $1::text,$2::uuid,$3::integer,$4::uuid,$5::jsonb WHERE $3 = 1 + coalesce(
        (SELECT max(revision) FROM ${table} WHERE project_id=$1 AND proposal_id=$2), 0)
      ON CONFLICT DO NOTHING`, [projectId, id, event.revision + 1, event.id, event]);
    return result.rowCount === 1;
  }

  async saveProposalMilestone(projectId: string, id: string, milestone: ProposalMilestone) {
    const result = await this.inTransaction(async client => {
      await this.lockProposalProject(client, projectId);
      const table = this.q('proposal_milestones');
      const keys = [projectId, id];
      const { rows } = await client.query<{ record: ProposalMilestone }>(
        `SELECT record FROM ${table} WHERE project_id=$1 AND proposal_id=$2`, keys);
      const prior = rows.find(row => row.record.state === milestone.state)?.record;
      if (milestone.phase) {
        if (!prior || !milestone.phaseAt || prior.at > milestone.phaseAt) return ok(false);
        if (rows.some(row => row.record.state === 'delivered') || (prior.phaseAt && prior.phaseAt >= milestone.phaseAt)) return ok(true);
        await client.query(`UPDATE ${table} SET record=$3 WHERE project_id=$1 AND proposal_id=$2 AND state='in-progress'`,
          [...keys, { ...prior, phase: milestone.phase, phaseAt: milestone.phaseAt }]);
        return ok(true);
      }
      if (prior) {
        const { phase: _phase, phaseAt: _phaseAt, ...saved } = prior;
        return ok(isDeepStrictEqual(saved, milestone));
      }
      if (milestone.state === 'delivered' && !rows.some(row => row.record.state === 'in-progress' && row.record.at <= milestone.at)) {
        return ok(false);
      }
      const written = await client.query(`INSERT INTO ${table} (project_id,proposal_id,event_id,state,record)
        SELECT $1,$2,$3,$4,$5 FROM ${this.q('support_proposals')} WHERE project_id=$1 AND id=$2 ON CONFLICT DO NOTHING`,
      [...keys, milestone.id, milestone.state, milestone]);
      return ok(written.rowCount === 1);
    });
    return result.ok && result.value;
  }

  async confirmProposalNotices(projectId: string, milestoneId: string) {
    await this.pool.query(`UPDATE ${this.q('proposal_milestones')} SET notices_scheduled=true WHERE project_id=$1 AND event_id=$2`,
      [projectId, milestoneId]);
  }

  async listProposalMilestones(projectId: string) {
    const { rows } = await this.pool.query<{ proposal_id: string; record: ProposalMilestone }>(
      `SELECT proposal_id,record FROM ${this.q('proposal_milestones')} WHERE project_id=$1 AND NOT notices_scheduled LIMIT 50`, [projectId]);
    return rows.map(row => ({ proposalId: row.proposal_id, milestone: row.record }));
  }

  async latestProposalMilestone(projectId: string, id: string) {
    const { rows } = await this.pool.query<{ record: ProposalMilestone }>(
      `SELECT record FROM ${this.q('proposal_milestones')} WHERE project_id=$1 AND proposal_id=$2
        ORDER BY (state='delivered') DESC LIMIT 1`, [projectId, id]);
    return rows[0]?.record;
  }

  async queueProposalNotice(value: Omit<ProposalNotice, 'attempts' | 'leaseId'>) {
    await this.pool.query(`INSERT INTO ${this.q('proposal_notices')} (id,person_id,record,due)
      VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [value.id, value.personId, value, value.milestone.at]);
  }

  async leaseProposalNotices(now: string) {
    const table = this.q('proposal_notices');
    const leaseId = randomUUID();
    const { rows } = await this.pool.query<{ record: Omit<ProposalNotice, 'attempts' | 'leaseId'>; attempts: number }>(`
      WITH jobs AS (SELECT id FROM ${table} WHERE NOT done AND due <= $1 ORDER BY due,id LIMIT 50 FOR UPDATE SKIP LOCKED)
      UPDATE ${table} n SET due=$1::timestamptz+interval '2 minutes', attempts=n.attempts+1, lease_id=$2
      FROM jobs WHERE n.id=jobs.id RETURNING n.record,n.attempts`, [now, leaseId]);
    return rows.map(row => ({ ...row.record, attempts: row.attempts, leaseId }));
  }

  async settleProposalNotice(notice: ProposalNotice, retryAt?: string, sentAt?: string) {
    await this.pool.query(`UPDATE ${this.q('proposal_notices')} SET done=($3::timestamptz IS NULL), due=coalesce($3,due), lease_id=NULL, sent_at=$4
      WHERE id=$1 AND lease_id=$2`, [notice.id, notice.leaseId, retryAt ?? null, sentAt ?? null]);
  }

  private async priorityProgramActive(client: Pool | PoolClient, projectId: string, cycleStart: string) {
    const program = await client.query(
      `SELECT 1 FROM ${this.q('priority_credit_programs')} WHERE project_id=$1 AND cutover_at <= $2`, [projectId, cycleStart]);
    return Boolean(program.rowCount);
  }

  private async proposalBallotBudget(client: Pool | PoolClient, projectId: string, actor: ProposalBallotActor,
    cycle: ReturnType<typeof developmentCycle>) {
    if (await this.priorityProgramActive(client, projectId, cycle.cycleStart)) {
      return { ballot: ballotValue(cycle, 0, 0) };
    }
    const ballots = this.q('proposal_ballots');
    const keys = [projectId, actor.kind, actor.id, cycle.cycleStart];
    const prior = await client.query<Pick<ProposalBallotInput, 'revision' | 'allocations'>>(
      `SELECT revision, allocations FROM ${ballots} WHERE project_id=$1 AND actor_kind=$2 AND actor_id=$3 AND cycle_start=$4`, keys);
    const stored = prior.rows[0] && { ...prior.rows[0], cycleStart: cycle.cycleStart };
    const feedback = await client.query<{ credits: string }>(`SELECT coalesce(sum(credits),0) AS credits FROM ${this.q('support_credits')}
      WHERE project_id=$1 AND actor_kind=$2 AND actor_id=$3 AND cycle_start=$4 AND NOT released`, keys);
    const reserved = Number(feedback.rows[0]?.credits ?? 0);
    if (actor.kind === 'person') return { ballot: ballotValue(cycle, 1, reserved, stored) };
    const result = await client.query<{ record: unknown; used: string }>(`
      SELECT p.record, (SELECT coalesce(sum(d.credits), 0) FROM ${this.q('development_allocations')} d
        WHERE d.scope = p.scope AND d.invoice_ref = p.invoice_ref) AS used
      FROM ${this.q('development_periods')} p WHERE p.team_id=$1 AND p.project_id=$2 AND p.cycle_start=$3 AND p.payment='paid'`,
    [actor.id, projectId, cycle.cycleStart]);
    const row = result.rows[0];
    if (!row) return { ballot: ballotValue(cycle, 0, 0, stored) };
    const period = DevelopmentPeriodSchema.parse(row.record);
    if (period.price.unitQuantity !== undefined) return { ballot: ballotValue(cycle, 0, 0, stored) };
    return { period, ballot: ballotValue(cycle, period.price.plan.monthlyCredits, Number(row.used) + reserved, stored) };
  }

  async getProposalBallot(projectId: string, actor: ProposalBallotActor, now: string) {
    return (await this.proposalBallotBudget(this.pool, projectId, actor, developmentCycle(new Date(now)))).ballot;
  }

  private async lockProposalProject(client: PoolClient, projectId: string) {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [this.schema + '/voting/' + projectId]);
  }

  async putProposalBallot(projectId: string, actor: ProposalBallotActor, now: string, input: ProposalBallotInput) {
    return this.putAttributedProposalBallot(projectId, actor, now, input);
  }

  async putAttributedProposalBallot(projectId: string, actor: ProposalBallotActor, now: string, input: ProposalBallotInput, castBy?: string) {
    const cycle = developmentCycle(new Date(now));
    const write = async (client: PoolClient) => {
      await this.lockProposalProject(client, projectId);
      if (actor.kind === 'team') {
        // This row is also locked by legacy allocation writes and Stripe invoice updates.
        await client.query(`SELECT invoice_ref FROM ${this.q('development_periods')}
          WHERE team_id=$1 AND project_id=$2 AND cycle_start=$3 FOR UPDATE`, [actor.id, projectId, cycle.cycleStart]);
      }
      if (await this.priorityProgramActive(client, projectId, cycle.cycleStart)) {
        return err({ code: 'conflict', reason: 'Use the project’s Proposal priorities page to allocate team credits.' });
      }
      const { ballot, period } = await this.proposalBallotBudget(client, projectId, actor, cycle);
      const result = checkProposalBallot(input, ballot, await this.proposalRanking(client, projectId, cycle.cycleStart));
      if (!result.ok || result.value.revision === ballot.revision) return result;
      const { allocations, revision } = result.value;
      await client.query(`INSERT INTO ${this.q('proposal_ballots')}
        (project_id, actor_kind, actor_id, cycle_start, scope, invoice_ref, revision, allocations, credits, cast_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        ON CONFLICT (project_id, actor_kind, actor_id, cycle_start)
        DO UPDATE SET revision = EXCLUDED.revision, allocations = EXCLUDED.allocations, credits = EXCLUDED.credits, cast_by = EXCLUDED.cast_by`,
      [projectId, actor.kind, actor.id, cycle.cycleStart, period?.scope ?? null, period?.invoiceRef ?? null,
        revision, JSON.stringify(allocations), allocations.reduce((sum, row) => sum + row.credits, 0), castBy ?? null]);
      return result;
    };
    return actor.kind === 'team' ? this.withMarketplaceBuyer(actor.id, write) : this.inTransaction(write);
  }

  private async teamPriorityAt(client: Pool | PoolClient, scope: Parameters<TeamPriorityStore['readTeamPriority']>[0]) {
    const { projectId, teamId, personId, now } = scope;
    const cycle = developmentCycle(new Date(now));
    const { rows: [row] } = await client.query<{ revision: number | null; allocations: ProposalBallotInput['allocations'] | null; shortlist: string[]; reserved: number; consumed: number;
      converted: number; convertedAllocations: ProposalBallotInput['allocations']; paidCapacity: number; supportPaid: number; paidAllocations: FundedVote[] | null }>(`
      SELECT b.revision, b.allocations, b.paid_allocations AS "paidAllocations",
        CASE WHEN d.record ->> 'late' = 'true' THEN 0
          ELSE COALESCE((d.record ->> 'netPaidCredits')::integer, 0) END AS "paidCapacity", ARRAY(
        SELECT proposal_id::text FROM ${this.q('team_priority_shortlists')} s
        WHERE s.project_id=p.project_id AND s.team_id=$2 ORDER BY proposal_id
      ) AS shortlist, (
        SELECT coalesce(jsonb_agg(jsonb_build_object('proposalId', proposal_id, 'credits', units) ORDER BY proposal_id), '[]'::jsonb)
        FROM (
          SELECT proposal_id, sum(credits-reversed_units) units
          FROM ${this.q('priority_credit_support')} r
          WHERE r.project_id=p.project_id AND r.team_id=$2 AND r.cycle_start=$5
            AND r.state='converted' AND r.reversed_units < r.credits
          GROUP BY proposal_id
        ) converted
      ) AS "convertedAllocations", support.reserved, support.consumed, support.converted, support.paid AS "supportPaid"
      FROM ${this.q('priority_credit_programs')} p
      JOIN ${this.q('team_members')} m ON m.team_id=$2 AND m.person_id=$3 AND m.role='owner'
      LEFT JOIN ${this.q('team_priority_enrollments')} e ON e.project_id=p.project_id AND e.team_id=$2
      LEFT JOIN ${this.q('team_priority_periods')} b ON b.project_id=p.project_id
        AND b.team_id=$2 AND b.cycle_start=$5
      LEFT JOIN ${this.q('development_periods')} d ON d.team_id=$2 AND d.project_id=p.project_id
        AND d.cycle_start=$5 AND d.payment='paid'
      CROSS JOIN LATERAL (
        SELECT
          coalesce(sum(credits-reversed_units) FILTER (WHERE state='reserved'),0)::int AS reserved,
          coalesce(sum(credits-reversed_units) FILTER (WHERE state='support_used'),0)::int AS consumed,
          coalesce(sum(credits-reversed_units) FILTER (WHERE state='converted'),0)::int AS converted,
          coalesce(sum(paid_units) FILTER (WHERE state <> 'released'),0)::int AS paid
        FROM ${this.q('priority_credit_support')} r
        WHERE r.project_id=p.project_id AND r.team_id=$2 AND r.cycle_start=$5
      ) support
      WHERE p.project_id=$1 AND p.cutover_at <= $5 AND (e.admitted_at <= $4 OR p.open_enrollment)
    `, [projectId, teamId, personId, now, cycle.cycleStart]);
    if (row) return { ...fundedTeamPriorityState(projectId, cycle, row.revision ?? 0, row.allocations ?? [], row.shortlist,
      { reserved: row.reserved, supportUsed: row.consumed, converted: row.converted }, row.paidCapacity),
      convertedAllocations: row.convertedAllocations, paidAllocations: row.paidAllocations ?? [], supportPaid: row.supportPaid };
  }

  private async materializePriorityEnrollment(client: PoolClient, projectId: string, teamId: string, now: string) {
    await client.query(`INSERT INTO ${this.q('team_priority_enrollments')} (project_id,team_id,admitted_at)
      VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [projectId, teamId, now]);
  }

  async readTeamPriority(scope: Parameters<TeamPriorityStore['readTeamPriority']>[0]): Promise<import("./team-priority.ts").TeamPriorityState | undefined> {
    const state = await this.teamPriorityAt(this.pool, scope);
    return state && { ballot: state.ballot, shortlisted: state.shortlisted, convertedAllocations: state.convertedAllocations };
  }

  async writeTeamPriority(scope: Parameters<TeamPriorityStore['writeTeamPriority']>[0],
    write: Parameters<TeamPriorityStore['writeTeamPriority']>[1]): ReturnType<TeamPriorityStore['writeTeamPriority']> {
    const { projectId, teamId, personId } = scope;
    type Outcome = Awaited<ReturnType<TeamPriorityStore['writeTeamPriority']>>;
    const result = await this.withMarketplaceBuyer<Outcome>(teamId, async client => {
      await this.lockProposalProject(client, projectId);
      await client.query(`SELECT role FROM ${this.q('team_members')} WHERE team_id=$1 AND person_id=$2 FOR SHARE`, [teamId, personId]);
      const state = await this.teamPriorityAt(client, scope);
      if (!state) return ok({ status: 404 });
      const period = [projectId, teamId, state.ballot.budget.startsAt];
      const coordinates = [...period, personId, write.key];
      const requests = this.q('team_priority_ballot_requests');
      const payload = { revision: write.revision, draft: write.draft };
      const prior = await client.query<{ payload: unknown; result: typeof state.ballot }>(
        `SELECT payload,result FROM ${requests} WHERE project_id=$1 AND team_id=$2 AND cycle_start=$3 AND person_id=$4 AND request_key=$5`, coordinates);
      if (prior.rows[0]) return ok(isDeepStrictEqual(prior.rows[0].payload, payload)
        ? prior.rows[0].result : { status: 409, reason: 'That idempotency key was already used for a different ballot.' });

      const next = planTeamPriority(state, write, await this.proposalRanking(client, projectId, state.ballot.budget.startsAt, 'team'), teamId);
      if ('status' in next) return ok(next);
      await this.materializePriorityEnrollment(client, projectId, teamId, scope.now);
      const table = this.q('team_priority_periods');
      const { budget } = state.ballot;
      const direct = state.ballot.allocations.reduce((sum, allocation) => sum + allocation.credits, 0);
      const outside = budget.allocated - direct + budget.reserved + budget.supportUsed - state.supportPaid;
      const funding = fundTeamVotes(state.ballot.allocations, next.ballot.allocations, state.paidAllocations, outside, scope.now);
      await client.query(`INSERT INTO ${table} (project_id,team_id,cycle_start,cast_by,revision,allocations,paid_allocations)
        VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (project_id,team_id,cycle_start)
        DO UPDATE SET cast_by=EXCLUDED.cast_by, revision=EXCLUDED.revision, allocations=EXCLUDED.allocations,paid_allocations=EXCLUDED.paid_allocations`,
      [...period, personId, next.ballot.budget.revision, JSON.stringify(next.ballot.allocations), JSON.stringify(funding)]);
      if (!isDeepStrictEqual(state.shortlisted, next.shortlisted)) {
        const shortlist = this.q('team_priority_shortlists');
        await client.query(`DELETE FROM ${shortlist} WHERE project_id=$1 AND team_id=$2 AND NOT (proposal_id = ANY($3::uuid[]))`,
          [projectId, teamId, next.shortlisted]);
        await client.query(`INSERT INTO ${shortlist} (project_id,team_id,proposal_id)
          SELECT $1,$2,id FROM unnest($3::uuid[]) AS id ON CONFLICT DO NOTHING`, [projectId, teamId, next.shortlisted]);
      }
      await client.query(`INSERT INTO ${requests} (project_id,team_id,cycle_start,person_id,request_key,payload,result)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`, [...coordinates, payload, next.ballot]);
      return ok(next.ballot);
    });
    return result.ok ? result.value : { status: 404 };
  }

  private supportIntentColumns = 'id, project_id AS "projectId", publisher_id AS "publisherId", reporter_id AS "reporterId", report_alias AS "reportAlias", payload, expires_at AS "expiresAt", result';

  private async supportIntent(client: Pool | PoolClient, projectId: string, intentId: string) {
    if (!z.uuid().safeParse(intentId).success) return;
    const { rows: [row] } = await client.query<Omit<SupportIntent, 'expiresAt'> & { expiresAt: Date }>(
      `SELECT ${this.supportIntentColumns} FROM ${this.q('priority_credit_intents')} WHERE project_id=$1 AND id=$2`, [projectId, intentId]);
    if (row) return { ...row, expiresAt: row.expiresAt.toISOString() };
  }

  readSupportIntent(projectId: string, intentId: string) {
    return this.supportIntent(this.pool, projectId, intentId);
  }

  registerSupportIntent(publisherId: string, reporterId: string, key: string, input: SupportIntentWrite, now: string): Promise<SupportIntent | SupportPriorityError>;
  registerSupportIntent(publisherId: string, reporterId: string, key: string, input: SupportIntentWrite, now: string,
    clock?: SupportPriorityClock): Promise<SupportIntent | SupportPriorityError>;
  async registerSupportIntent(publisherId: string, reporterId: string, key: string, input: SupportIntentWrite, now: string,
    clock?: SupportPriorityClock): Promise<SupportIntent | SupportPriorityError> {
    const { projectId, reportAlias } = input;
    const table = this.q('priority_credit_intents');
    const cycle = developmentCycle(new Date(now));
    const result = await this.inTransaction<SupportIntent | SupportPriorityError>(async client => {
      await this.lockProposalProject(client, projectId);
      if (!await this.priorityProgramActive(client, projectId, cycle.cycleStart) &&
          !(clock && await this.teamPriorityAt(client, { projectId, teamId: clock.teamId, personId: reporterId, now: clock.at }))) {
        return ok({ status: 404 });
      }
      const record = await client.query<{ id: string }>(`SELECT id FROM ${table}
        WHERE project_id=$1 AND publisher_id=$2 AND request_key=$3`, [projectId, publisherId, key]);
      if (record.rows[0]) {
        const previous = await this.supportIntent(client, projectId, record.rows[0].id);
        return ok(previous && isDeepStrictEqual(previous.payload, input) && previous.reporterId === reporterId
          ? previous : { status: 409 });
      }
      if (input.credits === 0 || input.priorReservationId) {
        const prior = input.priorReservationId && await this.supportReservation(client, projectId, publisherId, input.priorReservationId);
        if (!prior || prior.reporterId !== reporterId || prior.reportAlias !== reportAlias || prior.state !== 'reserved' ||
            supportReservationView(prior, now, this.supportCreditCycle(prior.teamId, now, clock)).state !== 'reserved') {
          return ok({ status: 404 });
        }
      }
      const id = randomUUID();
      const expiresAt = new Date(Date.parse(now) + 600_000).toISOString();
      await client.query(`INSERT INTO ${table} (id,project_id,publisher_id,reporter_id,report_alias,request_key,payload,expires_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, projectId, publisherId, reporterId, reportAlias, key, input, expiresAt]);
      return ok({ id, projectId, publisherId, reporterId, reportAlias, payload: input, expiresAt });
    });
    return result.ok ? result.value : { status: 404 };
  }

  private async supportReservation(client: Pool | PoolClient, projectId: string, publisherId: string, id: string) {
    if (!z.uuid().safeParse(id).success) return;
    type Row = Parameters<typeof supportReservationView>[0] & {
      teamId: string; reporterId: string; reportAlias: string; paidUnits: number;
    };
    const { rows: [row] } = await client.query<Row>(
      `SELECT id, team_id AS "teamId", reporter_id AS "reporterId", report_alias AS "reportAlias",
        cycle_start AS "cycleStart", credits, state, revision, proposal_id AS "proposalId", support_used_at AS "supportUsedAt", reserved_at AS "reservedAt", reversed_units AS "reversedUnits", paid_units AS "paidUnits"
      FROM ${this.q('priority_credit_support')} WHERE project_id=$1 AND publisher_id=$2 AND id=$3`, [projectId, publisherId, id]);
    return row;
  }

  private supportCreditCycle(teamId: string, now: string, clock?: SupportPriorityClock) {
    return clock?.teamId === teamId ? clock.at : now;
  }

  readSupportReservation(projectId: string, publisherId: string, id: string, now: string): Promise<SupportReservation | undefined>;
  readSupportReservation(projectId: string, publisherId: string, id: string, now: string, clock?: SupportPriorityClock): Promise<SupportReservation | undefined>;
  async readSupportReservation(projectId: string, publisherId: string, id: string, now: string, clock?: SupportPriorityClock) {
    const row = await this.supportReservation(this.pool, projectId, publisherId, id);
    return row && supportReservationView(row, now, this.supportCreditCycle(row.teamId, now, clock));
  }

  async approveSupportIntent(command: SupportPriorityApproval, projectId: string): Promise<SupportIntent | SupportPriorityError> {
    const { intentId, reporterId, teamId, digest, key, now, clock } = command;
    const result = await this.withMarketplaceBuyer<SupportIntent | SupportPriorityError>(teamId, async client => {
      await this.lockProposalProject(client, projectId);
      await client.query(`SELECT role FROM ${this.q('team_members')} WHERE team_id=$1 AND person_id=$2 FOR SHARE`, [teamId, reporterId]);
      const intent = await this.supportIntent(client, projectId, intentId);
      const state = await this.teamPriorityAt(client, { projectId, teamId, personId: reporterId,
        now: this.supportCreditCycle(teamId, now, clock) });
      if (!intent || intent.reporterId !== reporterId || !state) return ok({ status: 404 });
      if (intent.result) return ok(intent.result.key === key && intent.result.digest === digest && intent.result.teamId === teamId ? intent : { status: 409 });
      const { budget } = state.ballot;
      if (intent.expiresAt <= now || digest !== supportCreditDigest(intent, teamId, budget)) {
        return ok({ status: 409, reason: 'Review the current credit balance and intent again.' });
      }
      const table = this.q('priority_credit_support');
      const period = [projectId, teamId, budget.startsAt];
      const { credits, priorReservationId } = intent.payload;
      let reservationId: string;
      const prior = priorReservationId && await this.supportReservation(client, projectId, intent.publisherId, priorReservationId);
      if (priorReservationId && (!prior || prior.teamId !== teamId || prior.reporterId !== reporterId ||
          prior.reportAlias !== intent.reportAlias || prior.state !== 'reserved' || prior.cycleStart.toISOString() !== budget.startsAt)) {
        return ok({ status: 409, reason: 'This reservation has changed.' });
      }
      if (credits > budget.usable + (prior ? prior.credits - (prior.reversedUnits ?? 0) : 0)) return ok({ status: 422, reason: 'This team has insufficient available credits.' });
      const existing = await client.query(`SELECT id FROM ${table} WHERE project_id=$1 AND publisher_id=$2 AND report_alias=$3
        AND cycle_start=$4 AND state <> 'released'`, [projectId, intent.publisherId, intent.reportAlias, budget.startsAt]);
      if (existing.rowCount && !prior) return ok({ status: 409, reason: 'This report already has an active reservation.' });
      await this.materializePriorityEnrollment(client, projectId, teamId, this.supportCreditCycle(teamId, now, clock));
      await client.query(`INSERT INTO ${this.q('team_priority_periods')} AS p (project_id,team_id,cycle_start,cast_by,revision,allocations)
        VALUES ($1,$2,$3,$4,1,'[]'::jsonb) ON CONFLICT (project_id,team_id,cycle_start)
        DO UPDATE SET revision=p.revision+1`, [...period, reporterId]);
      const spentPaid = state.supportPaid + state.paidAllocations.reduce((sum, entry) => sum + entry.units, 0);
      const freeSpent = budget.allocated + budget.reserved + budget.supportUsed - spentPaid;
      const freeRemaining = Math.max(0, 100 - freeSpent + (prior ? prior.credits - (prior.reversedUnits ?? 0) - prior.paidUnits : 0));
      if (prior) {
        await client.query(`UPDATE ${table} SET state='released', revision=revision+1, changed_at=$2 WHERE id=$1`, [prior.id, now]);
      }
      if (credits === 0 && prior) reservationId = prior.id;
      else {
        reservationId = randomUUID();
        await client.query(`INSERT INTO ${table} (id,project_id,team_id,cycle_start,publisher_id,reporter_id,report_alias,credits,state,reserved_at,paid_units,changed_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'reserved',$9,$10,$9)`,
        [reservationId, ...period, intent.publisherId, reporterId, intent.reportAlias, credits, now, Math.max(0, credits - freeRemaining)]);
      }
      const outcome = { teamId, digest, key, reservationId };
      await client.query(`UPDATE ${this.q('priority_credit_intents')} SET result=$2 WHERE id=$1`, [intent.id, outcome]);
      return ok({ ...intent, result: outcome });
    });
    return result.ok ? result.value : { status: 404 };
  }

  supportReservationOwnedBy(projectId: string, publisherId: string, id: string, teamId: string, personId: string, now: string): Promise<boolean>;
  supportReservationOwnedBy(projectId: string, publisherId: string, id: string, teamId: string, personId: string, now: string,
    clock?: SupportPriorityClock): Promise<boolean>;
  async supportReservationOwnedBy(projectId: string, publisherId: string, id: string, teamId: string, personId: string, now: string,
    clock?: SupportPriorityClock) {
    const row = await this.supportReservation(this.pool, projectId, publisherId, id);
    return Boolean(row && row.teamId === teamId && row.reporterId === personId &&
      supportReservationView(row, now, this.supportCreditCycle(row.teamId, now, clock)).state === 'reserved');
  }

  settleSupportReservation(projectId: string, publisherId: string, id: string, key: string, input: SupportSettlement,
    now: string): Promise<SupportReservation | SupportPriorityError>;
  settleSupportReservation(projectId: string, publisherId: string, id: string, key: string, input: SupportSettlement,
    now: string, clock?: SupportPriorityClock): Promise<SupportReservation | SupportPriorityError>;
  async settleSupportReservation(projectId: string, publisherId: string, id: string, key: string,
    input: SupportSettlement, now: string, clock?: SupportPriorityClock): Promise<SupportReservation | SupportPriorityError> {
    const result = await this.inTransaction<SupportReservation | SupportPriorityError>(async client => {
      await this.lockProposalProject(client, projectId);
      const row = await this.supportReservation(client, projectId, publisherId, id);
      if (!row) return ok({ status: 404 });
      const requests = this.q('priority_credit_support_requests');
      const replay = await client.query<{ payload: unknown; outcome: SupportReservation }>(
        `SELECT payload,outcome FROM ${requests} WHERE reservation_id=$1 AND request_key=$2`, [id, key]);
      if (replay.rows[0]) return ok(isDeepStrictEqual(replay.rows[0].payload, input) ? replay.rows[0].outcome : { status: 409 });
      const cycleTime = this.supportCreditCycle(row.teamId, now, clock);
      const current = supportReservationView(row, now, cycleTime);
      const permitted = input.action === 'convert' ? current.state === 'support_used' : current.state === 'reserved';
      if (!permitted || input.revision !== row.revision) return ok({ status: 409, reason: 'This reservation is no longer available for that action.' });
      if (input.action === 'convert') {
        if (!z.uuid().safeParse(input.proposalId).success) return ok({ status: 422 });
        const proposal = await client.query(`SELECT id FROM ${this.q('support_proposals')} WHERE project_id=$1 AND id=$2`, [projectId, input.proposalId]);
        if (!proposal.rowCount) return ok({ status: 404 });
      }
      const state = input.action === 'convert' ? 'converted' : input.action === 'use_for_support' ? 'support_used' : 'released';
      const revision = row.revision + 1;
      const supportUsedAt = state === 'support_used' ? new Date(now) : row.supportUsedAt;
      await client.query(`UPDATE ${this.q('priority_credit_support')} SET state=$2,revision=$3,proposal_id=$4,
        support_used_at=$5,response_evidence_id=coalesce($6,response_evidence_id),changed_at=$7 WHERE id=$1`,
      [id, state, revision, input.proposalId ?? null, supportUsedAt ?? null, input.responseEvidenceId ?? null, now]);
      await client.query(`UPDATE ${this.q('team_priority_periods')} SET revision=revision+1
        WHERE project_id=$1 AND team_id=$2 AND cycle_start=$3`, [projectId, row.teamId, row.cycleStart]);
      const outcome = supportReservationView({ ...row, state, revision, proposalId: input.proposalId ?? null,
        supportUsedAt: supportUsedAt ?? null }, now, cycleTime);
      await client.query(`INSERT INTO ${requests} (reservation_id,request_key,payload,outcome) VALUES ($1,$2,$3,$4)`,
        [id, key, input, outcome]);
      return ok(outcome);
    });
    return result.ok ? result.value : { status: 404 };
  }

  private async proposalRanking(client: Pool | PoolClient, projectId: string, cycleStart: string,
    actorKind?: ProposalBallotActor['kind']) {
    const result = await client.query<{ proposal_record: SupportProposal; credits: string; supporters: string; feedback: string; status: ProposalStatus | null; milestone: ProposalMilestone | null }>(`
      WITH votes AS (
        SELECT item ->> 'proposalId' AS id, (item ->> 'credits')::bigint AS credits, b.actor_kind, b.actor_id, false AS from_feedback
        FROM ${this.q('proposal_ballots')} b
        LEFT JOIN ${this.q('development_periods')} p USING (scope, invoice_ref)
        CROSS JOIN LATERAL jsonb_array_elements(b.allocations) item
        WHERE b.project_id=$1 AND b.cycle_start=$2 AND ($3::text IS NULL OR b.actor_kind=$3)
          AND (b.actor_kind='person' OR p.payment='paid')
          AND NOT EXISTS (SELECT 1 FROM ${this.q('priority_credit_programs')} program WHERE program.project_id=$1 AND program.cutover_at <= $2)
        UNION ALL
        SELECT c.proposal_id::text, c.credits, c.actor_kind, c.actor_id, true
        FROM ${this.q('support_credits')} c LEFT JOIN ${this.q('development_periods')} p USING (scope, invoice_ref)
        WHERE c.project_id=$1 AND c.cycle_start=$2 AND c.proposal_id IS NOT NULL AND ($3::text IS NULL OR c.actor_kind=$3)
          AND (c.actor_kind='person' OR p.payment='paid')
          AND NOT EXISTS (SELECT 1 FROM ${this.q('priority_credit_programs')} program WHERE program.project_id=$1 AND program.cutover_at <= $2)
        UNION ALL
        SELECT item ->> 'proposalId', (item ->> 'credits')::bigint, 'team', b.team_id, false
        FROM ${this.q('team_priority_periods')} b
        CROSS JOIN LATERAL jsonb_array_elements(b.allocations) item
        WHERE b.project_id=$1 AND b.cycle_start=$2 AND ($3::text IS NULL OR $3='team')
        UNION ALL
        SELECT proposal_id::text, credits-reversed_units, 'team', team_id, true
        FROM ${this.q('priority_credit_support')}
        WHERE project_id=$1 AND cycle_start=$2 AND state='converted' AND credits>reversed_units AND ($3::text IS NULL OR $3='team')
      ), totals AS (
        SELECT id, sum(credits) AS credits, sum(credits) FILTER (WHERE from_feedback) AS feedback,
          count(DISTINCT (actor_kind,actor_id)) AS supporters FROM votes GROUP BY id
      )
      SELECT p.proposal_record, coalesce(t.credits, 0) AS credits, coalesce(t.supporters, 0) AS supporters, coalesce(t.feedback,0) AS feedback, s.record AS status,
        (SELECT record FROM ${this.q('proposal_milestones')} m WHERE m.project_id=p.project_id AND m.proposal_id=p.id
          ORDER BY (m.state='delivered') DESC LIMIT 1) AS milestone
      FROM ${this.q('support_proposals')} p
      LEFT JOIN totals t ON t.id = p.id::text
      LEFT JOIN ${this.q('proposal_status')} s ON s.project_id = p.project_id AND s.proposal_id = p.id
      WHERE p.project_id=$1`, [projectId, cycleStart, actorKind ?? null]);
    const rows: RankedProposal[] = result.rows.map(row => ({ ...row.proposal_record, credits: Number(row.credits),
      supporters: Number(row.supporters), ...(Number(row.feedback) ? { feedbackCredits: Number(row.feedback) } : {}),
      ...(row.milestone ? { milestone: row.milestone } : {}), ...(row.status ? { reviewStatus: row.status } : {}) }));
    return sortProposals(rows);
  }

  listProposalRanking(projectId: string, cycleStart: string) {
    return this.proposalRanking(this.pool, projectId, cycleStart);
  }

  listTeamProposalRanking(projectId: string, cycleStart: string) {
    return this.proposalRanking(this.pool, projectId, cycleStart, 'team');
  }

  async projectProposalStatus(projectId: string, proposalId: string, status: ProposalStatus): Promise<StoreResult<ProposalStatus>> {
    return this.inTransaction<ProposalStatus>(async client => {
      await this.lockProposalProject(client, projectId);
      const keys = [projectId, proposalId];
      const result = await client.query<{ status: ProposalStatus | null }>(`
        SELECT s.record AS status FROM ${this.q('support_proposals')} p LEFT JOIN ${this.q('proposal_status')} s
          ON s.project_id=p.project_id AND s.proposal_id=p.id WHERE p.project_id=$1 AND p.id=$2`, keys);
      if (!result.rows[0]) return err({ code: 'not-found', what: 'proposal', id: proposalId });
      const prior = result.rows[0].status;
      if (isDeepStrictEqual(prior, status)) return ok(status);
      if (status.revision !== (prior?.revision ?? 0) + 1) return err({ code: 'conflict', reason: 'This proposal has a different review revision.' });
      await client.query(`INSERT INTO ${this.q('proposal_status')} (project_id, proposal_id, revision, record)
        VALUES ($1,$2,$3,$4) ON CONFLICT (project_id, proposal_id) DO UPDATE SET revision=EXCLUDED.revision, record=EXCLUDED.record`,
      [...keys, status.revision, status]);
      return ok(status);
    });
  }

  async getProposalReview(projectId: string, proposalId: string) {
    const result = await this.pool.query<{ record: ProposalReview }>(`SELECT record FROM ${this.q('proposal_reviews')}
      WHERE project_id=$1 AND proposal_id=$2 ORDER BY revision DESC LIMIT 1`, [projectId, proposalId]);
    return result.rows[0]?.record;
  }

  async saveProposalReview(projectId: string, proposalId: string, actorId: string, review: ProposalReview) {
    const table = this.q('proposal_reviews');
    const result = await this.pool.query(`INSERT INTO ${table} (project_id, proposal_id, revision, actor_id, record)
      SELECT $1::text,$2::uuid,$3::integer,$4::text,$5::jsonb WHERE $3 = 1 + coalesce(
        (SELECT max(revision) FROM ${table} WHERE project_id=$1 AND proposal_id=$2), 0)
      ON CONFLICT DO NOTHING`, [projectId, proposalId, review.revision, actorId, review]);
    return result.rowCount === 1;
  }

  async saveSupportGrant(grant: SupportGrant, now: string): Promise<void> {
    const table = this.q('support_grants');
    await this.pool.query(`DELETE FROM ${table} WHERE expires_at <= $1`, [now]);
    await this.pool.query(`INSERT INTO ${table} (digest, project_id, purpose, origin, expires_at, grant_record)
      VALUES ($1, $2, $3, $4, $5, $6)`, [grant.digest, grant.projectId, grant.purpose, grant.origin, grant.expiresAt, grant]);
  }

  async readSupportGrant(scope: Pick<SupportGrant, 'digest' | 'projectId' | 'purpose'>, now: string, consumeFromOrigin?: string) {
    const table = this.q('support_grants');
    const params = [scope.digest, scope.projectId, scope.purpose, now];
    const where = 'digest = $1 AND project_id = $2 AND purpose = $3 AND expires_at > $4';
    const result = consumeFromOrigin === undefined
      ? await this.pool.query<{ grant_record: SupportGrant }>(`SELECT grant_record FROM ${table} WHERE ${where}`, params)
      : await this.pool.query<{ grant_record: SupportGrant }>(
        `DELETE FROM ${table} WHERE ${where} AND origin = $5 RETURNING grant_record`, [...params, consumeFromOrigin]);
    return result.rows[0]?.grant_record;
  }

  async saveSupportReport(report: SupportReportRecord, previousRevision: number | null) {
    const table = this.q('support_reports');
    const result = previousRevision === null
      ? await this.pool.query(`INSERT INTO ${table}
          (project_id, id, reporter, submitted_at, revision, report_record) VALUES ($1, $2, $3, $4, $5, $6)
          ON CONFLICT DO NOTHING`, [report.projectId, report.id, report.reporter, report.submittedAt, report.revision, report])
      : await this.pool.query(`UPDATE ${table} SET revision = $3, report_record = $4
          WHERE project_id = $1 AND id = $2 AND revision = $5 AND reporter = $6`,
        [report.projectId, report.id, report.revision, report, previousRevision, report.reporter]);
    return result.rowCount === 1;
  }

  async stageSupportFile(scope: SupportFileScope, upload: SupportFileUpload): Promise<StagedSupportFile | 'quota' | 'conflict'> {
    const target = this.q('support_attachments');
    const values = [scope.projectId, scope.reporter, scope.origin];
    type Outcome = StagedSupportFile | 'quota' | 'conflict';
    const result = await this.inTransaction<Outcome>(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [JSON.stringify([this.schema, 'feedback-files', ...values])]);
      await client.query(`DELETE FROM ${target} WHERE project_id=$1 AND reporter=$2 AND origin=$3
        AND report_id IS NULL AND expires_at <= $4`, [...values, upload.now]);
      const { rows: [prior] } = await client.query<{ metadata: StagedSupportFile; content: Buffer }>(`
        SELECT metadata,content FROM ${target} WHERE project_id=$1 AND reporter=$2 AND origin=$3 AND request_key=$4`,
        [...values, upload.key]);
      const { id: _id, ...fields } = upload.metadata;
      if (prior) return ok(isDeepStrictEqual({ ...fields, id: prior.metadata.id }, prior.metadata) &&
        prior.content.equals(upload.content) ? prior.metadata : 'conflict');
      const { rows: [quota] } = await client.query<{ bytes: number }>(`
        SELECT coalesce(sum(octet_length(content)),0)::integer AS bytes FROM ${target}
        WHERE project_id=$1 AND reporter=$2 AND origin=$3 AND report_id IS NULL`, values);
      if ((quota?.bytes ?? 0) + upload.content.byteLength > 2 * feedbackFileLimit) return ok('quota');
      await client.query(`INSERT INTO ${target} (project_id,reporter,origin,request_key,id,metadata,content,expires_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz+interval '1 day')`,
        [...values, upload.key, upload.metadata.id, upload.metadata, Buffer.from(upload.content), upload.now]);
      return ok(upload.metadata);
    });
    return result.ok ? result.value : 'conflict';
  }

  async attachSupportFiles(report: SupportReportRecord, ids: string[]): Promise<SupportReportRecord | 'missing' | 'conflict'> {
    const files = this.q('support_attachments');
    const reports = this.q('support_reports');
    const { projectId, reporter, site, id, submittedAt } = report;
    const result = await this.inTransaction<SupportReportRecord | 'missing' | 'conflict'>(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [JSON.stringify([this.schema, 'feedback-files', projectId, reporter, site])]);
      const { rows: [prior] } = await client.query<{ report_record: SupportReportRecord }>(
        `SELECT report_record FROM ${reports} WHERE project_id=$1 AND id=$2`, [projectId, id]);
      if (prior) {
        const row = prior.report_record;
        return ok(row.reporter !== reporter || row.site !== site ? 'missing'
          : row.reportRequestHash === report.reportRequestHash ? row : 'conflict');
      }
      const { rows } = await client.query<{ id: string; metadata: StagedSupportFile }>(`
        SELECT id,metadata FROM ${files} WHERE project_id=$1 AND reporter=$2 AND origin=$3
        AND report_id IS NULL AND expires_at>$4 AND id=ANY($5::uuid[]) FOR UPDATE`,
        [projectId, reporter, site, submittedAt, ids]);
      if (rows.length !== ids.length) return ok('missing');
      const metadata = new Map(rows.map(row => [row.id, row.metadata]));
      const saved = { ...report, stagedAttachments: ids.map(file => metadata.get(file)!) };
      const insert = await client.query(`INSERT INTO ${reports} (project_id,id,reporter,submitted_at,revision,report_record)
        VALUES ($1,$2,$3,$4,0,$5) ON CONFLICT DO NOTHING`, [projectId, id, reporter, submittedAt, saved]);
      if (!insert.rowCount) return ok('conflict');
      await client.query(`UPDATE ${files} SET report_id=$2 WHERE project_id=$1 AND id=ANY($3::uuid[])`, [projectId, id, ids]);
      return ok(saved);
    });
    return result.ok ? result.value : 'conflict';
  }

  async getSupportFile(projectId: string, reportId: string, attachmentId: string) {
    const { rows: [row] } = await this.pool.query<{ metadata: StagedSupportFile; content: Uint8Array }>(
      `SELECT metadata,content FROM ${this.q('support_attachments')} WHERE project_id=$1 AND report_id=$2 AND id=$3`,
      [projectId, reportId, attachmentId]);
    return row;
  }

  async getSupportReport(projectId: string, reportId: string) {
    const result = await this.pool.query<{ report_record: SupportReportRecord }>(
      `SELECT report_record FROM ${this.q('support_reports')} WHERE project_id = $1 AND id = $2`, [projectId, reportId]);
    return result.rows[0]?.report_record;
  }

  async listSupportCases(projectId: string) {
    const result = await this.pool.query<{ record: SupportCase }>(
      `SELECT record FROM ${this.q('support_cases')} WHERE project_id = $1`, [projectId]);
    return result.rows.map(({ record }) => record);
  }

  async saveSupportCase(record: SupportCase) {
    await this.pool.query(`INSERT INTO ${this.q('support_cases')} (project_id, id, repository_id, issue_number, record)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (project_id, id) DO UPDATE SET issue_number = EXCLUDED.issue_number, record = EXCLUDED.record`,
    [record.projectId, record.id, record.repositoryId, record.issue.state === 'linked' ? record.issue.number : null, record]);
  }

  withSupportExecution<T>(projectId: string, execute: () => Promise<T>) {
    return this.withExecution('support/' + projectId, execute);
  }

  async listSupportWork(projectId: string) {
    const result = await this.pool.query<{ record: SupportWork }>(
      `SELECT record FROM ${this.q('support_agent_work')} WHERE project_id = $1`, [projectId]);
    return result.rows.map(({ record }) => record);
  }

  async saveSupportWork(work: SupportWork, previousRevision: number | null) {
    const table = this.q('support_agent_work');
    const columns = [work.projectId, work.id, work.revision, work];
    const result = previousRevision === null ? await this.pool.query(
      `INSERT INTO ${table} (project_id, id, revision, record) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, columns)
      : await this.pool.query(`UPDATE ${table} SET revision=$3, record=$4 WHERE project_id=$1 AND id=$2 AND revision=$5`,
        [...columns, previousRevision]);
    return result.rowCount === 1;
  }

  private readonly supportQueueOrder = `
    CASE r.report_record ->> 'severity' WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'low' THEN 3 ELSE 2 END,
    r.submitted_at - CASE WHEN (r.report_record #>> '{verifiedPriority,validUntil}')::timestamptz > statement_timestamp()
      THEN least(100,(r.report_record #>> '{verifiedPriority,credits}')::integer) * interval '1 minute'
      ELSE interval '0 minutes' END, r.submitted_at, r.id`;
  listSupportInputs(projectId: string): Promise<SupportReportRecord[]>;
  listSupportInputs(projectId: string, type: string): Promise<SupportReportRecord[]>;
  async listSupportInputs(projectId: string, type?: string) {
    const result = await this.pool.query<{ report_record: SupportReportRecord }>(
      `SELECT r.report_record FROM ${this.q('support_reports')} r
        CROSS JOIN LATERAL (
          SELECT item ->> 'id' AS id
            FROM jsonb_array_elements(r.report_record -> 'history') WITH ORDINALITY AS entries(item, position)
            WHERE item ->> 'by' = 'submitter' ORDER BY position DESC LIMIT 1
        ) AS last_input
        WHERE r.project_id = $1 AND ($2::text IS NULL OR r.report_record ->> 'type' = $2)
          AND r.report_record ->> 'status' IN ('received', 'under-review')
          AND COALESCE(r.report_record ->> 'published', 'false') = 'false'
          AND NOT EXISTS (
            SELECT 1 FROM ${this.q('support_agent_work')} w WHERE w.project_id = r.project_id
              AND w.record -> 'inputs' @> jsonb_build_array(jsonb_build_object('reportId', r.id, 'entryId', last_input.id))
          )
        ORDER BY ${this.supportQueueOrder} LIMIT 24`, [projectId, type ?? null]);
    return result.rows.map(({ report_record }) => report_record);
  }

  async listSupportReports(projectId: string, reporter?: string) {
    const result = await this.pool.query<{ report_record: SupportReportRecord }>(
      `SELECT report_record FROM ${this.q('support_reports')} WHERE project_id = $1
        AND ($2::text IS NULL OR reporter = $2) ORDER BY submitted_at DESC, id LIMIT 50`, [projectId, reporter ?? null]);
    return result.rows.map(({ report_record }) => report_record);
  }

  async saveSupportProposal(projectId: string, proposal: SupportProposal) {
    const table = this.q('support_proposals');
    await this.pool.query(`INSERT INTO ${table} (project_id, id, published_at, proposal_record)
      VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [projectId, proposal.id, proposal.publishedAt, proposal]);
    const result = await this.pool.query<{ proposal_record: SupportProposal }>(
      `SELECT proposal_record FROM ${table} WHERE project_id = $1 AND id = $2`, [projectId, proposal.id]);
    return result.rows[0]!.proposal_record;
  }

  async listLatestPublicProposalEditions(projectId: string) {
    const { rows } = await this.pool.query<{ proposalId: string; edition: PublicProposalEdition }>(
      `SELECT DISTINCT ON (proposal_id) proposal_id AS "proposalId", content AS edition
        FROM ${this.q('public_proposal_editions')} WHERE project_id=$1 ORDER BY proposal_id, revision DESC`, [projectId]);
    return rows;
  }

  async listPublicProposalEditions(projectId: string, proposalId: string) {
    const { rows } = await this.pool.query<{ content: PublicProposalEdition }>(
      `SELECT content FROM ${this.q('public_proposal_editions')} WHERE project_id=$1 AND proposal_id=$2 ORDER BY revision DESC`,
      [projectId, proposalId]);
    return rows.map(row => row.content);
  }

  async publishPublicProposalEdition(projectId: string, proposalId: string, input: PublicProposalEditionInput, at: string) {
    const result = await this.inTransaction<PublicProposalEdition | 'missing' | 'conflict'>(async client => {
      await this.lockProposalProject(client, projectId);
      const keys = [projectId, proposalId];
      const parent = await client.query(`SELECT 1 FROM ${this.q('support_proposals')} WHERE project_id=$1 AND id=$2`, keys);
      if (!parent.rowCount) return ok('missing');
      const { expectedRevision, ...text } = input;
      const table = this.q('public_proposal_editions');
      const { rows: [replay] } = await client.query<{ content: PublicProposalEdition }>(
        `SELECT content FROM ${table} WHERE project_id=$1 AND proposal_id=$2 AND id=$3`, [...keys, input.id]);
      if (replay) {
        const { revision, publishedAt: _publishedAt, ...previous } = replay.content;
        return ok(revision === expectedRevision + 1 && isDeepStrictEqual(previous, text) ? replay.content : 'conflict');
      }
      const latest = await client.query<{ revision: number }>(
        `SELECT revision FROM ${table} WHERE project_id=$1 AND proposal_id=$2 ORDER BY revision DESC LIMIT 1`, keys);
      if ((latest.rows[0]?.revision ?? 0) !== expectedRevision) return ok('conflict');
      const content = { ...text, revision: expectedRevision + 1, publishedAt: at };
      await client.query(`INSERT INTO ${table} (project_id,proposal_id,id,revision,published_at,content)
        VALUES ($1,$2,$3,$4,$5,$6)`, [...keys, input.id, content.revision, at, content]);
      return ok(content);
    });
    return result.ok ? result.value : 'missing' as const;
  }

  async listSupportProposals(projectId: string) {
    const result = await this.pool.query<{ proposal_record: SupportProposal }>(
      `SELECT proposal_record FROM ${this.q('support_proposals')} WHERE project_id = $1
        ORDER BY published_at DESC, id LIMIT 50`, [projectId]);
    return result.rows.map(({ proposal_record }) => proposal_record);
  }

  async listInstallationJournals(teamId: string, personId: string) {
    const result = await this.pool.query(
      `SELECT document FROM ${this.q('installation_journals')} WHERE team_id = $1 AND person_id = $2 ORDER BY name, id`, [teamId, personId]);
    return result.rows.map(({ document }) => InstallationJournalSchema.parse(document));
  }

  async readWorkspaceLogos(teamId: string, personId: string, ids: string[]) {
    const { rows } = await this.pool.query<{ id: string; logo: string | null; revision: string }>(
      `SELECT l.spoke_id AS id, l.logo, l.revision FROM ${this.q('workspace_logos')} l
       JOIN ${this.q('team_members')} m ON m.team_id = l.team_id
       WHERE l.team_id = $1 AND m.person_id = $2 AND l.spoke_id = ANY($3::text[])`, [teamId, personId, ids]);
    return rows;
  }
  async writeWorkspaceLogo(teamId: string, personId: string, id: string, logo: string | null, expected: string, revision: string) {
    const table = this.q('workspace_logos');
    const result = await this.pool.query(
      `INSERT INTO ${table} AS current_logo (team_id, spoke_id, logo, revision)
       SELECT team_id, $3, $4, $6 FROM ${this.q('team_members')}
       WHERE team_id = $1 AND person_id = $2 AND role = 'owner'
         AND ($5 = '0' OR EXISTS (SELECT 1 FROM ${table} WHERE team_id = $1 AND spoke_id = $3))
       ON CONFLICT (team_id, spoke_id) DO UPDATE SET logo = excluded.logo, revision = excluded.revision
       WHERE current_logo.revision IN ($5, $6)`, [teamId, personId, id, logo, expected, revision]);
    return result.rowCount === 1;
  }

  async readTeamSpokeJournals(teamId: string, personId: string, retiredId?: string) {
    const { rows } = await this.pool.query<{ document: unknown }>(
      `SELECT j.document FROM ${this.q('team_members')} m
        LEFT JOIN ${this.q('installation_journals')} j ON j.team_id = m.team_id
          AND j.document->>'packageReleaseId' IS NOT NULL AND (j.document->>'removedAt' IS NULL OR j.id::text = $3)
        WHERE m.team_id = $1 AND m.person_id = $2`, [teamId, personId, retiredId ?? null]);
    if (rows.length === 0) return;
    return rows.filter(({ document }) => document !== null).map(({ document }) => InstallationJournalSchema.parse(document));
  }

  reserveWorkspaceReview(...args: Parameters<WorkspaceReviews['reserveWorkspaceReview']>) { return this.workspaceReviews.reserveWorkspaceReview(...args); }
  findWorkspaceReviewByRequest(...args: Parameters<WorkspaceReviews['findWorkspaceReviewByRequest']>) {
    return this.workspaceReviews.findWorkspaceReviewByRequest(...args);
  }
  workspaceReviewCompleted(...args: Parameters<WorkspaceReviews['workspaceReviewCompleted']>) {
    return this.workspaceReviews.workspaceReviewCompleted(...args);
  }
  readWorkspaceReview(...args: Parameters<WorkspaceReviews['readWorkspaceReview']>) { return this.workspaceReviews.readWorkspaceReview(...args); }
  approveWorkspaceReview(...args: Parameters<WorkspaceReviews['approveWorkspaceReview']>) { return this.workspaceReviews.approveWorkspaceReview(...args); }
  async completeWorkspaceReview(...args: Parameters<WorkspaceReviews['completeWorkspaceReview']>) {
    const ordinary = await this.workspaceReviews.completeWorkspaceReview(...args);
    if (ordinary) return ordinary;
    const [id, actorId, approvalId, now] = args;
    if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(approvalId).success) return;
    // A Hub-originated update already has an applied operation. Serialize the confirmation with
    // the placement checkpoint and require the approving owner to remain authorized.
    const completed = await this.pool.query(`WITH current_update AS (
        SELECT j.id, j.team_id, j.version
        FROM ${this.q('installation_journals')} j
        JOIN ${this.q('team_members')} m ON m.team_id = j.team_id AND m.person_id = $2 AND m.role = 'owner'
        WHERE j.document->>'updateOperationId' = $1::uuid::text
          AND j.document->>'state' = 'ready' AND j.document->>'removedAt' IS NULL
        FOR SHARE OF j, m
      ) UPDATE ${this.q('workspace_reviews')} r SET completed_at = COALESCE(r.completed_at, $4::timestamptz)
        FROM current_update j WHERE r.id = $1 AND r.actor_id = $2 AND r.approval_id = $3 AND r.team_id = j.team_id
          AND r.managed_update_submission IS NULL AND r.document->'managedUpdate' IS NULL
          AND r.document#>>'{intent,action}' = 'update' AND r.operation->>'state' = 'ready'
          AND r.operation->>'id' = j.id::text AND r.operation->>'version' = j.version::text
          AND r.operation->>'packageReleaseId' = r.document->'release'->>'id'
        RETURNING r.id`, [id, actorId, approvalId, now]);
    return completed.rowCount ? this.workspaceReviews.readWorkspaceReview(id, actorId) : undefined;
  }
  recordAppDomainExecution(...args: Parameters<WorkspaceReviews['recordAppDomainExecution']>) { return this.workspaceReviews.recordAppDomainExecution(...args); }
  recordAppHealthExecution(...args: Parameters<WorkspaceReviews['recordAppHealthExecution']>) { return this.workspaceReviews.recordAppHealthExecution(...args); }
  recordAppAccessExecution(...args: Parameters<WorkspaceReviews['recordAppAccessExecution']>) { return this.workspaceReviews.recordAppAccessExecution(...args); }
  latestAppHealthExecution(...args: Parameters<WorkspaceReviews['latestAppHealthExecution']>) { return this.workspaceReviews.latestAppHealthExecution(...args); }
  reserveSetupOperation(...args: Parameters<SetupOperations['reserveSetupOperation']>) { return this.setupOperations.reserveSetupOperation(...args); }
  readSetupOperation(...args: Parameters<SetupOperations['readSetupOperation']>) { return this.setupOperations.readSetupOperation(...args); }
  latestSetupOperation(...args: Parameters<SetupOperations['latestSetupOperation']>) { return this.setupOperations.latestSetupOperation(...args); }
  finishSetupOperation(...args: Parameters<SetupOperations['finishSetupOperation']>) { return this.setupOperations.finishSetupOperation(...args); }
  saveSetupPreference(...args: Parameters<SetupOperations['saveSetupPreference']>) { return this.setupOperations.saveSetupPreference(...args); }
  readSetupPreference(...args: Parameters<SetupOperations['readSetupPreference']>) { return this.setupOperations.readSetupPreference(...args); }

  submitManagedWorkspaceUpdate(...args: Parameters<WorkspaceReviews['submitManagedWorkspaceUpdate']>) {
    return this.workspaceReviews.submitManagedWorkspaceUpdate(...args);
  }
  finishManagedWorkspaceUpdate(...args: Parameters<WorkspaceReviews['finishManagedWorkspaceUpdate']>) {
    return this.workspaceReviews.finishManagedWorkspaceUpdate(...args);
  }
  rejectLocalWorkspaceUpdate(...args: Parameters<WorkspaceReviews['rejectLocalWorkspaceUpdate']>) {
    return this.workspaceReviews.rejectLocalWorkspaceUpdate(...args);
  }
  latestLocalWorkspaceUpdate(...args: Parameters<WorkspaceReviews['latestLocalWorkspaceUpdate']>) {
    return this.workspaceReviews.latestLocalWorkspaceUpdate(...args);
  }

  async managedUpdateJournal(id: string) {
    if (!z.uuid().safeParse(id).success) return;
    const { rows } = await this.pool.query(`SELECT document FROM ${this.q('installation_journals')} WHERE id = $1
      AND document->>'managedUpdateKey' IS NOT NULL AND document->>'projectId' IS NOT NULL
      AND document->>'removedAt' IS NULL AND document->'environments' @> '[{"name":"production"}]'`, [id]);
    return rows[0] && InstallationJournalSchema.parse(rows[0].document);
  }

  async claimManagedUpdateRetry(id: string, requestDigest: string) {
    const result = await this.pool.query(`INSERT INTO ${this.q('managed_update_retries')} (review_id, request_digest)
      VALUES ($1, $2) ON CONFLICT DO NOTHING`, [id, requestDigest]);
    return result.rowCount === 1;
  }

  async claimManagedUpdateRead(id: string, nonce: string, expiresAt: string) {
    const table = this.q('managed_update_read_proofs');
    const result = await this.pool.query(`WITH pruned AS (DELETE FROM ${table} WHERE expires_at <= now())
      INSERT INTO ${table} (installation_id, nonce, expires_at) VALUES ($1, $2, $3)
      ON CONFLICT DO NOTHING`, [id, nonce, expiresAt]);
    return result.rowCount === 1;
  }

  async getInstallationJournal(teamId: string, personId: string, id: string) {
    if (!z.uuid().safeParse(id).success) return;
    const result = await this.pool.query(
      `SELECT document FROM ${this.q('installation_journals')} WHERE team_id = $1 AND person_id = $2 AND id = $3`, [teamId, personId, id]);
    const first = result.rows[0];
    return first ? InstallationJournalSchema.parse(first.document) : undefined;
  }

  async forgetInstallationJournal(teamId: string, personId: string, id: string, version: number): Promise<boolean> {
    if (!z.uuid().safeParse(id).success) return false;
    const result = await this.pool.query(`DELETE FROM ${this.q('installation_journals')}
      WHERE team_id = $1 AND person_id = $2 AND id = $3 AND version = $4
        AND document->>'removedAt' IS NOT NULL AND document->>'maintenance' IS NULL`, [teamId, personId, id, version]);
    return result.rowCount === 1;
  }

  async saveInstallationJournal(input: InstallationJournal): Promise<boolean> {
    const parsed = InstallationJournalSchema.safeParse(input);
    if (this.closed || !parsed.success) return false;
    const next = parsed.data;
    const table = this.q('installation_journals');
    const fields = [next.id, next.teamId, next.personId, next.workspaceId, next.provider, next.name, next.version, next];
    const write = next.version === 0
      ?
        `INSERT INTO ${table} (id, team_id, person_id, workspace_id, provider, name, version, document)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`
      :
        `UPDATE ${table} SET version = $7, document = $8 WHERE id = $1 AND team_id = $2 AND person_id = $3
         AND workspace_id = $4 AND provider = $5 AND name = $6 AND version = $7::integer - 1`;
    if (!next.packageReleaseId) return (await this.pool.query(write, fields)).rowCount === 1;
    // Advance the approved operation and its alert with the same durable journal checkpoint.
    return activityTransaction(this.pool, async (client) => {
      const result = await client.query(`WITH saved AS (${write} RETURNING id, team_id, document),
      recorded AS (UPDATE ${this.q('workspace_reviews')} r SET operation = saved.document FROM saved
        WHERE r.id = COALESCE(saved.document->>'updateOperationId', saved.id::text)::uuid
          AND r.team_id = saved.team_id AND (r.approval_id IS NOT NULL OR
            (r.document->>'kind' = 'domain' AND r.document->'command'->>'action' = 'probe')) RETURNING r.id)
      SELECT id FROM saved`, fields);
      if (result.rowCount !== 1) return false;
      // Retire existing and still-unused grants atomically with the confirmed project deletion.
      if (next.removedAt && next.projectId && next.updateOperationId) {
        const retired = await client.query(
          `INSERT INTO ${this.q('marketplace_links')} AS link (installation_id, team_id, disconnected)
           VALUES ($1, $2, TRUE)
           ON CONFLICT (installation_id) DO UPDATE SET disconnected = TRUE, registry_digest = NULL, enrollment_digest = NULL,
             enrollment_expires_at = NULL, reauthorization_id = NULL, reauthorization_owner = NULL,
             reauthorization_key = NULL, reauthorization_expires_at = NULL
           WHERE link.team_id = EXCLUDED.team_id`, [next.projectId, next.teamId],
        );
        if (retired.rowCount !== 1) throw new Error('The workspace marketplace link belongs to another team');
      }
      if (next.state !== 'running') await this.inbox.workspace(client, next, new Date().toISOString());
      return true;
    });
  }

  describe() {
    return { driver: this.driver, contract: CONTRACT_VERSION, schemaReady: this.ready };
  }

  private ready = false;

  async ping(): Promise<boolean> {
    if (this.closed) return false;
    try {
      const result = await this.pool.query('SELECT 1 AS one');
      this.ready = result.rows[0]?.one === 1 && await this.migrationsCurrent();
      return this.ready;
    } catch {
      this.ready = false;
      return false;
    }
  }

  /**
   * Readiness is the migrations ledger, not "a query worked". Half-migrated schemas answer SELECT 1 and then
   * fail on the first INSERT, which is the worst possible time to discover it.
   */
  private async migrationsCurrent(): Promise<boolean> {
    try {
      const result = await this.pool.query(`SELECT version, name FROM ${this.q('schema_migrations')} ORDER BY version ASC`);
      return await migrationLedgerIsCurrent(result.rows);
    } catch {
      return false;
    }
  }

  async connectMarketplaceInstallation(teamId: string, installationId: string): Promise<boolean> {
    const table = this.q('marketplace_links');
    const result = await this.pool.query(
      `INSERT INTO ${table} AS link (installation_id, team_id)
       SELECT $1, id FROM ${this.q('teams')} WHERE id = $2
       ON CONFLICT (installation_id) DO UPDATE SET team_id = link.team_id
       WHERE link.team_id = EXCLUDED.team_id AND NOT link.disconnected AND link.enrollment_digest IS NULL
       RETURNING installation_id`, [installationId, teamId],
    );
    return result.rowCount === 1;
  }

  async marketplaceInstallationConnected(teamId: string, installationId: string): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT installation_id FROM ${this.q('marketplace_links')}
       WHERE installation_id = $1 AND team_id = $2 AND NOT disconnected AND enrollment_digest IS NULL`, [installationId, teamId],
    );
    return result.rowCount === 1;
  }

  async listMarketplaceInstallations(teamId: string) {
    const result = await this.pool.query(
      `SELECT installation_id AS "installationId",
              CASE WHEN disconnected THEN 'disconnected'
                   WHEN registry_digest IS NOT NULL THEN 'connected'
                   WHEN enrollment_digest IS NOT NULL THEN 'pending'
                   ELSE 'linked' END AS state
       FROM ${this.q('marketplace_links')} WHERE team_id = $1 ORDER BY installation_id`, [teamId],
    );
    return result.rows.map((row) => MarketplaceInstallationSchema.parse(row));
  }

  async disconnectMarketplaceInstallation(teamId: string, installationId: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE ${this.q('marketplace_links')}
       SET disconnected = TRUE, enrollment_digest = NULL, enrollment_expires_at = NULL
       WHERE installation_id = $1 AND team_id = $2`, [installationId, teamId],
    );
    return result.rowCount === 1;
  }

  async revokeMarketplaceCredential(installationId: string, registryDigest: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE ${this.q('marketplace_links')} SET disconnected = TRUE
       WHERE installation_id = $1 AND registry_digest = $2`, [installationId, registryDigest],
    );
    return result.rowCount === 1;
  }

  async issueMarketplaceEnrollment(teamId: string, installationId: string, digest: string, expiresAt: string): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO ${this.q('marketplace_links')} AS link (installation_id, team_id, enrollment_digest, enrollment_expires_at)
       SELECT $1, id, $3, $4::timestamptz FROM ${this.q('teams')} WHERE id = $2
       ON CONFLICT (installation_id) DO UPDATE
       SET enrollment_digest = EXCLUDED.enrollment_digest, enrollment_expires_at = EXCLUDED.enrollment_expires_at
       WHERE link.team_id = EXCLUDED.team_id AND NOT link.disconnected AND link.enrollment_digest IS NOT NULL
       RETURNING installation_id`, [installationId, teamId, digest, expiresAt],
    );
    return result.rowCount === 1;
  }

  async redeemMarketplaceEnrollment(installationId: string, enrollmentDigest: string, registryDigest: string, now: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE ${this.q('marketplace_links')}
       SET enrollment_digest = NULL, enrollment_expires_at = NULL, registry_digest = $3
       WHERE installation_id = $1 AND enrollment_digest = $2 AND enrollment_expires_at > $4 AND NOT disconnected`,
      [installationId, enrollmentDigest, registryDigest, now],
    );
    return result.rowCount === 1;
  }

  async reserveMarketplaceReauthorization(input: MarketplaceReauthorizationRequest) {
    const { rows } = await this.pool.query<{ id: string; expiresAt: Date }>(
      `UPDATE ${this.q('marketplace_links')} AS link
       SET reauthorization_id = CASE WHEN reauthorization_expires_at > $7::timestamptz THEN reauthorization_id ELSE $3 END,
           reauthorization_owner = $4, reauthorization_key = $5,
           reauthorization_expires_at = CASE WHEN reauthorization_expires_at > $7::timestamptz
             THEN reauthorization_expires_at ELSE $6 END
       WHERE link.installation_id = $1 AND link.team_id = $2 AND link.disconnected
         AND (reauthorization_id IS NULL OR reauthorization_expires_at <= $7 OR
           (reauthorization_owner = $4 AND reauthorization_key = $5))
         AND EXISTS (SELECT 1 FROM ${this.q('team_members')} member
           WHERE member.team_id = $2 AND member.person_id = $4 AND member.role = 'owner')
       RETURNING reauthorization_id AS id, reauthorization_expires_at AS "expiresAt"`,
      [input.installationId, input.teamId, input.id, input.actorId, input.requestKey, input.expiresAt, input.now],
    );
    const row = rows[0];
    return row && { id: row.id, expiresAt: row.expiresAt.toISOString() };
  }

  async redeemMarketplaceReauthorization(input: MarketplaceReauthorizationRedemption): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE ${this.q('marketplace_links')} AS link
       SET disconnected = FALSE, registry_digest = $4, reauthorization_id = NULL, reauthorization_owner = NULL,
           reauthorization_key = NULL, reauthorization_expires_at = NULL, enrollment_digest = NULL, enrollment_expires_at = NULL
       WHERE link.installation_id = $1 AND link.team_id = $2 AND link.disconnected
         AND reauthorization_id = $3 AND reauthorization_expires_at > $5 AND registry_digest IS DISTINCT FROM $4
         AND EXISTS (SELECT 1 FROM ${this.q('team_members')} member
           WHERE member.team_id = $2 AND member.person_id = link.reauthorization_owner AND member.role = 'owner')`,
      [input.installationId, input.teamId, input.id, input.registryDigest, input.now],
    );
    return result.rowCount === 1;
  }

  async listMarketplacePlatformAliases() {
    const result = await this.pool.query(
      `SELECT id, variant, legacy_template AS "legacyTemplate" FROM ${this.q('marketplace_platforms')}
       WHERE legacy_template IS NOT NULL ORDER BY id`,
    );
    return result.rows.map((row) => MarketplacePlatformAliasSchema.parse(row));
  }

  async createMarketplacePlatform(teamId: string, input: MarketplacePlatformCreation) {
    const platform = MarketplacePublisherPlatformSchema.parse({ ...input, id: newId('platform'), publisherTeamId: teamId });
    const result = await this.pool.query(
      `INSERT INTO ${this.q('marketplace_platforms')} (id, variant, publisher_team_id, slug, title)
       SELECT $1, $2, id, $4, $5 FROM ${this.q('teams')} WHERE id = $3
       ON CONFLICT (publisher_team_id, slug) DO NOTHING`,
      [platform.id, platform.variant, teamId, platform.slug, platform.title],
    );
    if (result.rowCount === 1) return ok(platform);
    const team = await this.getTeam(teamId);
    return team.ok ? err({ code: 'conflict', reason: 'A platform with that slug already exists for this team.' }) : err(team);
  }

  async getMarketplacePublisherPlatformBySlug(teamId: string, slug: string) {
    const result = await this.pool.query(
      `SELECT id, variant, slug, title, publisher_team_id AS "publisherTeamId" FROM ${this.q('marketplace_platforms')}
       WHERE publisher_team_id = $1 AND slug = $2`, [teamId, slug],
    );
    return result.rows[0] ? MarketplacePublisherPlatformSchema.parse(result.rows[0]) : undefined;
  }

  async getMarketplacePublisherPlatform(teamId: string, platformId: string) {
    const result = await this.pool.query(
      `SELECT id, variant, slug, title, publisher_team_id AS "publisherTeamId" FROM ${this.q('marketplace_platforms')}
       WHERE id = $1 AND publisher_team_id = $2`, [platformId, teamId],
    );
    return result.rows[0] ? MarketplacePublisherPlatformSchema.parse(result.rows[0]) : undefined;
  }

  async publishMarketplacePlatformRelease(teamId: string, input: MarketplacePlatformDescriptor): Promise<"not-found" | "conflict" | "created" | "existing"> {
    const descriptor = MarketplacePlatformDescriptorSchema.parse(input);
    const args = [descriptor.platformId, descriptor.version, descriptor, teamId];
    const platforms = this.q('marketplace_platforms');
    const releases = this.q('marketplace_platform_releases');
    const result = await this.pool.query(
      `INSERT INTO ${releases} (platform_id, version, descriptor)
       SELECT id, $2, $3 FROM ${platforms} WHERE id = $1 AND publisher_team_id = $4
       ON CONFLICT (platform_id, version) DO NOTHING`, args,
    );
    if (result.rowCount === 1) return 'created';
    const previous = await this.pool.query(
      `SELECT release.descriptor = $3::jsonb AS matches FROM ${releases} AS release
       JOIN ${platforms} AS platform ON platform.id = release.platform_id
       WHERE release.platform_id = $1 AND release.version = $2 AND platform.publisher_team_id = $4`, args,
    );
    const existing = previous.rows[0];
    return existing ? (existing.matches ? 'existing' : 'conflict') : 'not-found';
  }

  async listMarketplacePublishedPlatformReleases() {
    const result = await this.pool.query(
      `SELECT platform.id, platform.variant, platform.slug, platform.title, platform.publisher_team_id AS "publisherTeamId",
              release.descriptor
       FROM ${this.q('marketplace_platform_releases')} AS release
       JOIN ${this.q('marketplace_platforms')} AS platform ON platform.id = release.platform_id`,
    );
    return result.rows.map(({ descriptor, ...platform }) => ({
      platform: MarketplacePublisherPlatformSchema.parse(platform),
      descriptor: MarketplacePlatformDescriptorSchema.parse(descriptor),
    }));
  }

  async recoverMarketplaceCatalogRelease(input: RetainedCatalogRelease) {
    return recoverMarketplaceCatalogRelease(this.pool, this.q.bind(this), input, async (client, entry) => {
      if (!(await this.appendAuditRecord(client, entry)).ok) throw new Error('Cannot audit marketplace recovery');
    });
  }

  async readTaggedComposeAutomation(publisherTeamId: string, platformId: string): Promise<TaggedComposeAutomation | undefined> {
    const { rows: [result] } = await this.pool.query<{ automation: TaggedComposeAutomation | null }>(
      `SELECT listing.tagged_compose_automation AS automation FROM ${this.q('marketplace_listing_metadata')} listing
       JOIN ${this.q('marketplace_platforms')} platform ON platform.id = listing.platform_id
       WHERE platform.id = $1 AND platform.publisher_team_id = $2 AND listing.visibility IN ('published', 'unlisted')`,
      [platformId, publisherTeamId]);
    return result?.automation ?? undefined;
  }

  async recordApprovedHubMarketplacePublication(input: ApprovedHubMarketplacePublication) {
    return recordApprovedHubMarketplacePublication(this.pool, this.q.bind(this), input, async (client, entry) => {
      if (!(await this.appendAuditRecord(client, entry)).ok) throw new Error('Cannot audit marketplace publication');
    });
  }
  async findApprovedHubMarketplacePublication(selection: ApprovedHubMarketplaceSelection): Promise<ApprovedMarketplaceResult> {
    const [row] = await this.marketplaceCatalogRows(selection);
    return row && (row.matchesApproval ? row.publication : 'conflict');
  }

  async recordApprovedMarketplacePublication(input: ApprovedMarketplacePublication) {
    return recordApprovedMarketplacePublication(this.pool, this.q.bind(this), input, async (client, entry) => {
      if (!(await this.appendAuditRecord(client, entry)).ok) throw new Error('Cannot audit marketplace publication');
    });
  }

  async readMarketplaceListingAvailability(scope: MarketplaceListingScope) {
    return marketplaceListingAvailability(this.pool, this.q.bind(this), scope);
  }

  async changeMarketplaceListingAvailability(input: MarketplaceListingAvailabilityChange) {
    return changeMarketplaceListingAvailability(this.pool, this.q.bind(this), input, async (client, entry) => {
      if (!(await this.appendAuditRecord(client, entry)).ok) throw new Error('Cannot audit listing availability');
    });
  }

  async readMarketplaceCatalogPublications(): Promise<MarketplaceCatalogPublication[]> {
    const rows = await this.marketplaceCatalogRows();
    return rows.map(({ publication }) => publication);
  }

  async findApprovedMarketplacePublication(selection: ApprovedMarketplaceSelection): Promise<ApprovedMarketplaceResult> {
    const [row] = await this.marketplaceCatalogRows(selection);
    return row && (row.matchesApproval ? row.publication : 'conflict');
  }

  private async marketplaceCatalogRows(selection?: ApprovedMarketplaceSelection | ApprovedHubMarketplaceSelection) {
    const match = selection ? 'meta.approved_projection_digest = $4' : 'FALSE';
    const authority = selection && ('hubPersonId' in selection
      ? { filter: `EXISTS (SELECT 1 FROM ${this.q('team_members')} AS member
          WHERE member.team_id = $1 AND member.person_id = $5 AND member.role = 'owner')`, values: [selection.hubPersonId] }
      : { filter: `EXISTS (SELECT 1 FROM ${this.q('marketplace_links')} AS link
          WHERE link.team_id = $1 AND link.installation_id = $5 AND link.registry_digest = $6 AND NOT link.disconnected)`,
        values: [selection.spokeId, selection.registryDigest] });
    const filter = authority ? `AND platform.publisher_team_id = $1 AND platform.id = $2 AND release.version = $3 AND ${authority.filter}` : '';
    const result = await this.pool.query(
      `SELECT platform.id, platform.variant, platform.slug, platform.title, platform.publisher_team_id AS "publisherTeamId",
              publisher.name AS publisher, listing.visibility, listing.summary, listing.presentation, listing.published_at AS first_published_at,
              release.descriptor, meta.id AS release_id, meta.published_at, meta.delivery, meta.compose_digest, meta.approved_recipe_digest, meta.changes,
              ${match} AS matches_approval,
              (SELECT count(DISTINCT a.team_id) FROM ${this.q('marketplace_platform_acquisitions')} a WHERE a.platform_id = platform.id) AS acquisitions
       FROM ${this.q('marketplace_listing_metadata')} listing
       JOIN ${this.q('marketplace_platforms')} platform ON platform.id = listing.platform_id
       JOIN ${this.q('teams')} publisher ON publisher.id = platform.publisher_team_id
       JOIN ${this.q('marketplace_platform_releases')} release ON release.platform_id = platform.id
       JOIN ${this.q('marketplace_release_metadata')} meta ON meta.platform_id = release.platform_id AND meta.version = release.version
       WHERE listing.visibility IN ('published', 'unlisted', 'retired') AND meta.withdrawn_at IS NULL AND meta.preview_spoke_id IS NULL
         AND listing.published_at <= now() AND meta.published_at <= now() ${filter}`,
      selection && authority ? [selection.publisherTeamId, selection.platformId, selection.version,
        selection.publicationDigest, ...authority.values] : [],
    );
    return result.rows.map(({ id, variant, slug, title, publisherTeamId, descriptor, ...row }): {
      matchesApproval: boolean; publication: MarketplaceCatalogPublication;
    } => ({
      matchesApproval: row.matches_approval === true,
      publication: {
        platform: MarketplacePublisherPlatformSchema.parse({ id, variant, slug, title, publisherTeamId }),
        descriptor: MarketplacePlatformDescriptorSchema.parse(descriptor),
        publisher: row.publisher, visibility: row.visibility, summary: row.summary, firstPublishedAt: iso(row.first_published_at),
        releaseId: row.release_id, publishedAt: iso(row.published_at), delivery: row.delivery, acquisitions: Number(row.acquisitions),
        ...(row.presentation === null ? {} : { presentation: row.presentation as unknown }),
        ...(row.compose_digest === null ? {} : { composeDigest: row.compose_digest }),
        ...(row.approved_recipe_digest === null ? {} : { recipeDigest: row.approved_recipe_digest }),
        ...(row.changes === null ? {} : { changes: row.changes }),
      },
    }));
  }

  async getMarketplacePublisherRelease(teamId: string, platformId: string, version: string) {
    const result = await this.pool.query(
      `SELECT release.descriptor FROM ${this.q('marketplace_platform_releases')} AS release
       JOIN ${this.q('marketplace_platforms')} AS platform ON platform.id = release.platform_id
       WHERE platform.publisher_team_id = $1 AND release.platform_id = $2 AND release.version = $3`,
      [teamId, platformId, version]);
    return result.rows[0] ? MarketplacePlatformDescriptorSchema.parse(result.rows[0].descriptor) : undefined;
  }

  async saveMarketplaceOfferRevision(input: MarketplaceOfferRevision, actorRef: string) {
    const revision = MarketplaceOfferRevisionSchema.parse({ ...input, id: input.id.toLowerCase() });
    const { id, sellerTeamId, offer } = revision;
    const target = marketplaceOfferAnchor(offer);
    const { title, price, available, description, sellerRevisionState } = offer;
    const terms = { title, price, available, ...(description ? { description } : {}), ...(sellerRevisionState ? { sellerRevisionState } : {}), ...(offer.kind === 'release'
      ? { maintenanceDays: offer.maintenanceDays, ...(offer.coverageInterval ? { coverageInterval: offer.coverageInterval } : {}), ...(offer.releaseAccessOnly ? { releaseAccessOnly: true } : {}) }
      : offer.kind === 'service' ? { monthlyPriorityCredits: offer.monthlyPriorityCredits }
        : { deliveryUrl: offer.deliveryUrl }) };
    const offers = this.q('marketplace_offers');
    const revisions = this.q('marketplace_offer_revisions');
    const client = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      if (revision.revision === 1) {
        await client.query(`INSERT INTO ${offers} (id, seller_team_id, target)
          SELECT $1, id, $3 FROM ${this.q('teams')} WHERE id = $2 ON CONFLICT (id) DO NOTHING`, [id, sellerTeamId, target]);
      }
      const anchor = await client.query(`SELECT target = $3::jsonb AS matches FROM ${offers}
        WHERE id = $1 AND seller_team_id = $2 FOR UPDATE`, [id, sellerTeamId, target]);
      if (!anchor.rows[0]) return err({ code: 'not-found', what: 'offer', id });

      const previous = await client.query(`SELECT terms = $3::jsonb AS matches FROM ${revisions}
        WHERE offer_id = $1 AND revision = $2`, [id, revision.revision, terms]);
      if (anchor.rows[0].matches && previous.rows[0]?.matches) return ok(revision);
      const latest = await client.query(`SELECT revision FROM ${revisions} WHERE offer_id = $1 ORDER BY revision DESC LIMIT 1`, [id]);
      if (!anchor.rows[0].matches || revision.revision !== (latest.rows[0]?.revision ?? 0) + 1) {
        return err({ code: 'conflict', reason: 'Publish the next revision without changing the target or editing a published revision.' });
      }
      await client.query(`INSERT INTO ${revisions} (offer_id, revision, terms) VALUES ($1, $2, $3)`, [id, revision.revision, terms]);
      const audit = await this.appendAuditRecord(client, marketplaceOfferRevisionAudit(actorRef, revision));
      if (!audit.ok) return audit;
      await client.query('COMMIT');
      committed = true;
      return ok(revision);
    } finally {
      let discard = false;
      try { if (!committed) await client.query('ROLLBACK'); } catch { discard = true; }
      client.release(discard);
    }
  }

  async getMarketplaceOffer(offerId: string) {
    if (!MarketplaceOfferRevisionSchema.shape.id.safeParse(offerId).success) return;
    const { rows: [row] } = await this.pool.query(`SELECT anchor.id, anchor.seller_team_id AS "sellerTeamId",
      latest.revision, anchor.target || latest.terms AS offer
      FROM ${this.q('marketplace_offers')} AS anchor
      CROSS JOIN LATERAL (SELECT revision, terms FROM ${this.q('marketplace_offer_revisions')}
        WHERE offer_id=anchor.id ORDER BY revision DESC LIMIT 1) AS latest
      WHERE anchor.id=$1`, [offerId]);
    return row ? MarketplaceOfferRevisionSchema.parse(row) : undefined;
  }

  async listMarketplaceOffers(projectId: string) {
    const result = await this.pool.query(`SELECT anchor.id, anchor.seller_team_id AS "sellerTeamId", latest.revision, anchor.target || latest.terms AS offer
      FROM ${this.q('marketplace_offers')} AS anchor
      CROSS JOIN LATERAL (
        SELECT revision, terms FROM ${this.q('marketplace_offer_revisions')}
        WHERE offer_id = anchor.id ORDER BY revision DESC LIMIT 1
      ) AS latest
      WHERE anchor.project_id = $1 AND latest.terms -> 'available' = 'true'::jsonb
        AND NOT EXISTS (SELECT 1 FROM ${this.q('marketplace_listing_metadata')}
          WHERE platform_id = $1 AND visibility = 'draft')
      ORDER BY anchor.id`, [projectId]);
    return result.rows.map((row) => MarketplaceOfferRevisionSchema.parse(row));
  }

  private async withMarketplaceBuyer<T>(teamId: string, execute: (client: PoolClient) => Promise<StoreResult<T>>): Promise<StoreResult<T>> {
    return this.inTransaction<T>(async client => {
      const buyer = await client.query(`SELECT id FROM ${this.q('teams')} WHERE id = $1 FOR NO KEY UPDATE`, [teamId]);
      return buyer.rowCount ? execute(client) : err({ code: 'not-found', what: 'team', id: teamId });
    });
  }

  private async inTransaction<T>(execute: (client: PoolClient) => Promise<StoreResult<T>>): Promise<StoreResult<T>> {
    const client = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const result = await execute(client);
      if (result.ok) {
        await client.query('COMMIT');
        committed = true;
      }
      return result;
    } finally {
      let discard = false;
      try { if (!committed) await client.query('ROLLBACK'); } catch { discard = true; }
      client.release(discard);
    }
  }

  async getMarketplaceSellerScope(teamId: string) {
    return (await this.pool.query<MarketplaceSellerBinding>(`SELECT scope, enabled FROM ${this.q('marketplace_sellers')}
      WHERE team_id=$1`, [teamId])).rows[0];
  }

  async setMarketplaceSellerScope(teamId: string, scope: string, enabled: boolean) {
    const table = this.q('marketplace_sellers');
    try {
      const result = await this.pool.query(`INSERT INTO ${table} AS previous (team_id, scope, enabled) VALUES ($1,$2,$3)
        ON CONFLICT (team_id) DO UPDATE SET enabled=EXCLUDED.enabled WHERE previous.scope=EXCLUDED.scope`, [teamId, scope, enabled]);
      return result.rowCount === 1;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') return false;
      throw error;
    }
  }

  async listSellerMarketplaceOffers(teamId: string) {
    const { rows } = await this.pool.query(`
      SELECT anchor.id, anchor.seller_team_id AS "sellerTeamId", latest.revision, anchor.target || latest.terms AS offer
      FROM ${this.q('marketplace_offers')} anchor
      CROSS JOIN LATERAL (SELECT revision, terms FROM ${this.q('marketplace_offer_revisions')}
        WHERE offer_id=anchor.id ORDER BY revision DESC LIMIT 1) latest
      WHERE anchor.seller_team_id=$1 ORDER BY anchor.id`, [teamId]);
    return rows.map(row => MarketplaceOfferRevisionSchema.parse(row));
  }

  async getMarketplaceSellerOrder(teamId: string, orderId: string) {
    if (!MarketplaceOrderSchema.shape.id.safeParse(orderId).success) return;
    const { rows: [row] } = await this.pool.query(`
      SELECT record,session_ref,payment_ref,provider_scope FROM ${this.q('marketplace_orders')}
      WHERE id=$1 AND record #>> '{quote,sellerTeamId}'=$2 AND record ? 'connectFeeMinor'`, [orderId, teamId]);
    return row ? this.marketplaceOrderRecord(row) : undefined;
  }

  async listMarketplaceSellerOrders(teamId: string) {
    const result = await this.pool.query(`SELECT record, session_ref, payment_ref, provider_scope FROM ${this.q('marketplace_orders')}
      WHERE record #>> '{quote,sellerTeamId}'=$1 AND record ? 'connectFeeMinor'
      ORDER BY record ->> 'createdAt' DESC, id DESC LIMIT 10`, [teamId]);
    return result.rows.map(row => this.marketplaceOrderRecord(row));
  }

  async beginMarketplaceCheckout(teamId: string, raw: MarketplaceCheckoutInput, actorRef: string, providerScope?: string) {
    return this.beginMarketplaceCheckoutWithSeller(teamId, raw, actorRef, providerScope);
  }

  async beginMarketplaceCheckoutWithSeller(teamId: string, raw: MarketplaceCheckoutInput, actorRef: string, providerScope?: string,
    connect?: { teamId: string; scope: string }, privateRelease?: { buyerTeamId: string; offerId: string }) {
    const input = MarketplaceCheckoutInputSchema.parse({ ...raw, requestId: raw.requestId.toLowerCase(), offerId: raw.offerId.toLowerCase() });
    return this.withMarketplaceBuyer<MarketplaceCheckout>(teamId, async (client) => {
      const orders = this.q('marketplace_orders');
      const requests = this.q('marketplace_checkout_requests');
      const prior = (await client.query(`SELECT request, record FROM ${requests} AS attempt JOIN ${orders} AS saved
        ON (saved.buyer_team_id, saved.id) = (attempt.buyer_team_id, attempt.order_id)
        WHERE attempt.buyer_team_id = $1 AND attempt.request_id = $2`, [teamId, input.requestId])).rows[0];
      if (prior) return isDeepStrictEqual(prior.request, input) ? ok({ state: 'order', order: MarketplaceOrderSchema.parse(prior.record) })
        : err({ code: 'conflict', reason: 'Use a new request ID when changing your checkout selection.' });

      // The same anchor lock serializes a seller's price revision with a buyer accepting the quote.
      const anchor = (await client.query(`SELECT seller_team_id AS "sellerTeamId", target FROM ${this.q('marketplace_offers')}
        WHERE id = $1 FOR SHARE`, [input.offerId])).rows[0];
      if (!anchor) return err({ code: 'not-found', what: 'offer', id: input.offerId });
      const latest = (await client.query(`SELECT revision, terms FROM ${this.q('marketplace_offer_revisions')}
        WHERE offer_id = $1 ORDER BY revision DESC LIMIT 1`, [input.offerId])).rows[0];
      const quote = MarketplaceOfferRevisionSchema.parse({ id: input.offerId, sellerTeamId: anchor.sellerTeamId,
        revision: latest.revision, offer: { ...anchor.target, ...latest.terms } });
      const project = marketplaceOrderProject(quote);
      const { offer } = quote;
      const listing = offer.kind !== 'service'
        ? (await client.query(lockMarketplaceListingVisibility(this.q.bind(this)), [project])).rows[0] : undefined;
      if (listing?.preview_spoke_id) {
        if (privateRelease?.buyerTeamId !== teamId || privateRelease.offerId !== quote.id ||
            !(await client.query(`SELECT 1 FROM ${this.q('marketplace_links')}
              WHERE installation_id = $1 AND team_id = $2 AND NOT disconnected AND registry_digest IS NOT NULL FOR SHARE`,
            [listing.preview_spoke_id, teamId])).rowCount) return err({ code: 'not-found', what: 'offer', id: quote.id });
      }
      const open = (await client.query(`SELECT record FROM ${orders}
        WHERE buyer_team_id = $1 AND kind = $2 AND project_id = $3 AND open_attempt`, [teamId, offer.kind, project])).rows[0];
      let order = open && MarketplaceOrderSchema.parse(open.record);
      if (order && (order.quote.id !== quote.id || order.purpose !== input.purpose || !marketplaceQuoteMatches(order.quote, input))) {
        return err({ code: 'conflict', reason: 'Finish the existing checkout for this project before starting another.' });
      }
      if (!order) {
        if (!marketplaceQuoteMatches(quote, input)) return err({ code: 'conflict', reason: 'Review the exact current price and release again.' });
        if (!offer.available || input.revision !== quote.revision) return err({ code: 'conflict', reason: 'Refresh the offer to see the current terms.' });
        const receiptRow = offer.kind === 'release' && (await client.query(`SELECT id, descriptor_digest, acquired_at
          FROM ${this.q('marketplace_platform_acquisitions')} WHERE team_id = $1 AND platform_id = $2 AND version = $3`,
        [teamId, project, offer.release.version])).rows[0];
        if (receiptRow && offer.kind === 'release' && receiptRow.descriptor_digest !== offer.release.descriptorDigest) {
          return err({ code: 'conflict', reason: 'The team already has a different digest for this version.' });
        }
        const receipt = receiptRow ? { id: String(receiptRow.id), teamId, acquiredAt: iso(receiptRow.acquired_at) } : undefined;
        const through = (await client.query(`SELECT max(cover.through) AS through FROM (
          SELECT through FROM ${this.q('marketplace_purchased_benefits')} WHERE buyer_team_id = $1 AND kind = $2 AND project_id = $3
          UNION ALL SELECT eligible_through FROM ${this.q('marketplace_maintenance')}
          WHERE NOT revoked AND buyer_team_id = $1 AND $2 = 'release' AND platform_id = $3
        ) AS cover WHERE cover.through > statement_timestamp()`, [teamId, offer.kind, project])).rows[0]?.through;
        if (offer.kind === 'release' && offer.coverageInterval === 'month') {
          const active = await client.query(`SELECT 1 FROM ${orders} WHERE buyer_team_id=$1 AND kind='release' AND project_id=$2
            AND record #>> '{renewal,state}' IN ('pending','renewing','past_due','ending') LIMIT 1`, [teamId, project]);
          if (active.rowCount) return err({ code: 'conflict', reason: 'Review the existing coverage subscription.' });
        }
        const access = marketplaceCheckoutAccess(quote, input.purpose, receipt, through ? iso(through) : undefined);
        if (!access.ok) return access;
        if (listing?.visibility === 'retired' && access.value?.state !== 'acquired') {
          return err({ code: 'not-found', what: 'offer', id: quote.id });
        }
        if (access.value) return ok(access.value);
        const fee = marketplaceConnectFee(quote);
        if (fee !== undefined) {
          const binding = (await client.query<MarketplaceSellerBinding>(`SELECT scope, enabled FROM ${this.q('marketplace_sellers')}
            WHERE team_id=$1 FOR SHARE`, [quote.sellerTeamId])).rows[0];
          if (!fee || !connect || connect.teamId !== quote.sellerTeamId || !binding?.enabled || binding.scope !== connect.scope) {
            return err({ code: 'conflict', reason: 'This seller cannot accept new payments. Check back after the seller reconnects Stripe.' });
          }
        }
        const paymentScope = fee === undefined ? providerScope : connect!.scope;
        order = { id: randomUUID(), buyerTeamId: teamId, quote, purpose: input.purpose, createdAt: new Date().toISOString(),
          payment: 'awaiting-payment', fulfillment: { state: 'pending' }, ...(fee !== undefined ? { connectFeeMinor: fee } : {}) };
        await client.query(`INSERT INTO ${orders} (record, provider_scope) VALUES ($1, $2)`, [order, paymentScope ?? null]);
        const audit = await this.appendAuditRecord(client, marketplaceOrderAudit(order, 'created', actorRef));
        if (!audit.ok) return audit;
      }
      await client.query(`INSERT INTO ${requests} (buyer_team_id, request_id, request, order_id) VALUES ($1, $2, $3, $4)`,
        [teamId, input.requestId, input, order.id]);
      return ok({ state: 'order', order });
    });
  }

  private async readMarketplaceOrder(client: Pool | PoolClient, teamId: string, orderId: string): Promise<MarketplaceOrderRecord | undefined> {
    if (!z.uuid().safeParse(orderId).success) return;
    const row = (await client.query(`SELECT record, session_ref, payment_ref, provider_scope FROM ${this.q('marketplace_orders')}
      WHERE buyer_team_id = $1 AND id = $2`, [teamId, orderId])).rows[0];
    return row && this.marketplaceOrderRecord(row);
  }

  private marketplaceOrderRecord(row: { record: unknown; session_ref?: string; payment_ref?: string; provider_scope?: string }): MarketplaceOrderRecord {
    return { order: MarketplaceOrderSchema.parse(row.record), ...(row.session_ref ? { sessionRef: String(row.session_ref) } : {}),
      ...(row.payment_ref ? { paymentRef: String(row.payment_ref) } : {}), ...(row.provider_scope ? { providerScope: String(row.provider_scope) } : {}) };
  }

  async listMarketplaceBuyerOrders(teamId: string, limit: number, afterId?: string) {
    const table = this.q('marketplace_orders');
    const after = afterId ? await this.readMarketplaceOrder(this.pool, teamId, afterId) : undefined;
    if (afterId && !after) return;
    const { rows } = await this.pool.query(`
      SELECT record, session_ref, payment_ref, provider_scope FROM ${table}
      WHERE buyer_team_id=$1 AND ($2::text IS NULL OR (record ->> 'createdAt', id) < ($2,$3::uuid))
      ORDER BY record ->> 'createdAt' DESC, id DESC LIMIT $4`,
    [teamId, after?.order.createdAt ?? null, after?.order.id ?? null, limit]);
    return rows.map(row => this.marketplaceOrderRecord(row));
  }

  getMarketplaceOrder(teamId: string, orderId: string) { return this.readMarketplaceOrder(this.pool, teamId, orderId); }

  async listMarketplaceCoverageInvoices(teamId: string, orderId: string) {
    if (!MarketplaceOrderSchema.shape.id.safeParse(orderId).success) return [];
    const { rows } = await this.pool.query(`SELECT record FROM ${this.q('marketplace_coverage_invoices')}
      WHERE team_id=$1 AND order_id=$2 ORDER BY period_start DESC, invoice_ref DESC`, [teamId, orderId]);
    return rows.map(row => MarketplaceCoverageInvoiceSchema.parse(row.record));
  }

  async recordMarketplaceCoverage(teamId: string, orderId: string, scope: string, status: MarketplaceCoverageStatus,
    invoice?: MarketplaceCoverageInvoice) {
    return this.withMarketplaceBuyer<MarketplaceOrder>(teamId, async client => {
      const record = await this.readMarketplaceOrder(client, teamId, orderId);
      if (!record || record.providerScope !== scope || !record.sessionRef || !monthlyCoverage(record.order)) {
        return err({ code: 'not-found', what: 'coverage order', id: orderId });
      }
      const current = record.order.renewal;
      const verified = MarketplaceCoverageStatusSchema.parse(status);
      if (current && current.subscriptionRef !== verified.subscriptionRef) return err({ code: 'conflict', reason: 'The subscription changed.' });
      const invoices = this.q('marketplace_coverage_invoices');
      if (invoice) {
        const next = MarketplaceCoverageInvoiceSchema.parse(invoice);
        const written = await client.query(`INSERT INTO ${invoices} AS previous
          (scope,invoice_ref,team_id,order_id,period_start,record) VALUES ($1,$2,$3,$4,$5,$6)
          ON CONFLICT (scope,invoice_ref) DO UPDATE SET record=EXCLUDED.record
          WHERE previous.team_id=EXCLUDED.team_id AND previous.order_id=EXCLUDED.order_id AND
            previous.period_start=EXCLUDED.period_start AND previous.record->>'end'=EXCLUDED.record->>'end' AND
            (previous.record->>'state'=EXCLUDED.record->>'state' OR
              (previous.record->>'state'<>'refunded' AND (previous.record->>'state'<>'paid' OR EXCLUDED.record->>'state'='refunded')))`,
        [scope, next.id, teamId, orderId, next.start, next]);
        if (!written.rowCount) return err({ code: 'conflict', reason: 'The invoice evidence conflicts with the saved period.' });
      }
      const { rows } = await client.query(`SELECT record FROM ${invoices} WHERE team_id=$1 AND order_id=$2
        ORDER BY period_start DESC,invoice_ref DESC`, [teamId, orderId]);
      const order = updateMarketplaceCoverage(record.order, verified, rows.map(row => MarketplaceCoverageInvoiceSchema.parse(row.record)));
      if (isDeepStrictEqual(order, record.order)) return ok(order);
      await client.query(`UPDATE ${this.q('marketplace_orders')} SET record=$3 WHERE buyer_team_id=$1 AND id=$2`, [teamId, orderId, order]);
      const audited = await this.appendAuditRecord(client, marketplaceOrderAudit(order, 'payment'));
      return audited.ok ? ok(order) : audited;
    });
  }

  async enqueueMarketplacePaymentEvent(event: MarketplacePaymentEvent) {
    await this.pool.query(`INSERT INTO ${this.q('marketplace_payment_events')} (scope, event_id, resource, reference, billing_resource)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT (scope, event_id) DO NOTHING`,
      [event.scope, event.eventId, event.resource, event.reference, event.billingResource ?? null]);
  }

  async claimMarketplacePaymentEvent(scope: string): Promise<MarketplacePaymentWork> {
    const events = this.q('marketplace_payment_events');
    const result = await this.pool.query<Omit<MarketplacePaymentWork, 'billingResource'> & { billingResource: MarketplacePaymentWork['billingResource'] | null }>(`WITH next AS (
      SELECT event_id FROM ${events} WHERE scope = $1 AND available_at <= now() AND completed_at IS NULL
      ORDER BY available_at, event_id FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE ${events} AS work SET attempts = attempts + 1, available_at = now() + interval '2 minutes'
      FROM next WHERE work.scope = $1 AND work.event_id = next.event_id
      RETURNING work.scope, work.event_id AS "eventId", work.resource, work.reference, work.attempts, work.billing_resource AS "billingResource"`, [scope]);
    return result.rows.map(({ billingResource, ...work }) => ({ ...work, ...(billingResource ? { billingResource } : {}) }))[0]!;
  }

  async finishMarketplacePaymentEvent(work: MarketplacePaymentWork, success: boolean) {
    await this.pool.query(`UPDATE ${this.q('marketplace_payment_events')} SET
      completed_at = CASE WHEN $4 THEN now() ELSE NULL END,
      available_at = now() + LEAST(300, 2 * attempts) * interval '1 second',
      last_error = CASE WHEN $4 THEN NULL ELSE 'reconciliation-retry' END
      WHERE scope = $1 AND event_id = $2 AND attempts = $3 AND completed_at IS NULL`, [work.scope, work.eventId, work.attempts, success]);
  }

  async reserveMarketplacePilotOrder(scope: string, orderId: string) {
    const saved = await this.pool.query(`INSERT INTO ${this.q('marketplace_pilot_orders')} AS pilot (scope, order_id)
      SELECT provider_scope, id FROM ${this.q('marketplace_orders')} WHERE id = $2 AND provider_scope = $1
      ON CONFLICT (scope) DO UPDATE SET order_id = EXCLUDED.order_id WHERE pilot.order_id = EXCLUDED.order_id`, [scope, orderId]);
    return saved.rowCount === 1;
  }

  async recordMarketplaceCheckoutSession(teamId: string, orderId: string, sessionRef: string) {
    try {
      return await this.withMarketplaceBuyer(teamId, async (client) => {
        const record = await this.readMarketplaceOrder(client, teamId, orderId);
        if (!record) return err({ code: 'not-found', what: 'order', id: orderId });
        if (!marketplacePaymentRef.safeParse(sessionRef).success || (record.sessionRef && record.sessionRef !== sessionRef)) {
          return err({ code: 'conflict', reason: 'The processor session differs from this order.' });
        }
        if (!record.sessionRef) await client.query(`UPDATE ${this.q('marketplace_orders')} SET session_ref = $3
          WHERE buyer_team_id = $1 AND id = $2`, [teamId, orderId, sessionRef]);
        return ok({ ...record, sessionRef });
      });
    } catch (error) {
      if ((error as { code?: string }).code !== '23505') throw error;
      return err({ code: 'conflict', reason: 'The processor session is already associated with another order.' });
    }
  }

  async recordMarketplacePayment(teamId: string, orderId: string, raw: MarketplacePaymentObservation) {
    try {
      return await this.withMarketplaceBuyer(teamId, async (client) => {
        const record = await this.readMarketplaceOrder(client, teamId, orderId);
        if (!record) return err({ code: 'not-found', what: 'order', id: orderId });
        const result = applyMarketplacePayment(record, MarketplacePaymentObservationSchema.parse(raw));
        if (!result.ok || isDeepStrictEqual(result.value, record)) return result;
        await client.query(`UPDATE ${this.q('marketplace_orders')} SET record = $3, payment_ref = $4 WHERE buyer_team_id = $1 AND id = $2`,
          [teamId, orderId, result.value.order, result.value.paymentRef ?? null]);
        const audit = await this.appendAuditRecord(client, marketplaceOrderAudit(result.value.order, 'payment'));
        return audit.ok ? result : audit;
      });
    } catch (error) {
      if ((error as { code?: string }).code !== '23505') throw error;
      return err({ code: 'conflict', reason: 'The processor payment is already associated with another order.' });
    }
  }

  async fulfillMarketplaceOrder(teamId: string, orderId: string) {
    return this.withMarketplaceBuyer(teamId, async (client) => {
      const record = await this.readMarketplaceOrder(client, teamId, orderId);
      if (!record) return err({ code: 'not-found', what: 'order', id: orderId });
      const { order } = record;
      const through = marketplaceOrderTerm(order);
      if (!through) return ok(order);
      const { offer } = order.quote;
      let receipt;
      if (offer.kind === 'release') {
        const { platformId, version, descriptorDigest } = offer.release;
        const saved = (await client.query(`INSERT INTO ${this.q('marketplace_platform_acquisitions')} AS receipt
          (team_id, platform_id, version, descriptor_digest, id) VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (team_id, platform_id, version) DO UPDATE SET descriptor_digest = receipt.descriptor_digest
          WHERE receipt.descriptor_digest = EXCLUDED.descriptor_digest RETURNING id, acquired_at`,
        [teamId, platformId, version, descriptorDigest, newId('acquisition')])).rows[0];
        if (!saved) return err({ code: 'conflict', reason: 'The existing receipt has a different release digest.' });
        receipt = { id: String(saved.id), teamId, acquiredAt: iso(saved.acquired_at) };
      }
      const fulfilled: MarketplaceOrder = { ...order, fulfillment: { state: 'fulfilled', through, ...(receipt ? { receipt } : {}) } };
      await client.query(`UPDATE ${this.q('marketplace_orders')} SET record = $3 WHERE buyer_team_id = $1 AND id = $2`, [teamId, orderId, fulfilled]);
      const audit = await this.appendAuditRecord(client, marketplaceOrderAudit(fulfilled, 'fulfilled'));
      return audit.ok ? ok(fulfilled) : audit;
    });
  }

  async readMarketplacePublisherCoverage(scope: CoverageScope) {
    const table = this.q.bind(this);
    const result = await this.inTransaction(async (client) => {
      if (!await marketplaceListingAvailability(client, table, scope, 'read')) return ok(undefined);
      const existing = await client.query(`SELECT 1 FROM ${table('teams')} WHERE id = $1`, [scope.buyerTeamId]);
      if (!existing.rowCount) return ok(undefined);
      const grant = await readMarketplaceCoverageGrant(client, table, scope.platformId, scope.buyerTeamId);
      return ok(publisherCoverage(scope, grant, Date.now()));
    });
    return result.ok ? result.value : undefined;
  }

  async readMarketplaceBuyerCoverage(scope: Pick<CoverageScope, 'buyerTeamId' | 'platformId' | 'spokeId' | 'registryDigest'>) {
    return readMarketplaceBuyerCoverage(this.pool, this.q.bind(this), scope);
  }

  async changeMarketplaceCoverage(input: CoverageChange): Promise<CoverageResult> {
    const table = this.q.bind(this);
    const result = await this.withMarketplaceBuyer<CoverageResult>(input.buyerTeamId, async (client) => {
      if (!await marketplaceListingAvailability(client, table, input, 'read')) return ok(undefined);
      const saved = await readMarketplaceCoverageGrant(client, table, input.platformId, input.buyerTeamId);
      const { rows: [{ now }] } = await client.query(`SELECT statement_timestamp() AS now`);
      const timestamp = (now as Date).getTime();
      const next = nextCoverageGrant(input, saved, timestamp);
      if (typeof next === 'string') return ok(next);
      if (next !== saved) {
        await saveMarketplaceCoverageGrant(client, table, input.platformId, input.buyerTeamId, next);
        const audit = await this.appendAuditRecord(client, { actorKind: 'controller', actorRef: input.spokeId,
          action: 'marketplace.listing.coverage', target: input.platformId,
          detail: { buyerTeamId: input.buyerTeamId, action: input.action, operationId: input.operationId } });
        if (!audit.ok) return audit;
      }
      return ok(publisherCoverage(input, next, timestamp));
    });
    if (result.ok) return result.value;
    if (result.code === 'not-found') return;
    throw new Error('Could not save the marketplace coverage decision');
  }

  async setMarketplaceMaintenance(publisherTeamId: string, platformId: string, buyerTeamId: string, through: string) {
    const result = await this.withMarketplaceBuyer(buyerTeamId, async client => {
      const saved = await client.query(
        `INSERT INTO ${this.q('marketplace_maintenance')} (platform_id, buyer_team_id, eligible_through, revision)
         SELECT platform.id, $3, $4::timestamptz, $5 FROM ${this.q('marketplace_platforms')} AS platform
         WHERE platform.publisher_team_id = $1 AND platform.id = $2
         ON CONFLICT (platform_id, buyer_team_id) DO UPDATE
         SET eligible_through = EXCLUDED.eligible_through, revision = EXCLUDED.revision, revoked = false`,
        [publisherTeamId, platformId, buyerTeamId, through, newId('coverage')],
      );
      return ok(saved.rowCount === 1);
    });
    return result.ok && result.value;
  }

  async hasMarketplaceAcquisition(installationId: string, registryDigest: string, release: MarketplacePlatformAcquisitionInput) {
    const result = await this.pool.query(
      `SELECT 1 FROM ${this.q('marketplace_links')} AS link
       JOIN ${this.q('marketplace_platform_acquisitions')} AS receipt ON receipt.team_id = link.team_id
       LEFT JOIN ${this.q('marketplace_listing_metadata')} listing ON listing.platform_id = receipt.platform_id
       LEFT JOIN ${this.q('marketplace_release_metadata')} meta ON meta.platform_id = receipt.platform_id AND meta.version = receipt.version
       WHERE (meta.preview_spoke_id IS NULL OR (meta.preview_spoke_id = link.installation_id AND meta.withdrawn_at IS NULL))
         AND link.installation_id = $1 AND link.registry_digest = $2 AND NOT link.disconnected
         AND (listing.preview_spoke_id IS NULL OR listing.preview_spoke_id = link.installation_id)
         AND receipt.platform_id = $3 AND receipt.version = $4 AND receipt.descriptor_digest = $5`,
      [installationId, registryDigest, release.platformId, release.version, release.descriptorDigest]);
    return result.rowCount === 1;
  }

  private async spokeAcquisitionByRelease(teamId: string, releaseId: string) {
    const { rows: [row] } = await this.pool.query(
      `SELECT document FROM ${this.q('spoke_acquisitions')} WHERE team_id = $1 AND release_id = $2`, [teamId, releaseId]);
    return row && SpokeAcquiredReleaseSchema.parse(row.document);
  }

  private async spokeAcquisitionRequest({ teamId, personId, requestDigest }: SpokeAcquisitionRequest) {
    const { rows: [row] } = await this.pool.query(
      `SELECT document FROM ${this.q('spoke_acquisition_requests')} WHERE team_id = $1 AND person_id = $2 AND request_digest = $3`,
      [teamId, personId, requestDigest]);
    return row && SpokeAcquisitionRequestSchema.parse(row.document);
  }

  async reserveSpokeAcquisition(raw: SpokeAcquisitionRequest): Promise<SpokeAcquisitionReservation> {
    const input = SpokeAcquisitionRequestSchema.parse(raw);
    const { teamId, personId, requestDigest, releaseId } = input;
    const member = await this.getTeamMember(teamId, personId);
    if (!member.ok) return { status: 'hidden' };
    if (member.value.role !== 'owner') return { status: 'forbidden' };
    await this.pool.query(`INSERT INTO ${this.q('spoke_acquisition_requests')} (team_id, person_id, request_digest, document)
       SELECT $1, $2, $3, $4 FROM ${this.q('team_members')} WHERE team_id = $1 AND person_id = $2 AND role = 'owner'
       ON CONFLICT DO NOTHING`, [teamId, personId, requestDigest, input]);
    const reservation = await this.spokeAcquisitionRequest(input);
    if (!reservation || !sameAcquisitionRequest(reservation, input)) return { status: 'conflict' };
    const saved = await this.spokeAcquisitionByRelease(teamId, releaseId);
    return saved && (!input.orderId || saved.receipt.orderId === input.orderId)
      ? { status: 'saved', acquired: saved } : { status: 'pending' };
  }

  async saveSpokeAcquisition(raw: SpokeAcquisitionRequest, received: SpokeAcquiredRelease): Promise<SpokeAcquisitionReservation> {
    const input = SpokeAcquisitionRequestSchema.parse(raw);
    const acquired = SpokeAcquiredReleaseSchema.parse(received);
    const { teamId, personId, releaseId } = input;
    const member = await this.getTeamMember(teamId, personId);
    if (!member.ok) return { status: 'hidden' };
    if (member.value.role !== 'owner') return { status: 'forbidden' };
    const reservation = await this.spokeAcquisitionRequest(input);
    if (!reservation || !sameAcquisitionRequest(reservation, input) || acquired.receipt.releaseId !== releaseId ||
      acquired.receipt.orderId !== input.orderId) return { status: 'conflict' };
    await this.pool.query(`INSERT INTO ${this.q('spoke_acquisitions')} (team_id, release_id, receipt_id, document)
       SELECT $1, $2, $3, $4 FROM ${this.q('team_members')} WHERE team_id = $1 AND person_id = $5 AND role = 'owner'
       ON CONFLICT DO NOTHING`, [teamId, releaseId, acquired.receipt.id, acquired, personId]);
    const saved = await this.spokeAcquisitionByRelease(teamId, releaseId);
    return saved && saved.receipt.id === acquired.receipt.id && saved.receipt.pin.digest === acquired.receipt.pin.digest
      ? { status: 'saved', acquired: saved } : { status: 'conflict' };
  }

  async listSpokeAcquisitions(teamId: string) {
    const { rows } = await this.pool.query(`SELECT document FROM ${this.q('spoke_acquisitions')} WHERE team_id = $1`, [teamId]);
    return rows.map(({ document }) => SpokeAcquiredReleaseSchema.parse(document));
  }

  async reserveSpokeRetention(operation: SpokeRetentionOperation) {
    const { id, teamId, receiptId, personId, requestDigest, createdAt } = operation;
    const table = this.q('spoke_release_retention');
    const { rows: [row] } = await this.pool.query(`INSERT INTO ${table} AS prior
      (id, team_id, receipt_id, person_id, request_digest, created_at)
      SELECT $1, $2, $3, $4, $5, $6 FROM ${this.q('team_members')}
      WHERE team_id = $2 AND person_id = $4 AND role = 'owner'
      ON CONFLICT (team_id, person_id, request_digest) DO UPDATE SET request_digest = prior.request_digest
      WHERE prior.receipt_id = EXCLUDED.receipt_id
      RETURNING id, created_at`, [id, teamId, receiptId, personId, requestDigest, createdAt]);
    return row ? { ...operation, id: String(row.id), createdAt: iso(row.created_at) } : undefined;
  }

  async readSpokeRetention(id: string, personId: string) {
    if (!z.uuid().safeParse(id).success) return;
    const { rows: [row] } = await this.pool.query(`SELECT r.id, r.team_id AS "teamId", r.receipt_id AS "receiptId",
      r.person_id AS "personId", r.request_digest AS "requestDigest", r.created_at AS "createdAt"
      FROM ${this.q('spoke_release_retention')} r JOIN ${this.q('team_members')} m ON m.team_id = r.team_id
      WHERE r.id = $1 AND m.person_id = $2`, [id, personId]);
    return row ? { ...row, createdAt: iso(row.createdAt) } as SpokeRetentionOperation : undefined;
  }

  async reserveSpokeRetentionRetry(id: string, personId: string, requestDigest: string) {
    if (!z.uuid().safeParse(id).success) return false;
    const result = await this.pool.query(`INSERT INTO ${this.q('spoke_release_retention_retries')} (operation_id, request_digest)
      SELECT r.id, $3 FROM ${this.q('spoke_release_retention')} r JOIN ${this.q('team_members')} m ON m.team_id = r.team_id
      WHERE r.id = $1 AND m.person_id = $2 AND m.role = 'owner' ON CONFLICT DO NOTHING`, [id, personId, requestDigest]);
    return result.rowCount === 1;
  }

  async readSpokeAcquisition(teamId: string, receiptId: string) {
    const { rows: [row] } = await this.pool.query(
      `SELECT document FROM ${this.q('spoke_acquisitions')} WHERE team_id = $1 AND receipt_id = $2`, [teamId, receiptId]);
    return row && SpokeAcquiredReleaseSchema.parse(row.document);
  }

  async findMarketplaceAcquisition(installationId: string, registryDigest: string, receiptId: string) {
    const { rows: [row] } = await this.pool.query<{ id: string; team_id: string; acquired_at: Date; platform_id: string;
      version: string; descriptor_digest: string; preview: boolean }>(
      `SELECT receipt.id, receipt.team_id, receipt.acquired_at, receipt.platform_id, receipt.version, receipt.descriptor_digest,
              meta.preview_spoke_id IS NOT NULL AS preview
         FROM ${this.q('marketplace_links')} AS link
         JOIN ${this.q('marketplace_platform_acquisitions')} AS receipt ON receipt.team_id = link.team_id
         LEFT JOIN ${this.q('marketplace_listing_metadata')} listing ON listing.platform_id = receipt.platform_id
         LEFT JOIN ${this.q('marketplace_release_metadata')} meta ON meta.platform_id = receipt.platform_id AND meta.version = receipt.version
         WHERE (meta.preview_spoke_id IS NULL OR (meta.preview_spoke_id = link.installation_id AND meta.withdrawn_at IS NULL))
           AND link.installation_id = $1 AND link.registry_digest = $2 AND NOT link.disconnected
           AND (listing.preview_spoke_id IS NULL OR listing.preview_spoke_id = link.installation_id) AND receipt.id = $3`,
      [installationId, registryDigest, receiptId]);
    return row && { receipt: { id: row.id, teamId: row.team_id, acquiredAt: iso(row.acquired_at) },
      release: { platformId: row.platform_id, version: row.version, descriptorDigest: row.descriptor_digest },
      ...(row.preview ? { preview: true as const } : {}) };
  }

  async acquireMarketplacePlatformRelease(installationId: string, registryDigest: string, release: MarketplacePlatformAcquisitionInput, requiresMaintenance = false) {
    const { rows: [buyer] } = await this.pool.query<{ teamId: string }>(
      `SELECT team_id AS "teamId" FROM ${this.q('marketplace_links')}
       WHERE installation_id = $1 AND registry_digest = $2 AND NOT disconnected`, [installationId, registryDigest],
    );
    if (!buyer) return;
    // Checkout, settlement and publisher grants take the same buyer lock. Read coverage in a
    // new statement after acquiring it so a completed refund or grant change governs admission.
    const result = await this.withMarketplaceBuyer(buyer.teamId, async client => {
      const { rows: [listing] } = await client.query(lockMarketplaceListingVisibility(this.q.bind(this)), [release.platformId]);
      if (listing?.preview_spoke_id && listing.preview_spoke_id !== installationId) return ok(undefined);
      const { rows: [meta] } = await client.query<{ preview_spoke_id?: string; withdrawn_at?: Date }>(
        `SELECT preview_spoke_id, withdrawn_at FROM ${this.q('marketplace_release_metadata')}
         WHERE platform_id = $1 AND version = $2 FOR SHARE`, [release.platformId, release.version]);
      if (meta?.preview_spoke_id && (meta.preview_spoke_id !== installationId || meta.withdrawn_at)) return ok(undefined);
      const { rows: [saved] } = await client.query(
        `INSERT INTO ${this.q('marketplace_platform_acquisitions')} AS receipt (id, team_id, platform_id, version, descriptor_digest)
         SELECT $4, link.team_id, $5, $6, $7 FROM ${this.q('marketplace_links')} AS link
         WHERE link.installation_id = $1 AND link.registry_digest = $2 AND link.team_id = $3 AND NOT link.disconnected
           AND (EXISTS (
             SELECT 1 FROM ${this.q('marketplace_platform_acquisitions')} AS prior
             WHERE prior.platform_id = $5 AND prior.team_id = $3 AND prior.version = $6 AND prior.descriptor_digest = $7
           ) OR (NOT $8::boolean AND (NOT $9::boolean OR EXISTS (
             SELECT 1 FROM ${this.q('marketplace_maintenance')} AS term
             WHERE term.platform_id = $5 AND term.buyer_team_id = $3 AND NOT term.revoked AND term.eligible_through > statement_timestamp()
           ) OR EXISTS (
             SELECT 1 FROM ${this.q('marketplace_purchased_benefits')} AS benefit
             WHERE benefit.project_id = $5 AND benefit.buyer_team_id = $3 AND benefit.kind = 'release'
               AND benefit.through > statement_timestamp()
           ))))
         FOR SHARE OF link
         ON CONFLICT (team_id, platform_id, version) DO UPDATE SET descriptor_digest = receipt.descriptor_digest
         WHERE receipt.descriptor_digest = EXCLUDED.descriptor_digest
         RETURNING id, team_id AS "teamId", acquired_at AS "acquiredAt"`,
        [installationId, registryDigest, buyer.teamId, newId('acquisition'), release.platformId, release.version,
          release.descriptorDigest, listing?.visibility === 'retired', requiresMaintenance],
      );
      return ok(saved ? { id: String(saved.id), teamId: String(saved.teamId), acquiredAt: iso(saved.acquiredAt) } : undefined);
    });
    return result.ok ? result.value : undefined;
  }

  async listMarketplaceReleases() {
    const result = await this.pool.query(
      `SELECT template, version, revision, installer, image FROM ${this.q('marketplace_releases')}`,
    );
    return result.rows.map(({ image, ...release }) => MarketplaceReleasePublicationSchema.parse({
      ...release, ...(image === null ? {} : { image }),
    }));
  }

  async publishMarketplaceRelease(release: MarketplaceReleasePublication): Promise<"conflict" | "created" | "existing"> {
    const { template, version, revision, installer, image } = release;
    const result = await this.pool.query(
      `INSERT INTO ${this.q('marketplace_releases')} (template, version, revision, installer, image)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (template, version) DO NOTHING`,
      [template, version, revision, installer, image ?? null],
    );
    if (result.rowCount === 1) return 'created';
    const existing = await this.pool.query(
      `SELECT 1 FROM ${this.q('marketplace_releases')}
       WHERE template = $1 AND version = $2 AND revision = $3 AND installer = $4 AND image IS NOT DISTINCT FROM $5::text`,
      [template, version, revision, installer, image ?? null],
    );
    return existing.rowCount === 1 ? 'existing' : 'conflict';
  }

  async readMarketplaceLinkRevision(teamId: string, installationId: string) {
    const { rows } = await this.pool.query<{ registry_digest: string }>(
      `SELECT registry_digest FROM ${this.q('marketplace_links')} WHERE team_id = $1 AND installation_id = $2 AND NOT disconnected`,
      [teamId, installationId]);
    return rows[0]?.registry_digest;
  }

  async verifyMarketplaceCredential(installationId: string, registryDigest: string): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT installation_id FROM ${this.q('marketplace_links')}
       WHERE installation_id = $1 AND registry_digest = $2 AND NOT disconnected`, [installationId, registryDigest],
    );
    return result.rowCount === 1;
  }

  async createTeam(input: { name: string }) {
    const name = normaliseName(input.name);
    if (name.length > 40 || !SLUG_PATTERN.test(name)) return err({ code: 'conflict', reason: SLUG_MESSAGE });
    const admitted = admit(TeamSchema, { id: newId('team'), name, createdAt: new Date().toISOString() }, 'team');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const team = admitted.value;
    try {
      await this.pool.query(`INSERT INTO ${this.q('teams')} (id, name, created_at) VALUES ($1,$2,$3)`, [team.id, team.name, team.createdAt]);
    } catch (error) {
      // The unique index is D45's rule; surface it as the same typed conflict the double raises so neither
      // driver can be the only one that knows.
      if ((error as { code?: string }).code === '23505') return err({ code: 'conflict', reason: `a team named "${name}" already exists` });
      throw error;
    }
    return ok(team);
  }

  async seedInstallationTeam({ id, name, personId, displayName, requestHash }: TeamSeed) {
    const admitted = admit(TeamSchema, { id, name, createdAt: new Date().toISOString() }, 'installation team');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const now = admitted.value.createdAt;
    const result = await this.pool.query(
      `WITH inserted AS (
         INSERT INTO ${this.q('teams')} (id, name, created_at, profile, creation_hash)
         SELECT $1,$2,$3::timestamptz,$5::jsonb,$6 FROM ${this.q('persons')} WHERE id = $4
         ON CONFLICT DO NOTHING
         RETURNING id, name, created_at
       ), membership AS (
         INSERT INTO ${this.q('team_members')} (team_id, person_id, role, added_at)
         SELECT id,$4,'owner',$3::timestamptz FROM inserted
       )
       SELECT id, name, created_at FROM inserted`, [id, name, now, personId,
      displayName ? JSON.stringify(initialTeamPresentation({ name }, displayName)) : null, requestHash ?? null]);
    if (result.rows[0]) return this.asTeam(result.rows[0] as Row);
    const { rows: [existing] } = await this.pool.query<Row>(
      `SELECT id, name, created_at FROM ${this.q('teams')}
       WHERE id = $1 AND name = $2 AND creation_hash IS NOT DISTINCT FROM $3`, [id, name, requestHash ?? null]);
    return existing ? this.asTeam(existing) : err({ code: 'conflict', reason: 'The requested team could not be created' });
  }

  async getTeam(id: string) {
    const rows = (await this.pool.query(`SELECT id, name, created_at FROM ${this.q('teams')} WHERE id = $1`, [id])).rows as Row[];
    const row = rows[0];
    return row ? this.asTeam(row) : err({ code: 'not-found', what: 'team', id });
  }

  async listTeams() {
    const rows = (await this.pool.query(`SELECT id, name, created_at FROM ${this.q('teams')} ORDER BY created_at ASC`)).rows as Row[];
    return values(rows.map((r) => this.asTeam(r)));
  }

  async readTeamDirectory(personId: string): Promise<TeamDirectoryEntry[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT t.id, t.name, t.created_at, t.profile, t.profile_revision, m.role
       FROM ${this.q('team_members')} m INNER JOIN ${this.q('teams')} t ON t.id = m.team_id
       WHERE m.person_id = $1 ORDER BY t.name`, [personId]);
    return rows.flatMap((row) => {
      const team = this.asTeam(row);
      return team.ok ? [{ team: team.value, role: row.role as TeamRole, revision: Number(row.profile_revision),
        profile: (row.profile as TeamPresentation | null) ?? initialTeamPresentation(team.value) }] : [];
    });
  }
  async readTeamPresentation(teamId: string): Promise<TeamPresentation | undefined> {
    const { rows: [found] } = await this.pool.query<Row>(
      `SELECT name, profile FROM ${this.q('teams')} WHERE id = $1`, [teamId]);
    if (found) return (found.profile as TeamPresentation | null) ?? initialTeamPresentation({ name: String(found.name) });
  }
  async readPersonProfile(personId: string): Promise<ProfileSnapshot | undefined> {
    const { rows } = await this.pool.query<ProfileSnapshot>(
      `SELECT profile, revision FROM ${this.q('person_profiles')} WHERE person_id = $1`, [personId]);
    return rows[0];
  }
  async readPublicPersonProfile(handle: string): Promise<PersonProfile | undefined> {
    const { rows } = await this.pool.query<{ profile: PersonProfile }>(
      `SELECT profile FROM ${this.q('person_profiles')} WHERE handle = $1 AND profile->'public' = 'true'::jsonb`, [handle]);
    return rows[0]?.profile;
  }
  async readProfileAvatar(id: string, personId?: string): Promise<Uint8Array | undefined> {
    const { rows } = await this.pool.query<{ avatar_image: Buffer }>(
      `SELECT avatar_image FROM ${this.q('person_profiles')} WHERE avatar_id = $1
      AND (person_id = $2 OR profile->'public' = 'true'::jsonb)`, [id, personId ?? null]);
    return rows[0]?.avatar_image;
  }
  async writePersonProfile(input: PersonProfileWrite) {
    const client = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const owner = await client.query(`SELECT id FROM ${this.q('persons')} WHERE id = $1 FOR UPDATE`, [input.personId]);
      if (!owner.rowCount) return err({ code: 'not-found', what: 'person', id: input.personId });
      const { rows: [replay] } = await client.query<{ request_hash: string; result: ProfileSnapshot }>(
        `SELECT request_hash, result FROM ${this.q('person_profile_mutations')} WHERE id = $1 AND person_id = $2`,
        [input.proof.id, input.personId]);
      if (replay) return replay.request_hash === input.proof.contentHash ? ok(replay.result) :
        err({ code: 'conflict', reason: 'The profile request is already in use' });
      const { rows: [previous] } = await client.query<ProfileSnapshot>(
        `SELECT profile, revision FROM ${this.q('person_profiles')} WHERE person_id = $1`, [input.personId]);
      if ((previous?.revision ?? 0) !== input.revision) return err({ code: 'conflict', reason: staleProfile });
      const selected = input.profile.sharedFollowIds;
      if (selected?.length) {
        const { rowCount } = await client.query(`SELECT 1 FROM ${this.q('personal_notification_settings')}
          WHERE person_id = $1 AND (settings->'follows') ?& $2::text[]`, [input.personId, selected]);
        if (!rowCount) return err({ code: 'conflict', reason: ineligibleSharedFollows });
      }
      const sharedFollowIds = selected ?? previous?.profile.sharedFollowIds;
      const result = { profile: { ...input.profile, ...(sharedFollowIds ? { sharedFollowIds } : {}) }, revision: input.revision + 1 };
      await client.query(`INSERT INTO ${this.q('person_profiles')} AS previous (person_id, handle, profile, revision, avatar_id, avatar_image)
        VALUES ($1,$2,$3::jsonb,$4,$5,$6) ON CONFLICT (person_id) DO UPDATE
        SET handle = EXCLUDED.handle, profile = EXCLUDED.profile, revision = EXCLUDED.revision,
            avatar_id = COALESCE(EXCLUDED.avatar_id, CASE WHEN previous.profile->'avatarUrl' = EXCLUDED.profile->'avatarUrl' THEN previous.avatar_id END),
            avatar_image = COALESCE(EXCLUDED.avatar_image, CASE WHEN previous.profile->'avatarUrl' = EXCLUDED.profile->'avatarUrl' THEN previous.avatar_image END)`,
        [input.personId, input.profile.handle, JSON.stringify(result.profile), result.revision,
          input.avatar?.id ?? null, input.avatar ? Buffer.from(input.avatar.image) : null]);
      await client.query(`INSERT INTO ${this.q('person_profile_mutations')} (id, person_id, request_hash, result)
        VALUES ($1,$2,$3,$4::jsonb)`, [input.proof.id, input.personId, input.proof.contentHash, JSON.stringify(result)]);
      await client.query('COMMIT');
      committed = true;
      return ok(result);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') return err({ code: 'conflict', reason: 'This username is already in use' });
      throw error;
    } finally {
      try { if (!committed) await client.query('ROLLBACK'); }
      finally { client.release(); }
    }
  }
  async readPublicTeamPresentation(slug: string): Promise<TeamPresentation | undefined> {
    const { rows } = await this.pool.query<{ profile: TeamPresentation }>(
      `SELECT profile FROM ${this.q('teams')} WHERE name = $1 AND profile->'public' = 'true'::jsonb`, [slug]);
    return rows[0]?.profile;
  }
  private async lockTeamOwner(client: PoolClient, teamId: string, actorId: string): Promise<boolean> {
    await client.query(`SELECT id FROM ${this.q('teams')} WHERE id = $1 FOR UPDATE`, [teamId]);
    const acting = await client.query(
      `SELECT 1 FROM ${this.q('team_members')} WHERE team_id = $1 AND person_id = $2 AND role = 'owner'`,
      [teamId, actorId]);
    return acting.rowCount === 1;
  }

  async updateTeamPresentation(input: TeamProfileUpdate) {
    const client = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      if (!await this.lockTeamOwner(client, input.teamId, input.actorId)) return err({ code: 'not-found', what: 'team', id: input.teamId });
      const { rows: [replay] } = await client.query<{ request_hash: string; result: TeamDirectoryEntry }>(
        `SELECT request_hash, result FROM ${this.q('team_mutations')} WHERE id = $1 AND team_id = $2`,
        [input.proof.id, input.teamId]);
      if (replay) return replay.request_hash === input.proof.contentHash ? ok(replay.result) :
        err({ code: 'conflict', reason: 'The team settings request is already in use' });
      const { rows: [updated] } = await client.query<Row>(
        `UPDATE ${this.q('teams')} SET profile = $3::jsonb, profile_revision = profile_revision + 1
         WHERE id = $1 AND profile_revision = $2 RETURNING id, name, created_at, profile_revision`,
        [input.teamId, input.revision, JSON.stringify(input.profile)]);
      if (!updated) return err({ code: 'conflict', reason: staleTeamProfile });
      const team = this.asTeam(updated);
      if (!team.ok) return team;
      const result: TeamDirectoryEntry = { team: team.value, role: 'owner', profile: input.profile, revision: Number(updated.profile_revision) };
      await client.query(`INSERT INTO ${this.q('team_mutations')} (id, team_id, request_hash, result) VALUES ($1,$2,$3,$4::jsonb)`,
        [input.proof.id, input.teamId, input.proof.contentHash, JSON.stringify(result)]);
      await client.query('COMMIT');
      committed = true;
      return ok(result);
    } finally {
      try { if (!committed) await client.query('ROLLBACK'); }
      finally { client.release(); }
    }
  }

  private asTeam(row: Row): StoreResult<Team> {
    const admitted = admit(TeamSchema, { id: row.id, name: row.name, createdAt: iso(row.created_at) }, 'team row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }

  async createInstance(input: NewInstance) {
    const now = new Date().toISOString();
    const admitted = admit(InstanceSchema, {
      id: newId('inst'), teamId: input.teamId, name: input.name, template: input.template,
      ...(input.templateRef === undefined ? {} : { templateRef: input.templateRef }),
      state: input.state ?? 'pending', provider: input.provider ?? 'railway', createdAt: now, updatedAt: now,
    }, 'instance');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const i = admitted.value;
    try {
      await this.pool.query(
        `INSERT INTO ${this.q('instances')} (id, team_id, name, template, template_repo, template_commit, state, provider, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [i.id, i.teamId, i.name, i.template, i.templateRef?.repo ?? null, i.templateRef?.commitSha ?? null, i.state, i.provider, i.createdAt, i.updatedAt]);
    } catch (error) {
      const code = (error as { code?: string }).code;
      // A foreign-key violation is the referential guard the suite asserts; report it as a typed refusal.
      if (code === '23503') return err({ code: 'not-found', what: 'team', id: input.teamId });
      // The unique index on (team_id, name) is D45's rule, and it must surface as the same typed conflict the
      // double raises -- otherwise the two drivers answer the same collision differently, and only one of
      // them is what production runs.
      if (code === '23505') return err({ code: 'conflict', reason: `team ${input.teamId} already has an instance named "${input.name}"` });
      throw error;
    }
    return ok(i);
  }

  async recordMarketplaceInstall(instance: Instance, verified: VerifiedMarketplaceInstall): Promise<StoreResult<Instance>> {
    const admitted = admit(MarketplaceInstallRecordSchema, { instance, verified }, 'marketplace install');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const { receipt, plan } = admitted.value.verified;
    try {
      await this.pool.query(
        `WITH installed AS (
           INSERT INTO ${this.q('instances')}
             (id, team_id, name, template, template_repo, template_commit, state, provider, created_at, updated_at, marketplace_receipt, desired_plan_hash)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10::jsonb,$11)
           RETURNING id
         )
         INSERT INTO ${this.q('plans')} (instance_id, plan_hash, plan, registered_at)
         SELECT id, $11, $12::jsonb, now() FROM installed WHERE $11 IS NOT NULL`,
        [instance.id, instance.teamId, instance.name, instance.template, instance.templateRef?.repo ?? null,
          instance.templateRef?.commitSha ?? null, instance.state, instance.provider, instance.createdAt,
          JSON.stringify(receipt), plan?.planHash ?? null, plan ? JSON.stringify(plan) : null],
      );
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '23503') return err({ code: 'not-found', what: 'team', id: instance.teamId });
      if (code === '23505') return err({ code: 'conflict', reason: 'This name already belongs to an instance' });
      throw error;
    }
    return ok(instance);
  }

  async getMarketplaceInstall(teamId: string, name: string) {
    const row = (await this.pool.query(
      `SELECT * FROM ${this.q('instances')} WHERE team_id = $1 AND name = $2 AND marketplace_receipt IS NOT NULL`,
      [teamId, name],
    )).rows[0] as Row | undefined;
    if (!row) return undefined;
    const instance = this.asInstance(row);
    if (!instance.ok) throw new Error('The stored marketplace instance is invalid');
    return { instance: instance.value, receipt: MarketplaceAcquisitionReceiptSchema.parse(row.marketplace_receipt) };
  }

  async getMarketplaceReleasePin(instanceId: string, environment: MarketplaceReleasePin['environment']) {
    return this.readMarketplaceReleasePin(this.pool, instanceId, environment);
  }

  async listMarketplaceRecoveryCheckpoints(instanceId: string): Promise<MarketplaceRecoveryCheckpoint[]> {
    const { rows } = await this.pool.query<{ checkpoint: unknown }>(
      `SELECT checkpoint FROM ${this.q('marketplace_recovery_checkpoints')}
       WHERE instance_id = $1 ORDER BY recorded_at DESC, id DESC LIMIT 20`, [instanceId]);
    return rows.map(({ checkpoint }) => MarketplaceRecoveryCheckpointSchema.parse(checkpoint));
  }

  async getMarketplaceRecoveryCheckpoint(instanceId: string, checkpointId: string): Promise<MarketplaceRecoveryCheckpoint | undefined> {
    if (!z.uuid().safeParse(checkpointId).success) return;
    const { rows } = await this.pool.query<{ checkpoint: unknown }>(
      `SELECT checkpoint FROM ${this.q('marketplace_recovery_checkpoints')} WHERE instance_id = $1 AND id = $2`, [instanceId, checkpointId]);
    return rows[0] && MarketplaceRecoveryCheckpointSchema.parse(rows[0].checkpoint);
  }

  async latestStagingMarketplaceRecovery(instanceId: string): Promise<MarketplaceReleaseUpdateRecord | undefined> {
    const { rows } = await this.pool.query<{ record: unknown }>(
      `SELECT record FROM ${this.q('marketplace_release_updates')} WHERE instance_id = $1 AND environment = 'staging'
       AND record -> 'operation' ? 'restoreVolumeInstanceId'
       ORDER BY record -> 'operation' ->> 'requestedAt' DESC, id DESC LIMIT 1`, [instanceId]);
    return rows[0] && MarketplaceReleaseUpdateRecordSchema.parse(rows[0].record);
  }

  async recordMarketplaceRecoveryCheckpoint(instanceId: string, checkpoint: MarketplaceRecoveryCheckpoint): Promise<StoreResult<MarketplaceRecoveryCheckpoint>> {
    const parsed = MarketplaceRecoveryCheckpointSchema.parse(checkpoint);
    const { rows } = await this.pool.query<{ checkpoint: unknown }>(
      `INSERT INTO ${this.q('marketplace_recovery_checkpoints')} (id, instance_id, backup_id, recorded_at, checkpoint)
       SELECT $2::uuid, instance.id, $3, $4::timestamptz, $5::jsonb
       FROM ${this.q('instances')} instance JOIN ${this.q('marketplace_release_pins')} pin ON pin.instance_id = instance.id
       WHERE instance.id = $1 AND instance.state = 'live' AND pin.environment = 'staging' AND pin.evidence = $6::jsonb
       ON CONFLICT (instance_id, backup_id) DO NOTHING RETURNING checkpoint`,
      [instanceId, parsed.id, parsed.backup.id, parsed.recordedAt, JSON.stringify(parsed), JSON.stringify(parsed.pin)]);
    if (rows[0]) return ok(MarketplaceRecoveryCheckpointSchema.parse(rows[0].checkpoint));
    const saved = await this.pool.query<{ checkpoint: unknown }>(
      `SELECT checkpoint FROM ${this.q('marketplace_recovery_checkpoints')} WHERE instance_id = $1 AND backup_id = $2`,
      [instanceId, parsed.backup.id]);
    if (saved.rows[0]) {
      const existing = MarketplaceRecoveryCheckpointSchema.parse(saved.rows[0].checkpoint);
      return sameRecoverySelection(existing, parsed) ? ok(existing) : err({ code: 'conflict', reason: 'This backup already has a different checkpoint.' });
    }
    return err({ code: 'conflict', reason: 'The verified staging pin changed. Refresh recovery checkpoints.' });
  }

  private async readMarketplaceReleasePin(client: Pool | PoolClient, instanceId: string, environment: MarketplaceReleasePin['environment']) {
    const { rows } = await client.query(
      `SELECT evidence FROM ${this.q('marketplace_release_pins')} WHERE instance_id = $1 AND environment = $2`, [instanceId, environment]);
    return rows[0] && MarketplaceReleasePinSchema.parse(rows[0].evidence);
  }

  async getMarketplaceReleaseUpdate(instanceId: string, operationId: string) {
    if (!z.uuid().safeParse(operationId).success) return;
    return this.readMarketplaceReleaseUpdate(this.pool, instanceId, 'id', operationId);
  }

  async latestStagingMarketplaceReleaseUpdate(instanceId: string): Promise<MarketplaceReleaseUpdateRecord | undefined> {
    const { rows } = await this.pool.query<{ record: unknown }>(
      `SELECT record FROM ${this.q('marketplace_release_updates')} WHERE instance_id = $1 AND environment = 'staging'
       AND (record -> 'operation' ->> 'action' = 'stage'
         OR (record -> 'operation' ->> 'action' = 'restore' AND NOT (record -> 'operation' ? 'checkpointId')))
       ORDER BY record -> 'operation' ->> 'requestedAt' DESC, id DESC LIMIT 1`, [instanceId]);
    return rows[0] && MarketplaceReleaseUpdateRecordSchema.parse(rows[0].record);
  }

  async findMarketplaceReleaseUpdate(instanceId: string, idempotencyKey: string) {
    if (!z.uuid().safeParse(idempotencyKey).success) return;
    return this.readMarketplaceReleaseUpdate(this.pool, instanceId, 'idempotency_key', idempotencyKey);
  }

  async latestProductionMarketplacePromotion(instanceId: string): Promise<MarketplaceReleaseUpdateRecord | undefined> {
    const { rows } = await this.pool.query<{ record: unknown }>(
      `SELECT record FROM ${this.q('marketplace_release_updates')} WHERE instance_id = $1 AND environment = 'production'
       AND record -> 'operation' ->> 'action' = 'promote'
       ORDER BY record -> 'operation' ->> 'requestedAt' DESC, id DESC LIMIT 1`, [instanceId]);
    return rows[0] && MarketplaceReleaseUpdateRecordSchema.parse(rows[0].record);
  }

  withMarketplaceReleaseExecution<T>(instanceId: string, execute: () => Promise<T>): Promise<T | undefined> {
    return this.withExecution('marketplace-release/' + instanceId, execute);
  }

  async getDevelopmentSubscription(teamId: string, projectId: string) {
    const rows = await this.pool.query(
      `SELECT record FROM ${this.q('development_subscriptions')} WHERE team_id = $1 AND project_id = $2 ORDER BY created_at DESC, id DESC LIMIT 1`,
      [teamId, projectId]);
    return rows.rows[0] && DevelopmentSubscriptionSchema.parse(rows.rows[0].record);
  }

  async findDevelopmentSubscription(id: string, scope: string) {
    const rows = await this.pool.query(`SELECT record FROM ${this.q('development_subscriptions')} WHERE id = $1 AND scope = $2`, [id, scope]);
    return rows.rows[0] && DevelopmentSubscriptionSchema.parse(rows.rows[0].record);
  }

  async recordDevelopmentSubscription(input: DevelopmentSubscription) {
    const record = DevelopmentSubscriptionSchema.parse(input);
    const result = await this.pool.query(
      `INSERT INTO ${this.q('development_subscriptions')} AS existing (id, team_id, project_id, scope, created_at, status, record)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, record = EXCLUDED.record
       WHERE (existing.team_id, existing.project_id, existing.scope, existing.created_at)
         = (EXCLUDED.team_id, EXCLUDED.project_id, EXCLUDED.scope, EXCLUDED.created_at)`,
      [record.id, record.teamId, record.projectId, record.scope, record.createdAt, record.status, JSON.stringify(record)]);
    if (result.rowCount !== 1) throw new Error('Development subscription coordinates changed.');
  }

  async rememberDevelopmentPrice(scope: string, projectId: string, input: DevelopmentPrice) {
    const price = DevelopmentPriceSchema.parse(input);
    const result = await this.pool.query(
      `INSERT INTO ${this.q('development_prices')} (scope, project_id, stripe_price_id, plan_id, record)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [scope, projectId, price.stripePriceId, price.plan.id, JSON.stringify(price)]);
    if (result.rowCount === 1) return true;
    return isDeepStrictEqual(await this.getDevelopmentPrice(scope, projectId, price.stripePriceId), price);
  }

  async getDevelopmentPrice(scope: string, projectId: string, stripePriceId: string) {
    const rows = await this.pool.query(
      `SELECT record FROM ${this.q('development_prices')} WHERE scope = $1 AND project_id = $2 AND stripe_price_id = $3`,
      [scope, projectId, stripePriceId]);
    return rows.rows[0] && DevelopmentPriceSchema.parse(rows.rows[0].record);
  }

  async recordDevelopmentPeriod(input: DevelopmentPeriod) {
    const period = DevelopmentPeriodSchema.parse(input);
    const subscription = await this.findDevelopmentSubscription(period.subscriptionId, period.scope);
    if (!subscription) throw new Error('Development period has no matching subscription.');
    await this.inTransaction(async client => {
      await this.lockProposalProject(client, subscription.projectId);
      const table = this.q('development_periods');
      const result = await client.query<{ record: DevelopmentPeriod }>(
        `INSERT INTO ${table} AS existing
           (subscription_id, scope, team_id, project_id, invoice_ref, cycle_start, payment, record)
         SELECT id, scope, team_id, project_id, $3, $4, $5, $6
         FROM ${this.q('development_subscriptions')} WHERE id = $1 AND scope = $2
         ON CONFLICT (scope, invoice_ref) DO UPDATE SET
           payment = CASE WHEN existing.payment = 'refunded' OR (existing.payment = 'paid' AND EXCLUDED.payment = 'unpaid')
             THEN existing.payment ELSE EXCLUDED.payment END,
           record = CASE WHEN existing.payment = 'refunded' OR (existing.payment = 'paid' AND EXCLUDED.payment = 'unpaid')
               OR (existing.payment = 'paid' AND EXCLUDED.payment = 'paid'
                 AND (existing.record ->> 'netPaidCredits')::integer <= (EXCLUDED.record ->> 'netPaidCredits')::integer)
             THEN existing.record
             WHEN existing.record ->> 'late' = 'true' THEN EXCLUDED.record || '{"late":true}'::jsonb
             ELSE EXCLUDED.record END
         WHERE (existing.record - 'payment' - 'netPaidCredits' - 'late') = (EXCLUDED.record - 'payment' - 'netPaidCredits' - 'late')
         RETURNING record`,
        [period.subscriptionId, period.scope, period.invoiceRef, period.cycleStart, period.payment, JSON.stringify(period)]);
      if (result.rowCount !== 1) throw new Error('The development invoice does not match the stored billing period.');
      const verified = DevelopmentPeriodSchema.parse(result.rows[0]!.record);
      if (verified.netPaidCredits !== undefined && !verified.late) {
        await this.reconcileTeamCreditRefund(client, subscription.teamId, subscription.projectId, verified);
      }
      return ok(undefined);
    });
  }

  private async reconcileTeamCreditRefund(client: PoolClient, teamId: string, projectId: string, period: DevelopmentPeriod) {
    const remaining = period.netPaidCredits ?? 0;
    const table = this.q('team_priority_periods');
    const coordinates = [projectId, teamId, period.cycleStart];
    const { rows: [ballot] } = await client.query<{ allocations: ProposalBallotInput['allocations']; funding: FundedVote[] }>(
      `SELECT allocations, paid_allocations AS funding FROM ${table}
        WHERE project_id=$1 AND team_id=$2 AND cycle_start=$3`, coordinates);
    if (!ballot) return;
    const reservations = this.q('priority_credit_support');
    const { rows } = await client.query<{ id: string; paid: number; state: string; changed: Date }>(
      `SELECT id,paid_units AS paid,state,changed_at AS changed FROM ${reservations}
        WHERE project_id=$1 AND team_id=$2 AND cycle_start=$3 AND state <> 'released' AND paid_units>0`, coordinates);
    const candidates: { id: string; kind: 'support' | 'vote'; priority: number; at: number; paid: number }[] = [
      ...rows.map(row => ({
        id: row.id, kind: 'support' as const, priority: row.state === 'reserved' ? 0 : row.state === 'converted' ? 1 : 2,
        at: row.changed.getTime(), paid: row.paid,
      })),
      ...ballot.funding.map(entry => ({
        id: entry.proposalId, kind: 'vote' as const, priority: 1, at: Date.parse(entry.at), paid: entry.units,
      })),
    ];
    let excess = candidates.reduce((sum, candidate) => sum + candidate.paid, 0) - remaining;
    if (excess <= 0) return;
    const votes = new Map(ballot.allocations.map(row => [row.proposalId, row.credits]));
    const funding = new Map(ballot.funding.map(row => [row.proposalId, row]));
    candidates.sort((a, b) => a.priority - b.priority || b.at - a.at || a.id.localeCompare(b.id) || a.kind.localeCompare(b.kind));
    for (const candidate of candidates) {
      if (excess <= 0) break;
      const reversed = Math.min(excess, candidate.paid);
      excess -= reversed;
      if (candidate.kind === 'support') {
        await client.query(`UPDATE ${reservations} SET paid_units=paid_units-$2,reversed_units=reversed_units+$2,
          revision=revision+1 WHERE id=$1`, [candidate.id, reversed]);
      } else {
        const debit = funding.get(candidate.id)!;
        funding.set(candidate.id, { ...debit, units: debit.units - reversed });
        votes.set(candidate.id, votes.get(candidate.id)! - reversed);
      }
      await client.query(`INSERT INTO ${this.q('priority_credit_refund_reversals')}
        (scope,invoice_ref,remaining_units,target_kind,target_id,reversed_units)
        VALUES ($1,$2,$3,$4,$5,$6)`,
      [period.scope, period.invoiceRef, remaining, candidate.kind, candidate.id, reversed]);
    }
    await client.query(`UPDATE ${table} SET allocations=$4,paid_allocations=$5,revision=revision+1
      WHERE project_id=$1 AND team_id=$2 AND cycle_start=$3`, [...coordinates,
      JSON.stringify(Array.from(votes, ([proposalId, credits]) => ({ proposalId, credits })).filter(row => row.credits > 0)),
      JSON.stringify(Array.from(funding.values()).filter(row => row.units > 0))]);
  }

  async getDevelopmentPeriod(teamId: string, projectId: string, cycleStart: string) {
    const rows = await this.pool.query(
      `SELECT record FROM ${this.q('development_periods')} WHERE team_id = $1 AND project_id = $2 AND cycle_start = $3`,
      [teamId, projectId, cycleStart]);
    return rows.rows[0] && DevelopmentPeriodSchema.parse(rows.rows[0].record);
  }

  async listDevelopmentPeriods(teamId: string, projectId: string, scope: string, subscriptionId: string) {
    const { rows } = await this.pool.query(`
      SELECT record FROM ${this.q('development_periods')}
      WHERE team_id=$1 AND project_id=$2 AND scope=$3 AND subscription_id=$4
      ORDER BY cycle_start DESC, invoice_ref`, [teamId, projectId, scope, subscriptionId]);
    return rows.map(({ record }) => DevelopmentPeriodSchema.parse(record));
  }

  async getDevelopmentAllocatedCredits(scope: string, invoiceRef: string) {
    const result = await this.pool.query(`SELECT
      (SELECT COALESCE(SUM(credits), 0) FROM ${this.q('development_allocations')} WHERE scope=$1 AND invoice_ref=$2) +
      (SELECT COALESCE(SUM(credits), 0) FROM ${this.q('proposal_ballots')} WHERE scope=$1 AND invoice_ref=$2) +
      (SELECT COALESCE(SUM(credits), 0) FROM ${this.q('support_credits')} WHERE scope=$1 AND invoice_ref=$2 AND NOT released) AS total`, [scope, invoiceRef]);
    return Number(result.rows[0]?.total ?? 0);
  }

  async putDevelopmentAllocation(teamId: string, projectId: string, now: string, input: DevelopmentAllocation): Promise<StoreResult<DevelopmentAllocation>> {
    const allocation = DevelopmentAllocationSchema.parse(input);
    const { cycleStart } = developmentCycle(new Date(now));
    return this.withMarketplaceBuyer(teamId, async (client) => {
      const result = await client.query(`SELECT record FROM ${this.q('development_periods')}
        WHERE team_id = $1 AND project_id = $2 AND cycle_start = $3 AND payment = 'paid' FOR UPDATE`, [teamId, projectId, cycleStart]);
      const row = result.rows[0];
      if (!row) return err({ code: 'conflict', reason: 'This cycle has no paid credit budget.' });
      const period = DevelopmentPeriodSchema.parse(row.record);
      if (period.price.unitQuantity !== undefined) return err({ code: 'conflict', reason: 'Use the team priority credit balance for this invoice.' });
      const ledger = this.q('development_allocations');
      const coordinates = [period.scope, period.invoiceRef, allocation.id];
      const existing = await client.query(`SELECT credits, state FROM ${ledger} WHERE scope = $1 AND invoice_ref = $2 AND id = $3`, coordinates);
      const previous = existing.rows[0];
      if (previous?.state === 'recorded' && (previous.credits !== allocation.credits || allocation.state !== 'recorded')) {
        return err({ code: 'conflict', reason: 'A recorded allocation cannot be changed.' });
      }
      const totals = await client.query(`SELECT
        (SELECT COALESCE(SUM(credits), 0) FROM ${ledger} WHERE scope=$1 AND invoice_ref=$2 AND id <> $3) +
        (SELECT COALESCE(SUM(credits), 0) FROM ${this.q('proposal_ballots')} WHERE scope=$1 AND invoice_ref=$2) +
        (SELECT COALESCE(SUM(credits), 0) FROM ${this.q('support_credits')} WHERE scope=$1 AND invoice_ref=$2 AND NOT released) AS total`, coordinates);
      if (Number(totals.rows[0]?.total ?? 0) + allocation.credits > period.price.plan.monthlyCredits) {
        return err({ code: 'conflict', reason: 'This cycle has insufficient credits.' });
      }
      await client.query(`INSERT INTO ${ledger} (scope, invoice_ref, id, credits, state) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (scope, invoice_ref, id) DO UPDATE SET credits = EXCLUDED.credits, state = EXCLUDED.state`,
      [...coordinates, allocation.credits, allocation.state]);
      return ok(allocation);
    });
  }

  async getContributorRecognition(teamId: string, projectId: string) {
    const { rows: [row] } = await this.pool.query<{ profile: ContributorRecognitionProfile }>(
      `SELECT profile FROM ${this.q('contributor_recognition')} WHERE project_id=$1 AND team_id=$2`, [projectId, teamId]);
    return row?.profile;
  }

  async saveContributorRecognition(scope: ContributorRecognitionScope, update: ContributorRecognitionUpdate): Promise<ContributorRecognitionResult> {
    const { projectId, teamId, personId } = scope;
    const saved = await this.withMarketplaceBuyer<ContributorRecognitionResult>(teamId, async client => {
      const member = await client.query(`SELECT 1 FROM ${this.q('team_members')}
        WHERE team_id=$1 AND person_id=$2 AND role='owner' FOR SHARE`, [teamId, personId]);
      if (!member.rowCount) return ok({ status: 404 });
      const request = this.q('contributor_recognition_requests');
      const target = this.q('contributor_recognition');
      const input = { profile: update.profile ?? null };
      const { rows: [prior] } = await client.query<{ input: typeof input }>(
        `SELECT input FROM ${request} WHERE project_id=$1 AND team_id=$2 AND person_id=$3 AND request_key=$4`,
        [projectId, teamId, personId, update.key]);
      if (prior) return ok({ status: isDeepStrictEqual(prior.input, input) ? 200 : 409 });
      if (update.profile) {
        await client.query(`INSERT INTO ${target} (project_id,team_id,profile) VALUES ($1,$2,$3)
          ON CONFLICT (project_id,team_id) DO UPDATE SET profile=EXCLUDED.profile`, [projectId, teamId, update.profile]);
      } else {
        await client.query(`DELETE FROM ${target} WHERE project_id=$1 AND team_id=$2`, [projectId, teamId]);
      }
      await client.query(`INSERT INTO ${request} (project_id,team_id,person_id,request_key,input)
        VALUES ($1,$2,$3,$4,$5)`, [projectId, teamId, personId, update.key, input]);
      return ok({ status: 200 });
    });
    return saved.ok ? saved.value : { status: 404 };
  }

  async listContributorRecognition(projectId: string, startsAt: string, asOf: string) {
    const { rows } = await this.pool.query<Omit<ContributorRecognition, 'paidUnits'> & { paidUnits: string }>(`
      SELECT c.team_id AS id, c.profile, sum(coalesce(
        (p.record->>'netPaidCredits')::integer, (p.record#>>'{price,plan,monthlyCredits}')::integer)) AS "paidUnits"
      FROM ${this.q('contributor_recognition')} c JOIN ${this.q('development_periods')} p USING (project_id,team_id)
      WHERE c.project_id=$1 AND p.cycle_start >= $2 AND p.cycle_start <= $3 AND p.payment='paid'
      GROUP BY c.team_id, c.profile`, [projectId, startsAt, asOf]);
    return rows.map(row => ({ ...row, paidUnits: Number(row.paidUnits) }));
  }

  async getDevelopmentContributor(teamId: string, projectId: string) {
    const rows = await this.pool.query(`SELECT profile FROM ${this.q('development_contributors')} WHERE team_id = $1 AND project_id = $2`, [teamId, projectId]);
    return rows.rows[0] && DevelopmentContributorProfileSchema.parse(rows.rows[0].profile);
  }

  async setDevelopmentContributor(teamId: string, projectId: string, profile: DevelopmentContributorProfile | undefined) {
    if (!profile) {
      await this.pool.query(`DELETE FROM ${this.q('development_contributors')} WHERE team_id = $1 AND project_id = $2`, [teamId, projectId]);
      return;
    }
    await this.pool.query(
      `INSERT INTO ${this.q('development_contributors')} (team_id, project_id, profile) VALUES ($1,$2,$3)
       ON CONFLICT (team_id, project_id) DO UPDATE SET profile = EXCLUDED.profile`,
      [teamId, projectId, JSON.stringify(DevelopmentContributorProfileSchema.parse(profile))]);
  }

  async listDevelopmentContributorCapacity(projectId: string, cycleStart: string) {
    const result = await this.pool.query(
      `SELECT p.team_id, p.record, t.name, c.profile FROM ${this.q('development_periods')} p
       JOIN ${this.q('development_contributors')} c USING (team_id, project_id)
       JOIN ${this.q('teams')} t ON t.id = p.team_id
       WHERE p.project_id = $1 AND p.cycle_start = $2 AND p.payment = 'paid'`,
      [projectId, cycleStart]);
    return result.rows.map((row) => ({ teamId: String(row.team_id), name: String(row.name),
      credits: DevelopmentPeriodSchema.parse(row.record).price.plan.monthlyCredits,
      profile: DevelopmentContributorProfileSchema.parse(row.profile) }));
  }

  withMarketplacePaymentExecution<T>(orderId: string, execute: () => Promise<T>): Promise<T | undefined> {
    return this.withExecution('marketplace-payment/' + orderId, execute);
  }

  private async withExecution<T>(key: string, execute: () => Promise<T>): Promise<T | undefined> {
    const client = await this.releaseExecutionPool.connect();
    let discard = false;
    try {
      await client.query('BEGIN');
      const lock = await client.query<{ acquired: boolean }>(
        'SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS acquired',
        [this.schema + '/' + key]);
      return lock.rows[0]?.acquired ? await execute() : undefined;
    } finally {
      try { await client.query('ROLLBACK'); }
      catch { discard = true; }
      client.release(discard);
    }
  }

  private async readMarketplaceReleaseUpdate(client: Pool | PoolClient, instanceId: string, key: 'id' | 'idempotency_key', value: string) {
    const { rows } = await client.query(
      `SELECT record FROM ${this.q('marketplace_release_updates')} WHERE instance_id = $1 AND ${key} = $2`, [instanceId, value]);
    return rows[0] && MarketplaceReleaseUpdateRecordSchema.parse(rows[0].record);
  }

  async findRetainedMarketplaceRelease(instanceId: string, release: MarketplacePlatformAcquisitionInput) {
    const { rows } = await this.pool.query(
      `SELECT record FROM ${this.q('marketplace_release_updates')}
       WHERE instance_id = $1 AND record -> 'operation' ->> 'state' = 'verified'
         AND record -> 'operation' -> 'release' = $2::jsonb ORDER BY id LIMIT 1`,
      [instanceId, JSON.stringify(release)]);
    return rows[0] && MarketplaceReleaseUpdateRecordSchema.parse(rows[0].record).candidate;
  }

  private async withMarketplaceReleaseLock(instanceId: string,
    write: (client: PoolClient) => Promise<StoreResult<MarketplaceReleaseUpdateRecord>>): Promise<StoreResult<MarketplaceReleaseUpdateRecord>> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const instance = await client.query(
        `SELECT id FROM ${this.q('instances')} WHERE id = $1 AND marketplace_receipt -> 'release' ? 'bundle' FOR UPDATE`,
        [instanceId]);
      const result = instance.rowCount
        ? await write(client)
        : err({ code: 'not-found', what: 'marketplace instance', id: instanceId });
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async recordMarketplaceReleaseUpdate(record: MarketplaceReleaseUpdateRecord): Promise<StoreResult<MarketplaceReleaseUpdateRecord>> {
    const parsed = MarketplaceReleaseUpdateRecordSchema.parse(record);
    const { operation, idempotencyKey, requestHash, previous } = parsed;
    const { id, instanceId, environment } = operation;
    return this.withMarketplaceReleaseLock(instanceId, async (client) => {
      const replay = await this.readMarketplaceReleaseUpdate(client, instanceId, 'idempotency_key', idempotencyKey);
      if (replay) return replay.requestHash === requestHash ? ok(replay) : err({ code: 'conflict', reason: 'This idempotency key is already in use.' });
      const active = await this.readMarketplaceReleasePin(client, instanceId, environment);
      const reason = releaseUpdateConflict(parsed, active);
      if (reason) return err({ code: 'conflict', reason });
      const inserted = await client.query(
        `INSERT INTO ${this.q('marketplace_release_updates')} (id, instance_id, environment, idempotency_key, record)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [id, instanceId, environment, idempotencyKey, JSON.stringify(parsed)]);
      if (!inserted.rowCount) return err({ code: 'conflict', reason: 'Finish the recorded release operation for this environment before starting another.' });
      if (!active) await this.writeMarketplaceReleasePin(client, instanceId, previous);
      await this.appendAuditRecord(client, { actorKind: 'user', actorRef: operation.requestedBy, action: 'marketplace.release-update.recorded',
        target: instanceId, detail: { operationId: id, action: operation.action, environment } });
      return ok(parsed);
    });
  }

  private async writeMarketplaceReleasePin(client: PoolClient, instanceId: string, evidence: MarketplaceReleasePin) {
    await client.query(`INSERT INTO ${this.q('marketplace_release_pins')} (instance_id, environment, evidence)
       VALUES ($1, $2, $3) ON CONFLICT (instance_id, environment) DO UPDATE SET evidence = excluded.evidence`,
    [instanceId, evidence.environment, JSON.stringify(evidence)]);
  }

  async verifyMarketplaceReleaseUpdate(instanceId: string, operationId: string, evidence: MarketplaceReleasePin): Promise<StoreResult<MarketplaceReleaseUpdateRecord>> {
    const pin = MarketplaceReleasePinSchema.parse(evidence);
    return this.withMarketplaceReleaseLock(instanceId, async (client) => {
      const prior = z.uuid().safeParse(operationId).success && await this.readMarketplaceReleaseUpdate(client, instanceId, 'id', operationId);
      if (!prior) return err({ code: 'not-found', what: 'release operation', id: operationId });
      if (prior.operation.state === 'verified') return ok(prior);
      if (prior.operation.cancelledAt) return err({ code: 'conflict', reason: 'The release operation was cancelled.' });
      if (!releaseEvidenceMatches(prior, pin)) return err({ code: 'conflict', reason: 'Deployment evidence does not match the recorded release.' });
      const verified = { ...prior, operation: { ...prior.operation, state: 'verified' as const, evidence: pin } };
      await this.writeMarketplaceReleasePin(client, instanceId, pin);
      await client.query(`UPDATE ${this.q('marketplace_release_updates')} SET record = $3 WHERE instance_id = $1 AND id = $2`,
        [instanceId, operationId, JSON.stringify(verified)]);
      return ok(verified);
    });
  }

  async cancelMarketplacePromotion(instanceId: string, operationId: string): Promise<StoreResult<MarketplaceReleaseUpdateRecord>> {
    return this.withMarketplaceReleaseLock(instanceId, async (client) => {
      const prior = z.uuid().safeParse(operationId).success && await this.readMarketplaceReleaseUpdate(client, instanceId, 'id', operationId);
      if (!prior || prior.operation.action !== 'promote') return err({ code: 'not-found', what: 'promotion', id: operationId });
      if (prior.operation.state === 'verified') return err({ code: 'conflict', reason: 'The promotion already deployed.' });
      if (prior.operation.cancelledAt) return ok(prior);
      const cancelled = { ...prior, operation: { ...prior.operation, cancelledAt: new Date().toISOString() } };
      await client.query(`UPDATE ${this.q('marketplace_release_updates')} SET record = $3 WHERE instance_id = $1 AND id = $2`,
        [instanceId, operationId, JSON.stringify(cancelled)]);
      return ok(cancelled);
    });
  }

  async recordHostedStarter(input: NewHostedStarter): Promise<StoreResult<Instance>> {
    const client = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      // All registrations for one team take the same lock. The project uniqueness constraint handles peer teams.
      const team = await client.query(`SELECT id FROM ${this.q('teams')} WHERE id = $1 FOR UPDATE`, [input.teamId]);
      if (!team.rowCount) return err({ code: 'not-found', what: 'team', id: input.teamId });
      const existing = (await client.query(`SELECT * FROM ${this.q('instances')} WHERE team_id = $1 AND name = $2 FOR UPDATE`, [input.teamId, input.name])).rows[0] as Row | undefined;
      const instanceId = existing ? String(existing.id) : newId('inst');
      const current = existing
        ? (await client.query(`SELECT * FROM ${this.q('hosted_starters')} WHERE instance_id = $1`, [instanceId])).rows[0] as Row | undefined
        : undefined;
      if (input.state !== 'live' && !current) return err({ code: 'not-found', what: 'hosted starter', id: input.name });
      const replacement = input.state === 'live' && current?.state === 'removed';
      if (existing && (!current || (!replacement && current.project_id !== input.projectId) || existing.template !== input.template ||
          (!replacement && existing.template_commit !== input.templateRef.commitSha) || existing.template_repo !== input.templateRef.repo)) {
        return err({ code: 'conflict', reason: 'This name already belongs to a different instance' });
      }
      if (existing && current && Date.parse(iso(current.observed_at)) >= Date.parse(input.observedAt)) {
        return this.asInstance(existing);
      }

      const now = new Date().toISOString();
      const otherEnvironments = (await client.query(
        `SELECT environment, state, updated_at FROM ${this.q('instance_environments')} WHERE instance_id = $1 AND environment <> 'staging'`,
        [instanceId],
      )).rows.map((row) => InstanceEnvironmentStateSchema.parse({
        instanceId, environment: row.environment, state: row.state, updatedAt: iso(row.updated_at),
      }));
      const state = rollupState([...otherEnvironments, { instanceId, environment: 'staging', state: input.state, updatedAt: input.observedAt }]);
      const instance = admit(InstanceSchema, {
        id: instanceId, teamId: input.teamId, name: input.name, template: input.template, templateRef: input.templateRef,
        state, provider: 'railway', createdAt: existing ? iso(existing.created_at) : now, updatedAt: now,
      }, 'instance');
      if (!instance.accepted) return err({ code: 'conflict', reason: instance.reason });
      const observation = admit(HostedStarterSchema, {
        instanceId, projectId: input.projectId, state: input.state, observedAt: input.observedAt,
        deploymentId: input.state === 'live' ? input.deploymentId : current?.deployment_id,
        origin: input.state === 'live' ? input.origin : current?.origin ?? undefined,
      }, 'hosted starter');
      if (!observation.accepted) return err({ code: 'conflict', reason: observation.reason });
      if (existing) {
        await client.query(
          `UPDATE ${this.q('instances')} SET state = $2, updated_at = $3, template_commit = $4 WHERE id = $1`,
          [instanceId, state, now, input.templateRef.commitSha],
        );
      } else {
        await client.query(
          `INSERT INTO ${this.q('instances')} (id, team_id, name, template, template_repo, template_commit, state, provider, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'railway',$8,$8)`,
          [instanceId, input.teamId, input.name, input.template, input.templateRef.repo, input.templateRef.commitSha, state, now],
        );
      }
      await client.query(
        `INSERT INTO ${this.q('hosted_starters')} (instance_id, project_id, deployment_id, origin, state, observed_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (instance_id) DO UPDATE SET project_id = EXCLUDED.project_id, deployment_id = EXCLUDED.deployment_id,
           origin = EXCLUDED.origin, state = EXCLUDED.state, observed_at = EXCLUDED.observed_at`,
        [instanceId, input.projectId, observation.value.deploymentId, observation.value.origin ?? null, input.state, input.observedAt],
      );
      await client.query(
        `INSERT INTO ${this.q('instance_environments')} (instance_id, environment, state, updated_at)
         VALUES ($1,'staging',$2,$3)
         ON CONFLICT (instance_id, environment) DO UPDATE SET state = EXCLUDED.state, updated_at = EXCLUDED.updated_at`,
        [instanceId, input.state, input.observedAt],
      );
      const audit = await this.appendAuditRecord(client, {
        actorKind: 'controller', actorRef: 'private-launch-worker', action: input.state === 'live' ? 'hosting.verified' : `hosting.${input.state}`,
        target: instanceId, at: input.observedAt, detail: { environment: 'staging', deploymentId: observation.value.deploymentId },
      });
      if (!audit.ok) return audit;
      await client.query('COMMIT');
      committed = true;
      return ok(instance.value);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') return err({ code: 'conflict', reason: 'An instance already manages this project or name' });
      throw error;
    } finally {
      try { if (!committed) await client.query('ROLLBACK'); }
      finally { client.release(); }
    }
  }

  async getHostedStarter(instanceId: string): Promise<StoreResult<HostedStarter>> {
    const row = (await this.pool.query(`SELECT * FROM ${this.q('hosted_starters')} WHERE instance_id = $1`, [instanceId])).rows[0] as Row | undefined;
    if (!row) return err({ code: 'not-found', what: 'hosted starter', id: instanceId });
    const parsed = admit(HostedStarterSchema, {
      instanceId, projectId: row.project_id, deploymentId: row.deployment_id, origin: row.origin ?? undefined, state: row.state, observedAt: iso(row.observed_at),
    }, 'hosted starter row');
    return parsed.accepted ? ok(parsed.value) : err({ code: 'conflict', reason: parsed.reason });
  }

  async recordHostedAppCheck(input: Parameters<Store['recordHostedAppCheck']>[0]): Promise<void> {
    const client = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      // Use the same lock order as starter registration when a restore overlaps a health check.
      await client.query(`SELECT id FROM ${this.q('instances')} WHERE id = $1 FOR UPDATE`, [input.instanceId]);
      const [hosting] = (await client.query(`SELECT deployment_id, state FROM ${this.q('hosted_starters')} WHERE instance_id = $1`, [input.instanceId])).rows;
      if (hosting?.state !== 'live' || hosting.deployment_id !== input.deploymentId) return;
      const [row] = (await client.query(`SELECT * FROM ${this.q('hosted_app_checks')} WHERE instance_id = $1`, [input.instanceId])).rows;
      const next = nextAppCheck(this.asHostedAppCheck(row), input);
      if (!next) return;
      const { check, changed } = next;
      await client.query(
        `INSERT INTO ${this.q('hosted_app_checks')} (instance_id, deployment_id, state, failures, checked_at)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (instance_id) DO UPDATE SET deployment_id = EXCLUDED.deployment_id,
           state = EXCLUDED.state, failures = EXCLUDED.failures, checked_at = EXCLUDED.checked_at`,
        [check.instanceId, check.deploymentId, check.state, check.failures, check.checkedAt],
      );
      if (changed) {
        const audit = await this.appendAuditRecord(client, {
          actorKind: 'controller', actorRef: 'private-app-check', action: `availability.${changed}`,
          target: input.instanceId, at: check.checkedAt, detail: { environment: 'staging' },
        });
        if (!audit.ok) throw new Error('Could not record the verified app availability transition');
      }
      await client.query('COMMIT');
      committed = true;
    } finally {
      try { if (!committed) await client.query('ROLLBACK'); }
      finally { client.release(); }
    }
  }

  async getHostedAppCheck(instanceId: string): Promise<HostedAppCheck | undefined> {
    const [row] = (await this.pool.query(`SELECT * FROM ${this.q('hosted_app_checks')} WHERE instance_id = $1`, [instanceId])).rows;
    return this.asHostedAppCheck(row);
  }

  private asHostedAppCheck(row: Row | undefined): HostedAppCheck | undefined {
    if (!row || (row.state !== 'checking' && row.state !== 'up' && row.state !== 'down')) return;
    return {
      instanceId: String(row.instance_id), deploymentId: String(row.deployment_id), state: row.state,
      failures: Number(row.failures), checkedAt: iso(row.checked_at),
    };
  }

  async getInstance(id: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('instances')} WHERE id = $1`, [id])).rows as Row[];
    const row = rows[0];
    return row ? this.asInstance(row) : err({ code: 'not-found', what: 'instance', id });
  }

  async listInstances(teamId?: string) {
    const sql = teamId ? `SELECT * FROM ${this.q('instances')} WHERE team_id = $1 ORDER BY created_at ASC` : `SELECT * FROM ${this.q('instances')} ORDER BY created_at ASC`;
    const rows = (await this.pool.query(sql, teamId ? [teamId] : [])).rows as Row[];
    return values(rows.map((r) => this.asInstance(r)));
  }

  private asInstance(row: Row): StoreResult<Instance> {
    const admitted = admit(InstanceSchema, {
      id: row.id, teamId: row.team_id, name: row.name, template: row.template,
      ...(row.template_repo === null || row.template_commit === null ? {} : { templateRef: { repo: String(row.template_repo), commitSha: String(row.template_commit) } }),
      state: row.state, provider: row.provider,
      ...(row.desired_plan_hash === null ? {} : { desiredPlanHash: String(row.desired_plan_hash) }),
      ...(row.last_applied_plan_hash === null ? {} : { lastAppliedPlanHash: String(row.last_applied_plan_hash) }),
      createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
    }, 'instance row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }

  async updateInstanceState(id: string, state: Instance['state'], patch: { desiredPlanHash?: string; lastAppliedPlanHash?: string } = {}) {
    const rows = (await this.pool.query(
      `UPDATE ${this.q('instances')}
         SET state = $2, updated_at = now(),
             desired_plan_hash = COALESCE($3, desired_plan_hash),
             last_applied_plan_hash = COALESCE($4, last_applied_plan_hash)
       WHERE id = $1 RETURNING *`,
      [id, state, patch.desiredPlanHash ?? null, patch.lastAppliedPlanHash ?? null])).rows as Row[];
    const row = rows[0];
    return row ? this.asInstance(row) : err({ code: 'not-found', what: 'instance', id });
  }

  async listAppEnvironments(teamId: string, appId: string) {
    if (!z.uuid().safeParse(appId).success) return [];
    const { rows } = await this.pool.query(
      `SELECT e.document FROM ${this.q('app_environments')} e JOIN ${this.q('app_drafts')} a ON a.id = e.app_id
         WHERE a.team_id = $1 AND a.id = $2 ORDER BY e.name`, [teamId, appId]);
    return rows.map(({ document }) => AppEnvironmentDraftSchema.parse(document));
  }

  reserveAppDeployment(...args: Parameters<AppDeployments['reserveAppDeployment']>) { return this.appDeployments.reserveAppDeployment(...args); }
  readAppDeployment(id: string) { return this.appDeployments.readAppDeployment(id); }
  latestAppDeployment(...args: Parameters<AppDeployments['latestAppDeployment']>) { return this.appDeployments.latestAppDeployment(...args); }
  reserveAppBuild(...args: Parameters<AppBuilds['reserveAppBuild']>) { return this.appBuilds.reserveAppBuild(...args); }
  readAppBuild(id: string) { return this.appBuilds.readAppBuild(id); }
  findVerifiedAppBuild(...args: Parameters<AppBuilds['findVerifiedAppBuild']>) { return this.appBuilds.findVerifiedAppBuild(...args); }
  pendingAppBuilds(...args: Parameters<AppBuilds['pendingAppBuilds']>) { return this.appBuilds.pendingAppBuilds(...args); }
  writeAppBuild(...args: Parameters<AppBuilds['writeAppBuild']>) { return this.appBuilds.writeAppBuild(...args); }
  readAppDeploymentEvidence(...args: Parameters<AppDeployments['readAppDeploymentEvidence']>) {
    return this.appDeployments.readAppDeploymentEvidence(...args);
  }
  pendingAppDeployments(teamId: string) { return this.appDeployments.pendingAppDeployments(teamId); }
  writeAppDeployment(...args: Parameters<AppDeployments['writeAppDeployment']>) { return this.appDeployments.writeAppDeployment(...args); }
  withAppDeploymentExecution<T>(appId: string, execute: () => Promise<T>): Promise<T | undefined> {
    return this.withExecution('app-deployment/' + appId, execute);
  }

  hasAppRemovalFence(appId: string, environment?: string) { return this.appDeployments.hasAppRemovalFence(appId, environment); }

  async hasAppRemovalDependants(appId: string, environment: string) {
    const { rows } = await this.pool.query<{ attached: boolean }>(`SELECT EXISTS (
      SELECT 1 FROM ${this.q('capability_bindings')} WHERE provider_instance_id = $1
    ) OR EXISTS (
      SELECT 1 FROM ${this.q('identity_client_reservations')} WHERE consumer_instance_id = $1 AND environment = $2
    ) AS attached`, [appId, environment]);
    return rows[0]?.attached === true || await this.serviceRequests.hasPlacement(appId, environment);
  }

  private async saveAppEnvironment(input: AppEnvironmentCreate | AppEnvironmentWrite): Promise<AppEnvironmentWriteResult> {
    let draft = AppEnvironmentDraftSchema.parse(input.draft);
    const { teamId, appId, name, mappings } = draft;
    const updating = 'previousRevision' in input;
    const edit = updating ? 'map' : 'create';
    const client = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const { rows: [scope] } = await client.query<{ role: string; digest: string }>(
        `SELECT m.role, COALESCE(a.document -> 'compose' ->> 'digest',
             a.document -> 'acquisition' ->> 'recipeDigest') AS digest FROM ${this.q('app_drafts')} a
           JOIN ${this.q('team_members')} m ON m.team_id = a.team_id
           WHERE a.id = $1 AND a.team_id = $2 AND m.person_id = $3 FOR UPDATE OF a, m`,
        [appId, teamId, input.actorId]);
      if (!scope) return { status: 'missing' };
      if (scope.role !== 'owner') return { status: 'forbidden' };

      const { rows: [previous] } = await client.query(
        `SELECT request_hash, document FROM ${this.q('app_environment_edits')}
           WHERE app_id = $1 AND actor_id = $2 AND edit = $3 AND request_key = $4`, [appId, input.actorId, edit, input.key]);
      if (previous) return appEnvironmentReplay({ requestHash: previous.request_hash,
        draft: AppEnvironmentDraftSchema.parse(previous.document) }, input.requestHash);
      if ((!updating || !input.change) && scope.digest !== mappings.definitionDigest) return { status: 'stale' };
      if (await this.appDeployments.hasAppRemovalFence(appId, name, client)) return { status: 'conflict' };

      if (updating) {
        const { rows: [current] } = await client.query<{ revision: string; document: unknown }>(
          `SELECT revision, document FROM ${this.q('app_environments')} WHERE app_id = $1 AND name = $2`, [appId, name]);
        if (!current) return { status: 'missing' };
        if (current.revision !== input.previousRevision) return { status: 'stale' };
        draft = mergeAppEnvironmentWrite(draft, AppEnvironmentDraftSchema.parse(current.document), input.change);
        await client.query(`UPDATE ${this.q('app_environments')}
           SET revision = $3, document = $4 WHERE app_id = $1 AND name = $2`, [appId, name, draft.revision, draft]);
      } else {
        const { rows: [capacity] } = await client.query<{ count: number; existing: boolean }>(
          `SELECT COUNT(*)::int AS count, COALESCE(BOOL_OR(name = $2), false) AS existing
             FROM ${this.q('app_environments')} WHERE app_id = $1`, [appId, name]);
        if (capacity!.existing) return { status: 'conflict' };
        if (capacity!.count >= 100) return { status: 'limit' };
        const inserted = await client.query(`INSERT INTO ${this.q('app_environments')} (app_id, name, revision, document)
           VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [appId, name, draft.revision, draft]);
        if (!inserted.rowCount) return { status: 'conflict' };
      }
      await client.query(
        `INSERT INTO ${this.q('app_environment_edits')} (app_id, name, actor_id, edit, request_key, request_hash, document)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`, [appId, name, input.actorId, edit, input.key, input.requestHash, draft]);
      await client.query('COMMIT');
      committed = true;
      return { status: 'saved', draft };
    } finally {
      try { if (!committed) await client.query('ROLLBACK'); }
      finally { client.release(); }
    }
  }

  async createAppEnvironment(input: AppEnvironmentCreate) { return this.saveAppEnvironment(input); }
  async writeAppEnvironment(input: AppEnvironmentWrite) { return this.saveAppEnvironment(input); }

  async reserveAppDraft(input: AppDraft) {
    const draft = AppDraftSchema.parse(input);
    const { rows } = await this.pool.query(
      `INSERT INTO ${this.q('app_drafts')} (id, operation_id, team_id, author_id, slug, request_digest, document)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING document`,
      [draft.id, draft.operationId, draft.teamId, draft.authorId, draft.slug, draft.requestDigest, draft],
    );
    if (rows[0]) return AppDraftSchema.parse(rows[0].document);
    const prior = await this.findAppDraftByRequest(draft.teamId, draft.authorId, draft.requestDigest);
    return prior?.inputDigest === draft.inputDigest ? prior : undefined;
  }

  async reviseAppDraft(input: AppDraft, expectedOperationId: string) {
    const draft = AppDraftSchema.parse(input);
    const prior = await this.findAppDraftByRequest(draft.teamId, draft.authorId, draft.requestDigest);
    if (prior) return prior.inputDigest === draft.inputDigest ? prior : undefined;
    const { rows } = await this.pool.query(
      `WITH selected AS (
         SELECT * FROM ${this.q('app_drafts')} WHERE id = $1 AND team_id = $2 AND operation_id = $3 AND slug = $7
           AND (document ? 'compose') = ($4::jsonb ? 'compose') FOR UPDATE
       ), archived AS (
         INSERT INTO ${this.q('app_definition_revisions')}
           (app_id, team_id, author_id, operation_id, request_digest, definition_digest, document)
         SELECT id, team_id, author_id, operation_id, request_digest,
           COALESCE(document #>> '{compose,digest}', document #>> '{acquisition,recipeDigest}'), document FROM selected
         RETURNING app_id
       )
       UPDATE ${this.q('app_drafts')} AS draft SET document = $4, operation_id = $5, author_id = $6, request_digest = $8
       FROM archived WHERE draft.id = archived.app_id RETURNING draft.document`,
      [draft.id, draft.teamId, expectedOperationId, draft, draft.operationId, draft.authorId, draft.slug, draft.requestDigest]);
    if (rows[0]) return AppDraftSchema.parse(rows[0].document);
    const replay = await this.findAppDraftByRequest(draft.teamId, draft.authorId, draft.requestDigest);
    return replay?.inputDigest === draft.inputDigest ? replay : undefined;
  }

  async findAppDefinition(teamId: string, appId: string, digest: string) {
    const current = await this.findAppDraft(teamId, { id: appId });
    if (current && appDraftDefinitionDigest(current) === digest) return current;
    if (!current) return;
    const { rows } = await this.pool.query(
      `SELECT document FROM ${this.q('app_definition_revisions')} WHERE team_id = $1 AND app_id = $2 AND definition_digest = $3 LIMIT 1`,
      [teamId, appId, digest]);
    return rows[0] && AppDraftSchema.parse(rows[0].document);
  }

  async listPublicationDrafts(teamId: string, kind: PublicationDraftRecord['kind']) {
    const { rows } = await this.pool.query<PublicationDraftRecord>(
      `SELECT team_id AS "teamId", id, kind, revision, document FROM ${this.q('spoke_publication_drafts')}
       WHERE team_id = $1 AND kind = $2 ORDER BY id`, [teamId, kind]);
    return rows;
  }

  async readPublicationDraft(teamId: string, id: string) {
    const { rows } = await this.pool.query<PublicationDraftRecord>(
      `SELECT team_id AS "teamId", id, kind, revision, document FROM ${this.q('spoke_publication_drafts')}
       WHERE team_id = $1 AND id = $2`, [teamId, id]);
    return rows[0];
  }

  async writePublicationDraft(record: PublicationDraftRecord, previousRevision?: string) {
    const table = this.q('spoke_publication_drafts');
    const values = [record.teamId, record.id, record.kind, record.revision, record.document];
    const { rows } = await this.pool.query<PublicationDraftRecord>(previousRevision === undefined
      ? `INSERT INTO ${table} (team_id, id, kind, revision, document) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT DO NOTHING RETURNING team_id AS "teamId", id, kind, revision, document`
      : `UPDATE ${table} SET revision = $4, document = $5 WHERE team_id = $1 AND id = $2 AND kind = $3 AND revision = $6
         RETURNING team_id AS "teamId", id, kind, revision, document`,
    previousRevision === undefined ? values : [...values, previousRevision]);
    return rows[0];
  }

  async listAppDrafts(teamId: string) {
    const { rows } = await this.pool.query(
      `SELECT document FROM ${this.q('app_drafts')} WHERE team_id = $1 ORDER BY slug`, [teamId]);
    return rows.map(({ document }) => AppDraftSchema.parse(document));
  }

  async findAppDraft(teamId: string, address: { id: string } | { slug: string }) {
    if ('id' in address && !z.uuid().safeParse(address.id).success) return;
    const { rows } = await ('id' in address
      ? this.pool.query(`SELECT document FROM ${this.q('app_drafts')} WHERE team_id = $1 AND id = $2`, [teamId, address.id])
      : this.pool.query(`SELECT document FROM ${this.q('app_drafts')} WHERE team_id = $1 AND slug = $2`, [teamId, address.slug]));
    return rows[0] && AppDraftSchema.parse(rows[0].document);
  }

  async findAppDraftByRequest(teamId: string, authorId: string, requestDigest: string) {
    const { rows } = await this.pool.query(
      `SELECT document FROM ${this.q('app_drafts')} WHERE team_id = $1 AND author_id = $2 AND request_digest = $3
       UNION ALL SELECT document FROM ${this.q('app_definition_revisions')} WHERE team_id = $1 AND author_id = $2 AND request_digest = $3`,
      [teamId, authorId, requestDigest]);
    return rows[0] && AppDraftSchema.parse(rows[0].document);
  }

  async findAppDraftByOperation(operationId: string) {
    if (!z.uuid().safeParse(operationId).success) return;
    const { rows } = await this.pool.query(
      `SELECT document FROM ${this.q('app_drafts')} WHERE operation_id = $1
       UNION ALL SELECT document FROM ${this.q('app_definition_revisions')} WHERE operation_id = $1`, [operationId]);
    return rows[0] && AppDraftSchema.parse(rows[0].document);
  }

  async putRepoConnection(conn: RepoConnection) {
    const admitted = admit(RepoConnectionSchema, conn, 'repo connection');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const c = admitted.value;
    try {
      await this.pool.query(
        `INSERT INTO ${this.q('repo_connections')} (instance_id, repo, default_branch, action_ref, installed_at)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (instance_id) DO UPDATE SET repo = EXCLUDED.repo, default_branch = EXCLUDED.default_branch,
                                                action_ref = EXCLUDED.action_ref, installed_at = EXCLUDED.installed_at`,
        [c.instanceId, c.repo, c.defaultBranch, c.actionRef, c.installedAt]);
    } catch (error) {
      if ((error as { code?: string }).code === '23503') return err({ code: 'not-found', what: 'instance', id: c.instanceId });
      throw error;
    }
    return ok(c);
  }

  async getRepoConnection(instanceId: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('repo_connections')} WHERE instance_id = $1`, [instanceId])).rows as Row[];
    const row = rows[0];
    if (!row) return err({ code: 'not-found', what: 'repo connection', id: instanceId });
    const admitted = admit(RepoConnectionSchema, { instanceId: row.instance_id, repo: row.repo, defaultBranch: row.default_branch, actionRef: String(row.action_ref).trim(), installedAt: iso(row.installed_at) }, 'repo connection row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }

  async putProviderConnection(conn: ProviderConnection) {
    const admitted = admit(ProviderConnectionSchema, conn, 'provider connection');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const c = admitted.value;
    try {
      await this.pool.query(
        `INSERT INTO ${this.q('provider_connections')} (instance_id, tier, workspace_hint, project_external_id, secrets, connected_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6)
         ON CONFLICT (instance_id) DO UPDATE SET tier = EXCLUDED.tier, workspace_hint = EXCLUDED.workspace_hint,
                                                 project_external_id = EXCLUDED.project_external_id,
                                                 secrets = EXCLUDED.secrets, connected_at = EXCLUDED.connected_at`,
        [c.instanceId, c.tier, c.workspaceHint ?? null, c.projectExternalId ?? null, JSON.stringify(c.secrets), c.connectedAt]);
    } catch (error) {
      if ((error as { code?: string }).code === '23503') return err({ code: 'not-found', what: 'instance', id: c.instanceId });
      throw error;
    }
    return ok(c);
  }

  async getProviderConnection(instanceId: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('provider_connections')} WHERE instance_id = $1`, [instanceId])).rows as Row[];
    const row = rows[0];
    if (!row) return err({ code: 'not-found', what: 'provider connection', id: instanceId });
    const admitted = admit(ProviderConnectionSchema, {
      instanceId: row.instance_id, tier: row.tier,
      ...(row.workspace_hint === null ? {} : { workspaceHint: String(row.workspace_hint) }),
      ...(row.project_external_id === null ? {} : { projectExternalId: String(row.project_external_id) }),
      secrets: row.secrets, connectedAt: iso(row.connected_at),
    }, 'provider connection row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }

  publishCapability(offer: NewCapabilityOffer) { return this.saveCapabilityOffer(offer, false); }
  ensureCapabilityOffer(offer: NewCapabilityOffer) { return this.saveCapabilityOffer(offer, true); }

  private async saveCapabilityOffer(offer: NewCapabilityOffer, preserve: boolean) {
    const admitted = admit(CapabilityOfferSchema, { ...offer, publishedAt: offer.publishedAt ?? new Date().toISOString() }, 'capability offer');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const o = admitted.value;
    try {
      const conflict = preserve ? 'DO NOTHING' : 'DO UPDATE SET outputs = EXCLUDED.outputs, published_at = now()';
      const saved = await this.pool.query(
        `INSERT INTO ${this.q('capability_offers')} (instance_id, capability, team_id, outputs, published_at)
         VALUES ($1,$2,$3,$4::jsonb,$5)
         ON CONFLICT (instance_id, capability) ${conflict}`,
        [o.instanceId, o.capability, o.teamId, JSON.stringify(o.outputs), o.publishedAt]);
      if (saved.rowCount === 0) return await this.getCapabilityOffer(o.instanceId, o.capability);
    } catch (error) {
      if ((error as { code?: string }).code === '23503') return err({ code: 'not-found', what: 'instance', id: o.instanceId });
      throw error;
    }
    return ok(o);
  }

  async getCapabilityOffer(instanceId: string, capability: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('capability_offers')} WHERE instance_id = $1 AND capability = $2`, [instanceId, capability])).rows as Row[];
    const row = rows[0];
    return row ? this.asOffer(row) : err({ code: 'not-found', what: 'capability offer', id: `${instanceId}/${capability}` });
  }

  private asOffer(row: Row): StoreResult<CapabilityOffer> {
    const admitted = admit(CapabilityOfferSchema, { instanceId: row.instance_id, capability: row.capability, teamId: row.team_id, outputs: row.outputs, publishedAt: iso(row.published_at) }, 'capability offer row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }

  async listCapabilityOffers(teamId?: string) {
    const sql = teamId ? `SELECT * FROM ${this.q('capability_offers')} WHERE team_id = $1 ORDER BY published_at ASC` : `SELECT * FROM ${this.q('capability_offers')} ORDER BY published_at ASC`;
    const rows = (await this.pool.query(sql, teamId ? [teamId] : [])).rows as Row[];
    return values(rows.map((r) => this.asOffer(r)));
  }

  async shareCapability(share: NewCapabilityShare) {
    const admitted = admit(CapabilityShareSchema, { ...share, sharedAt: share.sharedAt ?? new Date().toISOString() }, 'capability share');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const s = admitted.value;
    try {
      await this.pool.query(
        `INSERT INTO ${this.q('capability_shares')} (instance_id, capability, to_team_id, shared_at, shared_by) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (instance_id, capability, to_team_id) DO UPDATE SET shared_at = now(), shared_by = EXCLUDED.shared_by`,
        [s.instanceId, s.capability, s.toTeamId, s.sharedAt, s.sharedBy]);
    } catch (error) {
      if ((error as { code?: string }).code === '23503') return err({ code: 'not-found', what: 'capability offer', id: `${s.instanceId}/${s.capability}` });
      throw error;
    }
    return ok(s);
  }

  /**
   * Revocation propagates to bindings as `stale`, not deletion (D42): a running application keeps its
   * configuration while the *intent* to share is withdrawn. Done as one statement, because a read-then-write
   * here would let a concurrent bind slip through as `bound` against a share that had just gone.
   */
  async revokeCapabilityShare(instanceId: string, capability: string, toTeamId: string) {
    const deleted = await this.pool.query(`DELETE FROM ${this.q('capability_shares')} WHERE instance_id = $1 AND capability = $2 AND to_team_id = $3`, [instanceId, capability, toTeamId]);
    if (((deleted.rowCount ?? 0) === 0)) return err({ code: 'not-found', what: 'capability share', id: `${instanceId}/${capability}/${toTeamId}` });
    await this.pool.query(
      `UPDATE ${this.q('capability_bindings')} b SET state = 'stale'
        WHERE b.provider_instance_id = $1 AND b.capability = $2 AND b.state = 'bound'
          AND NOT EXISTS (
            SELECT 1 FROM ${this.q('capability_shares')} s
             WHERE s.instance_id = $1 AND s.capability = $2
               AND (s.to_team_id = (SELECT i.team_id FROM ${this.q('instances')} i WHERE i.id = b.consumer_instance_id) OR s.to_team_id = '*')
          )`,
      [instanceId, capability]);
    return ok({ revoked: true });
  }

  async listCapabilityShares(instanceId: string, capability?: string) {
    const sql = capability
      ? `SELECT * FROM ${this.q('capability_shares')} WHERE instance_id = $1 AND capability = $2 ORDER BY shared_at ASC`
      : `SELECT * FROM ${this.q('capability_shares')} WHERE instance_id = $1 ORDER BY shared_at ASC`;
    const rows = (await this.pool.query(sql, capability ? [instanceId, capability] : [instanceId])).rows as Row[];
    return values(rows.map((r) => {
      const admitted = admit(CapabilityShareSchema, { instanceId: r.instance_id, capability: r.capability, toTeamId: r.to_team_id, sharedAt: iso(r.shared_at), sharedBy: r.shared_by }, 'capability share row');
      return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
    }));
  }

  async availableOffersForTeam(teamId: string, capability?: string) {
    const cap = capability ? ' AND o.capability = $3' : '';
    const params = capability ? [teamId, teamId, capability] : [teamId, teamId];
    const rows = (await this.pool.query(
      `SELECT o.* FROM ${this.q('capability_offers')} o
        WHERE (o.team_id = $1 OR EXISTS (
                 SELECT 1 FROM ${this.q('capability_shares')} s
                  WHERE s.instance_id = o.instance_id AND s.capability = o.capability
                    AND (s.to_team_id = $2 OR s.to_team_id = '*')))${cap}
        ORDER BY o.published_at ASC`, params)).rows as Row[];
    return values(rows.map((r) => this.asOffer(r)));
  }

  bindCapability(binding: NewBinding) { return this.saveCapabilityBinding(binding, false); }
  ensureCapabilityBinding(binding: NewBinding) { return this.saveCapabilityBinding(binding, true); }

  private async saveCapabilityBinding(binding: NewBinding, preserve: boolean) {
    if (!z.uuid().safeParse(binding.providerInstanceId).success) return this.writeCapabilityBinding(binding, preserve);
    const result = await this.withAppDeploymentExecution(binding.providerInstanceId, async () => {
      if (await this.hasAppRemovalFence(binding.providerInstanceId)) return;
      return this.writeCapabilityBinding(binding, preserve);
    });
    return result ?? err({ code: 'conflict' as const, reason: 'The provider app is changing or has a removal record.' });
  }

  private async writeCapabilityBinding(binding: NewBinding, preserve: boolean) {
    const admitted = admit(BindingRecordSchema, { ...binding, boundAt: binding.boundAt ?? new Date().toISOString() }, 'binding');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const b = admitted.value;
    try {
      const conflict = preserve ? 'DO NOTHING' : `DO UPDATE SET provider_instance_id = EXCLUDED.provider_instance_id,
        destinations = EXCLUDED.destinations, state = EXCLUDED.state, bound_at = now(), bound_by = EXCLUDED.bound_by`;
      const saved = await this.pool.query(
        `INSERT INTO ${this.q('capability_bindings')} (consumer_instance_id, capability, provider_instance_id, destinations, state, bound_at, bound_by)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7)
         ON CONFLICT (consumer_instance_id, capability) ${conflict}`,
        [b.consumerInstanceId, b.capability, b.providerInstanceId, JSON.stringify(b.destinations), b.state, b.boundAt, b.boundBy]);
      if (saved.rowCount === 0) return await this.getBinding(b.consumerInstanceId, b.capability);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '23503' && (error as { table?: string }).table === 'identity_client_reservations') {
        return err({ code: 'conflict', reason: 'Revoke the identity client before replacing this binding.' });
      }
      if (code === '23503') return err({ code: 'not-found', what: 'capability offer', id: `${b.providerInstanceId}/${b.capability}` });
      if (code === '23514') return err({ code: 'conflict', reason: 'the provider instance cannot be deleted while this binding exists (RESTRICT)' });
      throw error;
    }
    return ok(b);
  }

  async getBinding(consumerInstanceId: string, capability: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('capability_bindings')} WHERE consumer_instance_id = $1 AND capability = $2`, [consumerInstanceId, capability])).rows as Row[];
    const row = rows[0];
    return row ? this.asBinding(row) : err({ code: 'not-found', what: 'binding', id: `${consumerInstanceId}/${capability}` });
  }

  private asBinding(row: Row): StoreResult<BindingRecord> {
    const admitted = admit(BindingRecordSchema, {
      consumerInstanceId: row.consumer_instance_id, capability: row.capability, providerInstanceId: row.provider_instance_id,
      destinations: row.destinations, state: row.state, boundAt: iso(row.bound_at), boundBy: row.bound_by,
    }, 'binding row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }

  async listBindings(consumerInstanceId: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('capability_bindings')} WHERE consumer_instance_id = $1 ORDER BY bound_at ASC`, [consumerInstanceId])).rows as Row[];
    return values(rows.map((r) => this.asBinding(r)));
  }

  async listConsumers(providerInstanceId: string, capability?: string) {
    const sql = capability
      ? `SELECT * FROM ${this.q('capability_bindings')} WHERE provider_instance_id = $1 AND capability = $2 ORDER BY bound_at ASC`
      : `SELECT * FROM ${this.q('capability_bindings')} WHERE provider_instance_id = $1 ORDER BY bound_at ASC`;
    const rows = (await this.pool.query(sql, capability ? [providerInstanceId, capability] : [providerInstanceId])).rows as Row[];
    return values(rows.map((r) => this.asBinding(r)));
  }

  async unbindCapability(consumerInstanceId: string, capability: string) {
    let removed;
    try {
      removed = await this.pool.query(`DELETE FROM ${this.q('capability_bindings')} WHERE consumer_instance_id = $1 AND capability = $2`, [consumerInstanceId, capability]);
    } catch (error) {
      if ((error as { code?: string }).code === '23503' && capability === 'identity') {
        return err({ code: 'conflict', reason: 'Revoke the identity client before removing this binding.' });
      }
      throw error;
    }
    if ((removed.rowCount ?? 0) === 0) return err({ code: 'not-found', what: 'binding', id: `${consumerInstanceId}/${capability}` });
    return ok({ removed: true });
  }

  async reserveIdentityClient(input: IdentityClientTarget) {
    const target = IdentityClientTargetSchema.parse(input);
    if (!z.uuid().safeParse(target.consumerInstanceId).success) return this.writeIdentityClientReservation(target);
    return this.withAppDeploymentExecution(target.consumerInstanceId, async () => {
      if (await this.hasAppRemovalFence(target.consumerInstanceId, target.environment)) return;
      return this.writeIdentityClientReservation(target);
    });
  }

  private async writeIdentityClientReservation(target: IdentityClientTarget) {
    const { consumerInstanceId, providerInstanceId, boundAt, environment, teamId } = target;
    try {
      const result = await this.pool.query(`INSERT INTO ${this.q('identity_client_reservations')}
        (consumer_instance_id, provider_instance_id, bound_at, environment, target)
        SELECT b.consumer_instance_id, b.provider_instance_id, b.bound_at, $4, $6::jsonb
        FROM ${this.q('capability_bindings')} b
        JOIN ${this.q('instances')} consumer ON consumer.id = b.consumer_instance_id
        JOIN ${this.q('instances')} provider ON provider.id = b.provider_instance_id
        WHERE b.consumer_instance_id = $1 AND b.provider_instance_id = $2 AND b.capability = 'identity'
          AND date_trunc('milliseconds', b.bound_at) = $3::timestamptz AND b.state = 'bound'
          AND consumer.team_id = $5 AND provider.team_id = $5
          AND consumer.state NOT IN ('deprovisioning', 'removed') AND provider.state NOT IN ('deprovisioning', 'removed')
        ON CONFLICT (consumer_instance_id, environment) DO NOTHING RETURNING target`,
      [consumerInstanceId, providerInstanceId, boundAt, environment, teamId, JSON.stringify(target)]);
      return result.rows.length ? target : await this.getIdentityClient(consumerInstanceId, environment);
    } catch (error) {
      if ((error as { code?: string }).code === '23503') return undefined;
      throw error;
    }
  }

  async getIdentityClient(consumerInstanceId: string, environment: IdentityClientTarget['environment']) {
    const result = await this.pool.query(`SELECT target FROM ${this.q('identity_client_reservations')}
      WHERE consumer_instance_id = $1 AND environment = $2`, [consumerInstanceId, environment]);
    const row = result.rows[0];
    return row ? IdentityClientTargetSchema.parse(row.target) : undefined;
  }

  async releaseIdentityClient(input: IdentityClientTarget) {
    const target = IdentityClientTargetSchema.parse(input);
    await this.pool.query(`DELETE FROM ${this.q('identity_client_reservations')}
      WHERE consumer_instance_id = $1 AND environment = $2 AND target = $3::jsonb`,
    [target.consumerInstanceId, target.environment, JSON.stringify(target)]);
  }

  async resolvePerson(input: { issuer: string; subject: string; kind?: Person['kind']; label?: string }) {
    const existing = await this.getPersonByIdentity(input.issuer, input.subject);
    if (existing.ok) return ok({ person: existing.value, created: false });
    const id = newId('person');
    const client = await this.pool.connect();
    let linked: StoreResult<Identity>;
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO ${this.q('persons')} (id, kind, label) VALUES ($1,$2,$3)`, [id, input.kind ?? 'human', input.label ?? null]);
      linked = await this.writeIdentity({ personId: id, issuer: input.issuer, subject: input.subject }, client);
      await client.query(linked.ok ? 'COMMIT' : 'ROLLBACK');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    if (!linked.ok) {
      // A concurrent first sign-in may have linked the proof while this transaction was opening.
      const winner = await this.getPersonByIdentity(input.issuer, input.subject);
      return winner.ok ? ok({ person: winner.value, created: false }) : err({ code: 'conflict', reason: `identity link refused: ${reasonOf(linked)}` });
    }
    const created = await this.getPerson(id);
    return created.ok ? ok({ person: created.value, created: true }) : err({ code: 'conflict', reason: reasonOf(created) });
  }

  async rebindLocalIdentityIssuer(previous: string, current: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`LOCK TABLE ${this.q('identities')} IN SHARE ROW EXCLUSIVE MODE`);
      const conflict = await client.query(`SELECT 1 FROM ${this.q('identities')} AS source
        JOIN ${this.q('identities')} AS target ON target.issuer = $2 AND target.subject = source.subject
        WHERE source.issuer = $1 AND target.person_id <> source.person_id LIMIT 1`, [previous, current]);
      if (conflict.rowCount) throw new Error('The new identity address already has a conflicting account binding');
      await client.query(`INSERT INTO ${this.q('identities')} (issuer, subject, person_id, verified_at)
        SELECT $2, subject, person_id, verified_at FROM ${this.q('identities')} WHERE issuer = $1
        ON CONFLICT (issuer, subject) DO NOTHING`, [previous, current]);
      await client.query(`UPDATE ${this.q('notification_email_preferences')} SET issuer = $2 WHERE issuer = $1`, [previous, current]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async getPerson(id: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('persons')} WHERE id = $1`, [id])).rows as Row[];
    const row = rows[0];
    if (!row) return err({ code: 'not-found', what: 'person', id });
    const admitted = admit(PersonSchema, { id: row.id, kind: row.kind, ...(row.label === null ? {} : { label: String(row.label) }), createdAt: iso(row.created_at) }, 'person row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }

  async listPersons() {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('persons')} ORDER BY created_at ASC`)).rows as Row[];
    return values(rows.map((r) => {
      const admitted = admit(PersonSchema, { id: r.id, kind: r.kind, ...(r.label === null ? {} : { label: String(r.label) }), createdAt: iso(r.created_at) }, 'person row');
      return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
    }));
  }

  async linkIdentity(input: { personId: string; issuer: string; subject: string }) {
    return this.writeIdentity(input, this.pool);
  }

  private async writeIdentity(input: { personId: string; issuer: string; subject: string }, db: Pick<Pool, 'query'>) {
    const admitted = admit(IdentitySchema, { ...input, verifiedAt: new Date().toISOString() }, 'identity');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const i = admitted.value;
    try {
      const { rows } = await db.query(
        `INSERT INTO ${this.q('identities')} AS stored (issuer, subject, person_id, verified_at) VALUES ($1,$2,$3,$4)
         ON CONFLICT (issuer, subject) DO UPDATE SET verified_at = EXCLUDED.verified_at
         WHERE stored.person_id = EXCLUDED.person_id RETURNING verified_at`,
        [i.issuer, i.subject, i.personId, i.verifiedAt],
      );
      return rows[0] ? ok({ ...i, verifiedAt: iso(rows[0].verified_at) }) : err({ code: 'conflict', reason: 'identity already linked' });
    } catch (error) {
      if ((error as { code?: string }).code === '23503') return err({ code: 'not-found', what: 'person', id: i.personId });
      throw error;
    }
  }

  async unlinkIdentity(issuer: string, subject: string) {
    return this.removeIdentity(issuer, subject);
  }

  async unlinkOwnedIdentity(issuer: string, subject: string, personId: string) {
    return this.removeIdentity(issuer, subject, personId);
  }

  private async removeIdentity(issuer: string, subject: string, expectedPersonId?: string) {
    const removed = await this.pool.query(
      `DELETE FROM ${this.q('identities')} WHERE issuer = $1 AND subject = $2 AND ($3::text IS NULL OR person_id = $3)`,
      [issuer, subject, expectedPersonId ?? null]);
    if ((removed.rowCount ?? 0) === 0) return err({ code: 'not-found', what: 'identity', id: `${issuer}/${subject}` });
    return ok({ removed: true });
  }

  async listIdentities(personId: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('identities')} WHERE person_id = $1 ORDER BY verified_at ASC`, [personId])).rows as Row[];
    return values(rows.map((r) => {
      const admitted = admit(IdentitySchema, { issuer: r.issuer, subject: r.subject, personId: r.person_id, verifiedAt: iso(r.verified_at) }, 'identity row');
      return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
    }));
  }

  async getPersonByIdentity(issuer: string, subject: string) {
    const rows = (await this.pool.query(`SELECT person_id FROM ${this.q('identities')} WHERE issuer = $1 AND subject = $2`, [issuer, subject])).rows as Row[];
    const row = rows[0];
    if (!row) return err({ code: 'not-found', what: 'person', id: `${issuer}/${subject}` });
    return this.getPerson(String(row.person_id));
  }

  async getHubSignIn(teamId: string) {
    const { rows } = await this.pool.query<{ issuer: string; client_id: string }>(
      `SELECT issuer, client_id FROM ${this.q('hub_sign_in')} WHERE team_id = $1`, [teamId]);
    const row = rows[0];
    return row && { issuer: row.issuer, clientId: row.client_id };
  }

  withHubIdentityExecution<T>(teamId: string, execute: () => Promise<T>): Promise<T | undefined> {
    return this.withExecution('hub-identity/' + teamId, execute);
  }

  async setHubSignIn(teamId: string, trust: HubSignInTrust | undefined) {
    if (!trust) {
      await this.pool.query(`DELETE FROM ${this.q('hub_sign_in')} WHERE team_id = $1`, [teamId]);
      return;
    }
    await this.pool.query(
      `INSERT INTO ${this.q('hub_sign_in')} (team_id, issuer, client_id) VALUES ($1,$2,$3)
       ON CONFLICT (team_id) DO UPDATE SET issuer = EXCLUDED.issuer, client_id = EXCLUDED.client_id`,
      [teamId, trust.issuer, trust.clientId]);
  }

  async createInvitation(input: NewInvitation) {
    const email = normaliseEmail(input.email);
    const now = new Date();
    const expires = new Date(now.getTime() + (input.ttlDays ?? 14) * 86_400_000);
    const admitted = admit(InvitationSchema, {
      id: newId('inv'), teamId: input.teamId, email, role: input.role, state: 'pending', invitedBy: input.invitedBy,
      createdAt: now.toISOString(), expiresAt: expires.toISOString(),
    }, 'invitation');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const i = admitted.value;
    try {
      await this.pool.query(
        `INSERT INTO ${this.q('invitations')} (id, team_id, email, role, state, invited_by, created_at, expires_at)
         VALUES ($1,$2,$3,$4,'pending',$5,$6,$7)`,
        [i.id, i.teamId, i.email, i.role, i.invitedBy, i.createdAt, i.expiresAt]);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '23505') return err({ code: 'conflict', reason: `a pending invitation already exists for ${email} in this team` });
      if (code === '23503') return err({ code: 'not-found', what: 'team', id: i.teamId });
      throw error;
    }
    return ok(i);
  }

  private asInvitation(row: Row): StoreResult<Invitation> {
    const admitted = admit(InvitationSchema, {
      id: row.id, teamId: row.team_id, email: row.email, role: row.role, state: row.state, invitedBy: row.invited_by,
      createdAt: iso(row.created_at), expiresAt: iso(row.expires_at),
      ...(row.accepted_by === null ? {} : { acceptedBy: String(row.accepted_by) }),
      ...(row.accepted_at === null ? {} : { acceptedAt: iso(row.accepted_at) }),
      ...(row.revoked_at === null ? {} : { revokedAt: iso(row.revoked_at) }),
      ...(row.email_receipt === null ? {} : { emailReceipt: String(row.email_receipt) }),
      ...(row.email_error === null ? {} : { emailError: String(row.email_error) }),
    }, 'invitation row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }

  /**
   * Reads pass through this so an expired pending row is reported as `expired` by BOTH drivers. The double
   * aged on read and Postgres did not, and the shared suite caught the disagreement: an invitation that reads
   * `pending` but refuses acceptance is the kind of answer that makes a UI lie.
   */
  private ageRow(row: Row): Row {
    if (row.state === 'pending' && Date.parse(iso(row.expires_at)) <= Date.now()) return { ...row, state: 'expired' };
    return row;
  }

  async getInvitation(id: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('invitations')} WHERE id = $1`, [id])).rows as Row[];
    const row = rows[0];
    if (!row) return err({ code: 'not-found', what: 'invitation', id });
    return this.asInvitation(row);
  }

  async writeTeamInvitation(input: TeamInvitationWrite) {
    const parsed = admit(InvitationSchema, pendingTeamInvitation(input, new Date().toISOString()), 'team invitation');
    if (!parsed.accepted) return err({ code: 'conflict', reason: parsed.reason });
    const planned = parsed.value;
    const client = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      if (!await this.lockTeamOwner(client, input.teamId, input.actorId)) return err({ code: 'not-found', what: 'team', id: input.teamId });
      const { rows: [found] } = await client.query<Row>(`SELECT * FROM ${this.q('invitations')} WHERE id = $1`, [input.id]);
      if (found) {
        const same = found.team_id === input.teamId && found.invited_by === input.actorId && found.email === planned.email &&
          found.role === input.role && found.replaces_id === (input.replacesId ?? null);
        if (!same) return err({ code: 'conflict', reason: 'The invitation request is already in use' });
        const invitation = this.asInvitation(this.ageRow(found));
        return invitation.ok ? ok({ invitation: invitation.value, created: false }) : invitation;
      }
      if (input.replacesId) {
        const { rows: [replaced] } = await client.query<Row>(
          `SELECT * FROM ${this.q('invitations')} WHERE id = $1 AND team_id = $2 FOR UPDATE`,
          [input.replacesId, input.teamId]);
        if (!replaced) return err({ code: 'not-found', what: 'invitation', id: input.replacesId });
        if (this.ageRow(replaced).state !== 'pending') {
          return err({ code: 'conflict', reason: 'Only a pending invitation can be replaced' });
        }
        await client.query(`UPDATE ${this.q('invitations')} SET state = 'revoked', revoked_at = now() WHERE id = $1`, [input.replacesId]);
      }
      await client.query(`UPDATE ${this.q('invitations')} SET state = 'expired'
        WHERE team_id = $1 AND lower(email) = $2 AND state = 'pending' AND expires_at <= now()`, [input.teamId, planned.email]);
      await client.query(
        `INSERT INTO ${this.q('invitations')} (id, team_id, email, role, state, invited_by, created_at, expires_at, replaces_id)
         VALUES ($1,$2,$3,$4,'pending',$5,$6,$7,$8)`,
        [input.id, input.teamId, planned.email, input.role, input.actorId, planned.createdAt, planned.expiresAt, input.replacesId ?? null]);
      await client.query('COMMIT');
      committed = true;
      return ok({ invitation: planned, created: true });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        return err({ code: 'conflict', reason: 'This address already has a pending team invitation' });
      }
      throw error;
    } finally {
      try { if (!committed) await client.query('ROLLBACK'); }
      finally { client.release(); }
    }
  }

  async listInvitations(teamId: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('invitations')} WHERE team_id = $1 ORDER BY created_at DESC`, [teamId])).rows as Row[];
    return values(rows.map((r) => this.asInvitation(this.ageRow(r))));
  }

  async findInvitationsForEmail(email: string) {
    const wanted = normaliseEmail(email);
    const rows = (await this.pool.query(
      `SELECT * FROM ${this.q('invitations')} WHERE email = lower($1) ORDER BY created_at DESC`, [wanted])).rows as Row[];
    return values(rows.map((r) => this.asInvitation(this.ageRow(r))));
  }

  async acceptInvitation(invitationId: string, personId: string) {
    // One transaction: a membership without a recorded acceptance, or an acceptance that grants nothing, are
    // both real states a two-statement version can reach when the second call fails. The double has no
    // transaction; the shared suite asserts the outcome, which is why both had better have it.
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const rows = (await client.query(
        `UPDATE ${this.q('invitations')} SET state = 'accepted', accepted_by = $2, accepted_at = now()
          WHERE id = $1 AND state = 'pending' AND expires_at > now() RETURNING *`, [invitationId, personId])).rows as Row[];
      const updated = rows[0];
      if (!updated) {
        await client.query('ROLLBACK');
        const existing = await this.getInvitation(invitationId);
        if (!existing.ok) return err({ code: 'not-found', what: 'invitation', id: invitationId });
        return err({ code: 'conflict', reason: `invitation is ${existing.value.state} and cannot be accepted` });
      }
      const invitation = this.asInvitation(updated);
      if (!invitation.ok) { await client.query('ROLLBACK'); return invitation; }
      const memberRows = (await client.query(
        `INSERT INTO ${this.q('team_members')} AS membership (team_id, person_id, role, added_at)
         VALUES ($1,$2,$3,now())
         ON CONFLICT (team_id, person_id) DO UPDATE SET role = membership.role
         RETURNING *`, [updated.team_id, personId, updated.role])).rows as Row[];
      const member = memberRows[0];
      if (!member) { await client.query('ROLLBACK'); return err({ code: 'conflict', reason: 'membership write returned nothing' }); }
      await client.query('COMMIT');
      const admittedMember = admit(TeamMemberSchema, { teamId: member.team_id, personId: member.person_id, role: member.role, addedAt: iso(member.added_at) }, 'team member row');
      if (!admittedMember.accepted) return err({ code: 'conflict', reason: admittedMember.reason });
      return ok({ invitation: invitation.value, member: admittedMember.value });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async revokeInvitation(id: string) {
    const rows = (await this.pool.query(
      `UPDATE ${this.q('invitations')} SET state = 'revoked', revoked_at = now()
        WHERE id = $1 AND state IN ('pending','expired') RETURNING *`, [id])).rows as Row[];
    const row = rows[0];
    if (!row) {
      const existing = await this.getInvitation(id);
      if (!existing.ok) return existing;
      return err({ code: 'conflict', reason: `invitation is ${existing.value.state} and cannot be revoked` });
    }
    return this.asInvitation(row);
  }

  async setInvitationEmailResult(id: string, result: { receipt?: string; error?: string }) {
    const rows = (await this.pool.query(
      `UPDATE ${this.q('invitations')}
          SET email_receipt = COALESCE($2, email_receipt), email_error = COALESCE($3, email_error)
        WHERE id = $1 RETURNING *`, [id, result.receipt ?? null, result.error ?? null])).rows as Row[];
    const row = rows[0];
    if (!row) return err({ code: 'not-found', what: 'invitation', id });
    return this.asInvitation(row);
  }
  async claimInvitationResend({ id, invitationId, teamId, actorId }: { id: string; invitationId: string; teamId: string; actorId: string }) {
    const result = await this.pool.query(
      `INSERT INTO ${this.q('invitation_mail_attempts')} (id, invitation_id)
       SELECT $1,i.id FROM ${this.q('invitations')} i JOIN ${this.q('team_members')} m ON m.team_id = i.team_id
       WHERE i.id = $2 AND i.team_id = $3 AND m.person_id = $4 AND m.role = 'owner'
         AND i.state = 'pending' AND i.expires_at > now() ON CONFLICT DO NOTHING`,
      [id, invitationId, teamId, actorId]);
    return result.rowCount === 1;
  }

  async setInstanceEnvironment(input: { instanceId: string; environment: string; state: Instance['state']; appliedPlanHash?: string; attestationId?: string }) {
    const admitted = admit(InstanceEnvironmentStateSchema, {
      instanceId: input.instanceId, environment: input.environment, state: input.state,
      ...(input.appliedPlanHash === undefined ? {} : { appliedPlanHash: input.appliedPlanHash }),
      ...(input.attestationId === undefined ? {} : { attestationId: input.attestationId }),
      updatedAt: new Date().toISOString(),
    }, 'instance environment state');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const e = admitted.value;
    try {
      // Same patch semantics as the double: an omitted field keeps its previous value rather than being
      // overwritten with null. Both drivers must agree on this or a test written against one passes while the
      // other loses provenance silently.
      await this.pool.query(
        `INSERT INTO ${this.q('instance_environments')} (instance_id, environment, state, applied_plan_hash, last_attestation_id, updated_at)
         VALUES ($1,$2,$3,$4,$5,now())
         ON CONFLICT (instance_id, environment) DO UPDATE SET state = EXCLUDED.state,
           applied_plan_hash = COALESCE(EXCLUDED.applied_plan_hash, ${this.q('instance_environments')}.applied_plan_hash),
           last_attestation_id = COALESCE(EXCLUDED.last_attestation_id, ${this.q('instance_environments')}.last_attestation_id),
           updated_at = now()`,
        [e.instanceId, e.environment, e.state, input.appliedPlanHash ?? null, input.attestationId ?? null]);
    } catch (error) {
      if ((error as { code?: string }).code === '23503') return err({ code: 'not-found', what: 'instance', id: e.instanceId });
      throw error;
    }
    return ok(e);
  }

  async getInstanceEnvironment(instanceId: string, environment: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('instance_environments')} WHERE instance_id = $1 AND environment = $2`, [instanceId, environment])).rows as Row[];
    const row = rows[0];
    return row ? this.asEnvState(row) : err({ code: 'not-found', what: 'instance environment', id: `${instanceId}/${environment}` });
  }

  private asEnvState(row: Row): StoreResult<InstanceEnvironmentState> {
    const admitted = admit(InstanceEnvironmentStateSchema, {
      instanceId: row.instance_id, environment: row.environment, state: row.state,
      ...(row.applied_plan_hash === null ? {} : { appliedPlanHash: String(row.applied_plan_hash) }),
      ...(row.last_attestation_id === null ? {} : { attestationId: String(row.last_attestation_id) }),
      updatedAt: iso(row.updated_at),
    }, 'instance environment row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }

  async listInstanceEnvironments(instanceId: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('instance_environments')} WHERE instance_id = $1 ORDER BY environment ASC`, [instanceId])).rows as Row[];
    return values(rows.map((r) => this.asEnvState(r)));
  }

  async putTeamMember(member: Omit<TeamMember, 'addedAt'> & { addedAt?: string }) {
    const admitted = admit(TeamMemberSchema, { ...member, addedAt: member.addedAt ?? new Date().toISOString() }, 'team member');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const m = admitted.value;
    try {
      await this.pool.query(
        `INSERT INTO ${this.q('team_members')} (team_id, person_id, role, added_at) VALUES ($1,$2,$3,$4)
         ON CONFLICT (team_id, person_id) DO UPDATE SET role = EXCLUDED.role`,
        [m.teamId, m.personId, m.role, m.addedAt]);
    } catch (error) {
      if ((error as { code?: string }).code === '23503') {
        const teamExists = await this.pool.query(`SELECT 1 FROM ${this.q('teams')} WHERE id = $1`, [m.teamId]);
        if ((teamExists.rowCount ?? 0) === 0) return err({ code: 'not-found', what: 'team', id: m.teamId });
        return err({ code: 'not-found', what: 'person', id: m.personId });
      }
      throw error;
    }
    return ok(m);
  }

  async getTeamMember(teamId: string, personId: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('team_members')} WHERE team_id = $1 AND person_id = $2`, [teamId, personId])).rows as Row[];
    const row = rows[0];
    if (!row) return err({ code: 'not-found', what: 'team membership', id: `${teamId}/${personId}` });
    const admitted = admit(TeamMemberSchema, { teamId: row.team_id, personId: row.person_id, role: row.role, addedAt: iso(row.added_at) }, 'team member row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }
  async readTeamMemberRevision(teamId: string, personId: string) {
    const { rows: [row] } = await this.pool.query<Row>(
      `SELECT * FROM ${this.q('team_members')} WHERE team_id = $1 AND person_id = $2`, [teamId, personId]);
    if (row) return { revision: String(row.role_revision), member: TeamMemberSchema.parse({
      teamId, personId, role: row.role, addedAt: iso(row.added_at),
    }) };
  }

  async listTeamMembers(teamId: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('team_members')} WHERE team_id = $1 ORDER BY added_at ASC`, [teamId])).rows as Row[];
    return values(rows.map((r) => {
      const admitted = admit(TeamMemberSchema, { teamId: r.team_id, personId: r.person_id, role: r.role, addedAt: iso(r.added_at) }, 'team member row');
      return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
    }));
  }


  async changeTeamMember(teamId: string, actorId: string, personId: string, role: TeamRole | null,
    proof?: TeamMemberChangeProof): Promise<StoreResult<TeamMember>> {
    const client = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      if (!await this.lockTeamOwner(client, teamId, actorId)) return err({ code: 'not-found', what: 'ownership', id: teamId });
      if (actorId === personId) {
        const otherOwner = await client.query(`SELECT 1 FROM ${this.q('team_members')}
          WHERE team_id = $1 AND role = 'owner' AND person_id <> $2 LIMIT 1`, [teamId, actorId]);
        return err({ code: 'conflict', reason: !otherOwner.rowCount && role !== 'owner'
          ? lastOwnerRequired : 'Another owner must change your membership' });
      }
      const operation = proof?.idempotency;
      if (operation) {
        const { rows: [replay] } = await client.query<{ request_hash: string; result: unknown }>(
          `SELECT request_hash, result FROM ${this.q('team_mutations')} WHERE id = $1 AND team_id = $2`,
          [operation.id, teamId]);
        if (replay) return replay.request_hash === operation.contentHash ? ok(TeamMemberSchema.parse(replay.result)) :
          err({ code: 'conflict', reason: 'The membership request is already in use' });
      }
      const { rows: [target] } = await client.query<{ role_revision: string }>(
        `SELECT role_revision FROM ${this.q('team_members')} WHERE team_id = $1 AND person_id = $2 FOR UPDATE`, [teamId, personId]);
      if (!target) return err({ code: 'not-found', what: 'team membership', id: personId });
      if (proof?.revision && target.role_revision !== proof.revision) return err({ code: 'conflict', reason: staleMembership });
      const result = role === null
        ? await client.query(`DELETE FROM ${this.q('team_members')} WHERE team_id = $1 AND person_id = $2 RETURNING *`, [teamId, personId])
        : await client.query(
          `UPDATE ${this.q('team_members')} SET role = $3, role_revision = gen_random_uuid()::text
           WHERE team_id = $1 AND person_id = $2 RETURNING *`, [teamId, personId, role]);
      const row = result.rows[0];
      if (!row) return err({ code: 'not-found', what: 'team membership', id: personId });
      const member = TeamMemberSchema.parse({ teamId, personId, role: row.role, addedAt: iso(row.added_at) });
      if (operation) await client.query(
        `INSERT INTO ${this.q('team_mutations')} (id, team_id, request_hash, result) VALUES ($1,$2,$3,$4::jsonb)`,
        [operation.id, teamId, operation.contentHash, JSON.stringify(member)]);
      await client.query('COMMIT');
      committed = true;
      return ok(member);
    } finally {
      try { if (!committed) await client.query('ROLLBACK'); }
      finally { client.release(); }
    }
  }

  async teamsForPerson(personId: string) {
    const rows = (await this.pool.query(`SELECT team_id FROM ${this.q('team_members')} WHERE person_id = $1 ORDER BY added_at ASC`, [personId])).rows as Row[];
    return rows.map((r) => String(r.team_id));
  }

  async putPlan(instanceId: string, plan: unknown, planHash: string) {
    if (!plan || typeof plan !== 'object') return err({ code: 'conflict', reason: 'plan must be an object' });
    if (!/^[0-9a-f]{64}$/.test(planHash)) return err({ code: 'conflict', reason: `plan hash is not a bare 64-hex digest: ${planHash.slice(0, 24)}` });
    try {
      const result = await this.pool.query(
        `INSERT INTO ${this.q('plans')} (instance_id, plan_hash, plan, registered_at)
         SELECT id,$2,$3::jsonb,now() FROM ${this.q('instances')}
         WHERE id = $1 AND (marketplace_receipt IS NULL OR marketplace_receipt->>'variant' = 'starter-template')
         ON CONFLICT (instance_id) DO UPDATE SET plan_hash = EXCLUDED.plan_hash, plan = EXCLUDED.plan, registered_at = now()`,
        [instanceId, planHash, JSON.stringify(plan)]);
      if (!result.rowCount) {
        return (await this.getInstance(instanceId)).ok
          ? err({ code: 'conflict', reason: 'The verified marketplace image plan is immutable' })
          : err({ code: 'not-found', what: 'instance', id: instanceId });
      }
    } catch (error) {
      if ((error as { code?: string }).code === '23503') return err({ code: 'not-found', what: 'instance', id: instanceId });
      throw error;
    }
    return ok({ instanceId, planHash });
  }

  async putArtifact(artifact: Omit<ArtifactRecord, 'reportedAt'> & { reportedAt?: string }) {
    const parsed = ArtifactRecordSchema.safeParse({ ...artifact, reportedAt: artifact.reportedAt ?? new Date().toISOString() });
    if (!parsed.success) {
      // Schema-level refusal with the field named, because a digest that is not `sha256:<64 hex>` is the exact
      // class of mistake #84 was written about -- better caught at the door than at the provider.
      // z.prettifyError rather than hand-walking `issues`: the union has variants whose `path` shape differs,
      // and hand-rolling that traversal bought a type error where a one-line helper was already correct.
      return err({ code: 'conflict', reason: `artifact is not well-formed: ${z.prettifyError(parsed.error)}` });
    }
    try {
      await this.pool.query(
        `INSERT INTO ${this.q('release_artifacts')} (instance_id, service, image, digest, source_ref, version, reported_at, reported_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (instance_id, service) DO UPDATE
           SET image = EXCLUDED.image, digest = EXCLUDED.digest, source_ref = EXCLUDED.source_ref,
               version = EXCLUDED.version, reported_at = EXCLUDED.reported_at, reported_by = EXCLUDED.reported_by`,
        [parsed.data.instanceId, parsed.data.service, parsed.data.image, parsed.data.digest,
          parsed.data.sourceRef ?? null, parsed.data.version ?? null, parsed.data.reportedAt, parsed.data.reportedBy]);
    } catch (error) {
      if ((error as { code?: string }).code === '23503') return err({ code: 'not-found', what: 'instance', id: artifact.instanceId });
      throw error;
    }
    return ok(parsed.data);
  }

  async listArtifacts(instanceId: string): Promise<ArtifactRecord[]> {
    const rows = await this.pool.query(
      `SELECT instance_id, service, image, digest, source_ref, version, reported_at, reported_by
         FROM ${this.q('release_artifacts')} WHERE instance_id = $1 ORDER BY reported_at DESC`, [instanceId]);
    return (rows.rows as Record<string, unknown>[]).map((r) => ({
      instanceId: String(r.instance_id), service: String(r.service), image: String(r.image), digest: String(r.digest),
      ...(r.source_ref === null || r.source_ref === undefined ? {} : { sourceRef: String(r.source_ref) }),
      ...(r.version === null || r.version === undefined ? {} : { version: String(r.version) }),
      reportedAt: r.reported_at instanceof Date ? r.reported_at.toISOString() : String(r.reported_at),
      reportedBy: String(r.reported_by),
    }));
  }

  async getPlan(instanceId: string) {
    const rows = (await this.pool.query(`SELECT instance_id, plan_hash, plan FROM ${this.q('plans')} WHERE instance_id = $1`, [instanceId])).rows as Row[];
    const row = rows[0];
    return row ? ok({ instanceId: String(row.instance_id), planHash: String(row.plan_hash), plan: row.plan }) : err({ code: 'not-found', what: 'plan', id: instanceId });
  }

  async createDispatch(input: Omit<DispatchRecord, 'id' | 'consumedAt'> & { id?: string }) {
    const admitted = admit(DispatchRecordSchema, { ...input, id: input.id ?? newId('disp'), consumedAt: null }, 'dispatch');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const d = admitted.value;
    try {
      await this.pool.query(
        `INSERT INTO ${this.q('dispatches')} (id, instance_id, nonce, plan_hash, action, environment, issued_at, expires_at, plan)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
        [d.id, d.instanceId, d.nonce, d.planHash, d.action, d.environment, d.issuedAt, d.expiresAt, JSON.stringify(d.plan)]);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === '23503') return err({ code: 'not-found', what: 'instance', id: d.instanceId });
      if (code === '23505') return err({ code: 'conflict', reason: `dispatch ${d.id} already exists` });
      throw error;
    }
    return ok(d);
  }

  async getDispatch(id: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('dispatches')} WHERE id = $1`, [id])).rows as Row[];
    const row = rows[0];
    return row ? this.asDispatch(row) : err({ code: 'not-found', what: 'dispatch', id });
  }

  private asDispatch(row: Row): StoreResult<DispatchRecord> {
    const admitted = admit(DispatchRecordSchema, {
      id: row.id, instanceId: row.instance_id, nonce: row.nonce, planHash: row.plan_hash, action: row.action, environment: row.environment,
      issuedAt: iso(row.issued_at), expiresAt: iso(row.expires_at), consumedAt: row.consumed_at === null ? null : iso(row.consumed_at), plan: row.plan,
    }, 'dispatch row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }

  /**
   * Single use, atomically. `WHERE consumed_at IS NULL` means two runners racing on one dispatch produce one
   * winner: the loser gets zero rows back. The memory double achieves the same contract with a check, which is
   * safe there because it is one process -- this is why the suite tests behaviour, not implementation.
   */
  async consumeDispatch(id: string, at?: string) {
    const when = at ?? new Date().toISOString();
    const rows = (await this.pool.query(
      `UPDATE ${this.q('dispatches')} SET consumed_at = $2
        WHERE id = $1 AND consumed_at IS NULL AND expires_at > $2::timestamptz
        RETURNING *`,
      [id, when])).rows as Row[];
    const row = rows[0];
    if (row) return this.asDispatch(row);
    const existing = (await this.pool.query(`SELECT consumed_at, expires_at FROM ${this.q('dispatches')} WHERE id = $1`, [id])).rows as Row[];
    const current = existing[0];
    if (!current) return err({ code: 'not-found', what: 'dispatch', id });
    if (current.consumed_at !== null) return err({ code: 'consumed', reason: `dispatch ${id} was consumed at ${String(current.consumed_at)}` });
    return err({ code: 'expired', reason: `dispatch ${id} expired at ${String(current.expires_at)}` });
  }

  async listDispatches(instanceId: string, limit = 50) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('dispatches')} WHERE instance_id = $1 ORDER BY issued_at DESC, id DESC LIMIT $2`, [instanceId, limit])).rows as Row[];
    return values(rows.map((r) => this.asDispatch(r)));
  }

  async recordAttestation(attestation: Attestation, receivedAt?: string, actor: { kind?: AttestationRecord['actorKind']; ref?: string } = {}) {
    const dispatch = await this.getDispatch(attestation.dispatchId);
    const verdict = checkAttestationPolicy(attestation, dispatch.ok ? dispatch.value : null);
    if (verdict.ok === false) return err(verdict.error);
    const admitted = admit(AttestationRecordSchema, {
      ...attestation, receivedAt: receivedAt ?? new Date().toISOString(), actorKind: actor.kind ?? 'shared-secret',
      ...(actor.ref === undefined ? {} : { actorRef: actor.ref }),
    }, 'attestation');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const a = admitted.value;
    try {
      await this.pool.query(
        `INSERT INTO ${this.q('attestations')}
           (dispatch_id, instance_id, result, plan_hash, nonce, action, environment, error_code, resources, release, duration_ms, finished_at, received_at, actor_kind, actor_ref)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15)`,
        [a.dispatchId, a.instanceId, a.result, a.planHash, a.nonce, a.action, a.environment, a.errorCode ?? null,
          JSON.stringify(a.resources ?? []), JSON.stringify(a.release), a.durationMs, a.finishedAt, a.receivedAt, a.actorKind, a.actorRef ?? null]);
    } catch (error) {
      if ((error as { code?: string }).code === '23505') return err({ code: 'conflict', reason: `dispatch ${a.dispatchId} already attested` });
      throw error;
    }
    return ok(a);
  }

  async getAttestation(dispatchId: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('attestations')} WHERE dispatch_id = $1`, [dispatchId])).rows as Row[];
    const row = rows[0];
    return row ? this.asAttestation(row) : err({ code: 'not-found', what: 'attestation', id: dispatchId });
  }

  private asAttestation(row: Row): StoreResult<AttestationRecord> {
    const admitted = admit(AttestationRecordSchema, {
      dispatchId: row.dispatch_id, instanceId: row.instance_id, result: row.result, planHash: row.plan_hash, nonce: row.nonce,
      action: row.action, environment: row.environment,
      ...(row.error_code === null ? {} : { errorCode: String(row.error_code) }),
      resources: row.resources, release: row.release, durationMs: Number(row.duration_ms),
      finishedAt: iso(row.finished_at), receivedAt: iso(row.received_at), actorKind: row.actor_kind,
      ...(row.actor_ref === null ? {} : { actorRef: String(row.actor_ref) }),
    }, 'attestation row');
    return admitted.accepted ? ok(admitted.value) : err({ code: 'conflict', reason: admitted.reason });
  }

  async latestAttestation(instanceId: string) {
    const rows = (await this.pool.query(`SELECT * FROM ${this.q('attestations')} WHERE instance_id = $1 ORDER BY finished_at DESC, received_at DESC, dispatch_id DESC LIMIT 1`, [instanceId])).rows as Row[];
    const row = rows[0];
    return row ? this.asAttestation(row) : err({ code: 'not-found', what: 'attestation', id: instanceId });
  }

  async listAttestations(instanceId: string, limit = 50) {
    return this.readAttestations(instanceId, limit);
  }

  async listEnvironmentAttestations(instanceId: string, environment: string, limit = 50) {
    return this.readAttestations(instanceId, limit, environment);
  }

  private async readAttestations(instanceId: string, limit: number, environment?: string): Promise<AttestationRecord[]> {
    const rows = (await this.pool.query(
      `SELECT * FROM ${this.q('attestations')} WHERE instance_id = $1 AND ($3::text IS NULL OR environment = $3)
       ORDER BY finished_at DESC, received_at DESC, dispatch_id DESC LIMIT $2`, [instanceId, limit, environment ?? null],
    )).rows as Row[];
    return values(rows.map((r) => this.asAttestation(r)));
  }

  async appendAudit(entry: Omit<AuditEntry, 'id' | 'at'> & { at?: string }) {
    return this.appendAuditRecord(this.pool, entry);
  }

  private async appendAuditRecord(client: Pool | PoolClient, entry: Omit<AuditEntry, 'id' | 'at'> & { at?: string }) {
    const admitted = admit(AuditEntrySchema, { ...entry, id: newId('aud'), at: entry.at ?? new Date().toISOString() }, 'audit entry');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const e = admitted.value;
    await client.query(
      `INSERT INTO ${this.q('audit_log')} (id, at, actor_kind, actor_ref, action, target, detail) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [e.id, e.at, e.actorKind, e.actorRef, e.action, e.target, JSON.stringify(e.detail)]);
    return ok(e);
  }

  /** Ordered by the insertion counter, not by `at`: three rows sharing one statement timestamp made `at DESC` a coin flip, which CI caught and my laptop did not. */
  async recentAudit(limit = 50) {
    return this.readAudit(limit);
  }

  async recentAuditForTargets(targets: readonly string[], limit: number) {
    return this.readAudit(limit, targets);
  }

  private async readAudit(limit: number, targets?: readonly string[]) {
    const rows = (await this.pool.query(
      `SELECT * FROM ${this.q('audit_log')} WHERE ($2::text[] IS NULL OR target = ANY($2)) ORDER BY seq DESC LIMIT $1`,
      [limit, targets ?? null],
    )).rows as Row[];
    return rows.map((r) => {
      const admitted = admit(AuditEntrySchema, { id: r.id, at: iso(r.at), actorKind: r.actor_kind, actorRef: r.actor_ref, action: r.action, target: r.target, detail: r.detail }, 'audit row');
      return admitted.accepted ? admitted.value : undefined;
    }).filter((x): x is AuditEntry => x !== undefined);
  }

  async saveNotificationRule(personId: string, input: NewNotificationRule): Promise<StoreResult<NotificationRule>> {
    const candidate = admit(NotificationRuleSchema, {
      ...input, id: input.id ?? newId('rule'), createdAt: new Date().toISOString(),
    }, 'notification rule');
    if (!candidate.accepted) return err({ code: 'conflict', reason: candidate.reason });
    const { id, instanceId, event, enabled, environment } = candidate.value;
    const allowed = `SELECT 1 FROM ${this.q('instances')} AS app
      JOIN ${this.q('team_members')} AS member ON member.team_id = app.team_id AND member.person_id = $2
      WHERE app.id = $3 AND ($4::text IS NULL OR EXISTS (
        SELECT 1 FROM ${this.q('instance_environments')} WHERE instance_id = app.id AND environment = $4
      ))`;
    try {
      const values = [id, personId, instanceId, environment ?? null, event, enabled];
      const result = input.id
        ? await this.pool.query(
          `UPDATE ${this.q('notification_rules')} SET environment = $4, event = $5, enabled = $6, active_since = now()
           WHERE id = $1 AND person_id = $2 AND instance_id = $3 AND EXISTS (${allowed}) RETURNING *`, values,
        )
        : await this.pool.query(
          `INSERT INTO ${this.q('notification_rules')} (id, person_id, instance_id, environment, event, enabled)
           SELECT $1, $2, $3, $4, $5, $6 WHERE EXISTS (${allowed}) RETURNING *`, values,
        );
      const row = result.rows[0];
      return row ? this.asNotificationRule(row) : err({ code: 'not-found', what: 'app, environment, or notification rule', id: input.id ?? instanceId });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') return err({ code: 'conflict', reason: 'This event already has a rule for that environment' });
      throw error;
    }
  }

  async listNotificationRules(personId: string): Promise<NotificationRule[]> {
    const result = await this.pool.query(
      `SELECT rule.* FROM ${this.q('notification_rules')} AS rule
       JOIN ${this.q('instances')} AS app ON app.id = rule.instance_id
       JOIN ${this.q('team_members')} AS member ON member.team_id = app.team_id AND member.person_id = rule.person_id
       WHERE rule.person_id = $1 ORDER BY rule.created_at, rule.id`, [personId],
    );
    return values(result.rows.map((row) => this.asNotificationRule(row)));
  }

  async removeNotificationRule(personId: string, instanceId: string, id: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM ${this.q('notification_rules')} WHERE id = $1 AND person_id = $2 AND instance_id = $3`, [id, personId, instanceId],
    );
    return result.rowCount === 1;
  }

  async getNotificationEmailPreference(personId: string): Promise<NotificationEmailPreference | undefined> {
    const { rows } = await this.pool.query(
      `SELECT * FROM ${this.q('notification_email_preferences')} WHERE person_id = $1`, [personId],
    );
    const row = rows[0];
    if (row) return { personId, issuer: String(row.issuer), subject: String(row.subject), enabledAt: iso(row.enabled_at) };
  }

  async setNotificationEmailPreference(personId: string, preference: Omit<NotificationEmailPreference, 'personId'> | null) {
    if (!preference) {
      await this.pool.query(`DELETE FROM ${this.q('notification_email_preferences')} WHERE person_id = $1`, [personId]);
      return true;
    }
    const result = await this.pool.query(
      `INSERT INTO ${this.q('notification_email_preferences')} AS previous (person_id, issuer, subject, enabled_at)
       SELECT person_id, issuer, subject, $4::timestamptz FROM ${this.q('identities')}
       WHERE person_id = $1 AND issuer = $2 AND subject = $3
       ON CONFLICT (person_id) DO UPDATE SET issuer = excluded.issuer, subject = excluded.subject, enabled_at =
         CASE WHEN previous.issuer = excluded.issuer AND previous.subject = excluded.subject
         THEN previous.enabled_at ELSE excluded.enabled_at END`,
      [personId, preference.issuer, preference.subject, preference.enabledAt],
    );
    return result.rowCount === 1;
  }

  async leaseNotificationEmails(issuer: string, now: string): Promise<NotificationEmailDelivery[]> {
    const leaseId = newId('lease');
    const { rows } = await this.pool.query(
      `WITH matches AS (
         SELECT DISTINCT ON (audit.seq, preference.person_id)
           audit.id AS audit_id, audit.at, audit.detail->>'environment' AS environment,
           preference.person_id, preference.subject, preference.enabled_at,
           app.id AS instance_id, app.team_id, rule.event
         FROM ${this.q('notification_email_preferences')} AS preference
         JOIN ${this.q('notification_rules')} AS rule ON rule.person_id = preference.person_id AND rule.enabled
         JOIN ${this.q('instances')} AS app ON app.id = rule.instance_id
         JOIN ${this.q('team_members')} AS member ON member.team_id = app.team_id AND member.person_id = preference.person_id
         JOIN ${this.q('audit_log')} AS audit ON audit.target = app.id
         JOIN jsonb_to_recordset($4::jsonb) AS event(action text, event text, result text)
           ON event.action = audit.action AND event.event = rule.event
           AND (event.result IS NULL OR event.result = audit.detail->>'result')
         LEFT JOIN ${this.q('notification_email_deliveries')} AS delivery
           ON delivery.person_id = preference.person_id AND delivery.audit_id = audit.id
         WHERE preference.issuer = $1
           AND (rule.environment IS NULL OR rule.environment = audit.detail->>'environment')
           AND audit.at BETWEEN GREATEST(preference.enabled_at, rule.active_since, member.added_at, $2::timestamptz - interval '24 hours') AND $2
           AND (delivery.attempts IS NULL OR (delivery.attempts < 4 AND delivery.due_at <= $2))
         ORDER BY audit.seq, preference.person_id
         LIMIT 5
       ), leased AS (
         INSERT INTO ${this.q('notification_email_deliveries')} AS previous (person_id, audit_id, lease_id, attempts, due_at)
         SELECT person_id, audit_id, $3, 1, $2::timestamptz + interval '3 minutes' FROM matches
         ON CONFLICT (person_id, audit_id) DO UPDATE SET lease_id = excluded.lease_id,
           attempts = previous.attempts + 1, due_at = excluded.due_at
         WHERE previous.due_at <= $2 AND previous.attempts < 4
         RETURNING person_id, audit_id, attempts
       )
       SELECT matches.*, leased.attempts FROM matches JOIN leased USING (person_id, audit_id)`,
      [issuer, now, leaseId, JSON.stringify(notificationEvents)],
    );
    return rows.map((row) => ({
      auditId: String(row.audit_id), leaseId, attempts: Number(row.attempts),
      preference: { personId: String(row.person_id), issuer, subject: String(row.subject), enabledAt: iso(row.enabled_at) },
      instanceId: String(row.instance_id), teamId: String(row.team_id),
      event: row.event as NotificationRule['event'], at: iso(row.at),
      ...(typeof row.environment === 'string' ? { environment: row.environment } : {}),
    }));
  }

  async settleNotificationEmail(delivery: Pick<NotificationEmailDelivery, 'auditId' | 'leaseId' | 'preference'>, retryAt: string | null) {
    await this.pool.query(
      `UPDATE ${this.q('notification_email_deliveries')} SET due_at = $4
       WHERE person_id = $1 AND audit_id = $2 AND lease_id = $3`,
      [delivery.preference.personId, delivery.auditId, delivery.leaseId, retryAt],
    );
  }

  private asNotificationRule(row: Row): StoreResult<NotificationRule> {
    const rule = admit(NotificationRuleSchema, {
      id: row.id, instanceId: row.instance_id, event: row.event, enabled: row.enabled, createdAt: iso(row.created_at),
      ...(row.environment === null ? {} : { environment: row.environment }),
    }, 'notification rule row');
    return rule.accepted ? ok(rule.value) : err({ code: 'conflict', reason: rule.reason });
  }

  async close(): Promise<void> {
    if (!this.closing) {
      this.closed = true;
      this.ready = false;
      this.closing = Promise.all([this.pool.end(), this.releaseExecutionPool.end()]).then(() => undefined);
    }
    return this.closing;
  }
}
