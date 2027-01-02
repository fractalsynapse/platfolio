import { marketplacePaidThrough, monthlyCoverage, updateMarketplaceCoverage, type MarketplaceCoverageStatus, type MarketplaceCoverageInvoice } from './marketplace-coverage-billing.ts';
import { feedbackFileLimit, type StagedSupportFile, type SupportFileScope, type SupportFileUpload } from './support-attachment.ts';
import type { ContributorRecognition, ContributorRecognitionProfile, ContributorRecognitionResult, ContributorRecognitionScope,
  ContributorRecognitionUpdate } from './contributor-recognition.ts';
import { memoryServerRunners } from './server-runner-store.ts';
import { memoryIntegrationState } from './integration-state.ts';
import { memorySpokePackages } from './memory-spoke-packages.ts';
import type { MarketplacePairing } from './marketplace-pairing.ts';
import { effectiveCoverage, nextCoverageGrant, publisherCoverage, type CoverageChange,
  type CoverageScope, type SavedCoverageGrant } from './marketplace-coverage.ts';
import { initialMarketplaceListingRevision, marketplaceListingDecisionRevision, type ApprovedHubMarketplacePublication, type ApprovedHubMarketplaceSelection, type TaggedComposeAutomation, type ApprovedMarketplacePublication, type ApprovedMarketplaceResult,
  type ApprovedMarketplaceSelection, type MarketplaceListingScope, type MarketplaceListingAvailabilityChange } from './marketplace-publication.ts';
import { memoryNotificationInbox } from './memory-notification-inbox.ts';
import { deploymentInboxSignal, type NotificationInbox } from './notification-inbox.ts';
import { sameAcquisitionRequest, SpokeAcquiredReleaseSchema, SpokeAcquisitionRequestSchema,
  type SpokeAcquiredRelease, type SpokeAcquisitionRequest, type SpokeAcquisitionReservation, type SpokeRetentionOperation } from './spoke-acquisition.ts';
import { AppEnvironmentDraftSchema, appEnvironmentReplay, mergeAppEnvironmentWrite, type AppEnvironmentCreate, type AppEnvironmentDraft,
  type AppEnvironmentWrite, type AppEnvironmentWriteResult } from './app-environment.ts';
import { AppDraftSchema, appDraftDefinitionDigest, type AppDraft } from './app-draft.ts';
import { appDeploymentInProgress, appRemovalFencesBindings, AppDeploymentRecordSchema, queuedAppDeployment, type AppDeploymentAddress,
  type AppDeploymentIntent, type AppDeploymentRecord, type AppDeploymentScope, type AppWorkEntry, type AppWorkWindow } from './app-deployment.ts';
import { activeBuild, AppBuildSchema, queuedBuild, sameBuild, type AppBuild, type AppBuildIntent } from './app-build.ts';
import type { PublicationDraftRecord } from './spoke-publication-draft.ts';
import type { MarketplaceReauthorizationRequest, MarketplaceReauthorizationRedemption } from './marketplace-reauthorization.ts';
import type { FeedbackCredit, ProposalDeliveryStep, ProposalMilestone, ProposalNotice, SupportContact } from './proposal-delivery.ts';
import { ballotValue, checkProposalBallot, sortProposals, type ProposalBallotActor, type ProposalBallotInput, type ProposalReview, type ProposalStatus, type RankedProposal } from './proposal-voting.ts';
import type { PublicProposalEdition, PublicProposalEditionInput } from './public-proposal-edition.ts';
import { compareSupportQueue, supportInputId, type SupportCase, type SupportGrant, type SupportProposal, type SupportReportRecord, type SupportWork } from './support.ts';
import { developmentCycle, DevelopmentAllocationSchema, DevelopmentContributorProfileSchema, DevelopmentPeriodSchema, DevelopmentPriceSchema, DevelopmentSubscriptionSchema,
  type DevelopmentAllocation, type DevelopmentContributorProfile, type DevelopmentPeriod, type DevelopmentPrice, type DevelopmentSubscription } from './development-subscription.ts';
import type { HubSignInTrust } from './persistence.ts';
import type { HubLinkContinuation, HubLinkRecords } from './hub-link.ts';
import { isDeepStrictEqual } from 'node:util';
import { ineligibleSharedFollows, staleProfile, type PersonProfile, type PersonProfileWrite, type ProfileAvatar, type ProfileSnapshot } from './person-profile.ts';
import { initialTeamPresentation, lastOwnerRequired, pendingTeamInvitation, staleMembership, staleTeamProfile,
  type TeamDirectoryEntry, type TeamInvitationWrite, type TeamMemberChangeProof, type TeamPresentation, type TeamProfileUpdate, type TeamSeed } from './team-directory.ts';
import { MarketplaceOfferRevisionSchema, marketplaceOfferRevisionAudit, marketplaceOfferAnchor, type MarketplaceOfferRevision } from './marketplace-offer.ts';
import { applyMarketplacePayment, marketplaceQuoteMatches, marketplaceCheckoutAccess, marketplaceConnectFee, MarketplaceCheckoutInputSchema, marketplaceOrderAudit, marketplaceOrderOpen,
  marketplaceOrderProject, marketplaceOrderTerm, MarketplacePaymentObservationSchema, marketplacePaymentRef, type MarketplaceCheckoutInput,
  type MarketplaceOrder, type MarketplaceOrderRecord, type MarketplacePaymentEvent, type MarketplacePaymentObservation,
  type MarketplacePaymentWork, type MarketplaceSellerBinding } from './marketplace-order.ts';
import { randomUUID } from 'node:crypto';
import { MarketplaceRecoveryCheckpointSchema, sameRecoverySelection, type MarketplaceRecoveryCheckpoint } from './marketplace-recovery.ts';
import {
  marketplacePlatformDescriptorDigest, MarketplacePlatformDescriptorSchema, MarketplacePublisherPlatformSchema, RetainedCatalogReleaseSchema,
  type MarketplaceCatalogPublication, type RetainedCatalogRelease, type CatalogRecoveryResult, type MarketplacePlatformAcquisition, type MarketplacePlatformAcquisitionInput, type MarketplacePlatformAcquisitionRecord, type MarketplacePlatformAlias,
  type MarketplacePlatformCreation, type MarketplacePlatformDescriptor, type MarketplacePublisherPlatform, type MarketplaceReleasePublication,
} from './marketplace-release.ts';
import { MarketplaceInstallRecordSchema, matchesMarketplaceRelease, type VerifiedMarketplaceInstall } from './marketplace-install.ts';
import { InstallationJournalSchema, type InstallationJournal } from './installation-journal.ts';
import type { StoredWorkspaceReview, WorkspaceReviewRef, WorkspaceReviews } from './workspace-review.ts';
import { AppDomainExecutionSchema } from './app-domain.ts';
import { AppHealthExecutionSchema } from './app-health.ts';
import { AppAccessExecutionSchema } from './app-access-authority.ts';
import { memoryWorkerProcessingReports } from './worker-processing.ts';
import { buildTeamActivity, deploymentTeamActivity, reviewTeamActivity, teamActivityAction, type TeamActivityQuery,
  type TeamActivityWrite } from './team-activity.ts';
import { setupExecutionScope, type SetupAction, type SetupOperation, type SetupOperationInput, type SetupPreference } from './setup-operation.ts';
import { memoryPersonalNotifications, type PersonalNotifications } from './personal-notifications.ts';
import { z } from 'zod';
import { IdentityClientTargetSchema, type IdentityClientTarget } from './shared-identity-execution.ts';
import type { Attestation } from './attestation.ts';
import { AttestationRecordSchema, AuditEntrySchema, BindingRecordSchema, CapabilityOfferSchema, CapabilityShareSchema, IdentitySchema, PersonSchema, TeamMemberSchema, DispatchRecordSchema, InstanceEnvironmentStateSchema, InstanceSchema, InvitationSchema, ProviderConnectionSchema, RepoConnectionSchema, TeamSchema, newId,
  HostedStarterSchema, NotificationRuleSchema, rollupState, type NewNotificationRule, type NotificationRule, type HostedStarter, type NewHostedStarter, type HostedAppCheck,
  ArtifactRecordSchema,
  type ArtifactRecord, type AttestationRecord, type AuditEntry, type BindingRecord, type CapabilityOffer, type CapabilityShare, type NewBinding, type NewCapabilityOffer, type NewCapabilityShare, type DispatchRecord, type Instance, type InstanceEnvironmentState, type Invitation, type NewInvitation, type ProviderConnection, type RepoConnection, type Store, type StoreError, type NewInstance, type StoreResult, type Team, type TeamMember, type TeamRole, type Identity, type Person } from './persistence.ts';
import { reasonOf } from './persistence.ts';
import { memoryAppCheckpoints } from './app-checkpoint-journal.ts';
import { memoryRegistryHandovers } from './registry-handover-store.ts';
import { memoryServiceDrafts } from './service-drafts.ts';
import { memoryServiceAdvertisements } from './service-advertisements.ts';
import { memoryServiceRelay } from './memory-service-relay.ts';
import { memorySpokeServiceRequests } from './memory-spoke-service-requests.ts';
import { memoryTeamBackupPolicy } from './team-backup-policy.ts';
import { normaliseEmail, normaliseName, SLUG_MESSAGE, SLUG_PATTERN } from './persistence.ts';
import { checkAttestationPolicy } from './dispatch-policy.ts';
import { nextAppCheck } from './hosted-availability.ts';
import { notificationEventFor } from './notification-events.ts';
import type { MarketplaceInstallation, NotificationEmailDelivery, NotificationEmailPreference } from './persistence.ts';
import { CONTRACT_VERSION } from './generated/contract-version.ts';
import { MarketplaceReleasePinSchema, MarketplaceReleaseUpdateRecordSchema, releaseEvidenceMatches, releaseUpdateConflict,
  type MarketplaceReleasePin, type MarketplaceReleaseUpdateRecord } from './marketplace-release-update.ts';

/**
 * The in-memory implementation of `Store` -- the second implementation that makes the interface a claim
 * instead of a guess (docs/design/10 OD8), and the reason `Store` reads like the domain rather than like SQL.
 *
 * Two obligations it takes seriously because a database gets them for free and a Map does not:
 * - **copies on the way in and out**, so no caller can mutate another's view through a live reference;
 * - **refusal as a value**, not an exception, so a bad write cannot abort the controller loop that made it.
 */

const ok = <T>(value: T): StoreResult<T> => ({ ok: true, value });
const err = (e: StoreError): StoreResult<never> => ({ ok: false, ...e });
const copy = <T>(value: T): T => structuredClone(value);

function holdsFirstDeployment(record: AppDeploymentRecord) {
  return record.action === 'deploy' && !record.previous &&
    (appDeploymentInProgress(record) || record.state === 'succeeded');
}

function deploymentConflicts(candidate: AppDeploymentRecord, records: Iterable<AppDeploymentRecord>) {
  return [...records].some((record) => record.id !== candidate.id && record.appId === candidate.appId &&
    record.environment === candidate.environment &&
    (appDeploymentInProgress(candidate) && appDeploymentInProgress(record) ||
      holdsFirstDeployment(candidate) && holdsFirstDeployment(record)));
}

/** Validate and copy in one step; a rejected write comes back as a typed refusal. */
function admit<T>(schema: z.ZodType<T>, value: unknown, label: string): { accepted: true; value: T } | { accepted: false; reason: string } {
  const parsed = schema.safeParse(value);
  if (!parsed.success) return { accepted: false, reason: `${label} is not admissible: ${parsed.error.issues.map((i) => `${i.path.join('.') || '<root>'} ${i.message}`).join('; ')}`.slice(0, 240) };
  return { accepted: true, value: copy(parsed.data) };
}

export interface MemoryStoreOptions {
  now?: () => string;
}

export class MemoryStore implements Store {
  readonly serverRunners = memoryServerRunners(async (team, person) => {
    const membership = await this.getTeamMember(team, person);
    return !this.closed && membership.ok && membership.value.role === 'owner';
  });

  readonly runtimeIntegrations = memoryIntegrationState();
  readonly spokePackages = memorySpokePackages((event) => this.appendAudit(event));
  readonly appCheckpoints = memoryAppCheckpoints();
  readonly registryHandovers = memoryRegistryHandovers(this, () => this.clock());
  readonly serviceDrafts = memoryServiceDrafts(this, () => this.clock());
  readonly serviceAdvertisements = memoryServiceAdvertisements((id) => this.closed ? undefined : this.marketplaceLinks.get(id));
  readonly serviceRequests = memorySpokeServiceRequests(this);
  private readonly pairingRows = new Map<string, MarketplacePairing>();
  readonly marketplacePairings: Store['marketplacePairings'] = {
    register: async (row, now) => {
      if (this.closed) return false;
      for (const [id, saved] of this.pairingRows) if (saved.expiresAt <= now) this.pairingRows.delete(id);
      if (this.pairingRows.has(row.id) || this.pairingRows.size >= 1000 ||
          [...this.pairingRows.values()].filter(({ spokeId }) => spokeId === row.spokeId).length >= 3) return false;
      this.pairingRows.set(row.id, copy(row));
      return true;
    },
    read: async (id, now) => {
      const row = this.pairingRows.get(id);
      return !this.closed && row && row.expiresAt > now ? copy(row) : undefined;
    },
    approve: async (id, approval, now) => {
      const owner = await this.getTeamMember(approval.teamId, approval.actorId);
      const row = this.pairingRows.get(id);
      if (this.closed || !owner.ok || owner.value.role !== 'owner' || !row || row.expiresAt <= now || row.approval) return false;
      row.approval = copy(approval);
      return true;
    },
    redeem: async (id, input) => {
      const approval = this.pairingRows.get(id)?.approval;
      if (!approval) return;
      const owner = await this.getTeamMember(approval.teamId, approval.actorId);
      const row = this.pairingRows.get(id);
      if (this.closed || !owner.ok || owner.value.role !== 'owner' || !row || row.expiresAt <= input.now ||
          approval.verifiedUntil <= input.now ||
          [...this.installationJournals.values()].some(({ projectId }) => projectId === row.spokeId)) return;
      const link = this.marketplaceLinks.get(row.spokeId);
      if (link) return !link.disconnected && link.teamId === approval.teamId && link.registryDigest === input.registryDigest
        ? row.sealedGrant : undefined;
      this.marketplaceLinks.set(row.spokeId, { teamId: approval.teamId, registryDigest: input.registryDigest, disconnected: false });
      row.sealedGrant = input.sealedGrant;
      return row.sealedGrant;
    },
  };
  readonly serviceRelay = memoryServiceRelay((id) => this.closed ? undefined : this.marketplaceLinks.get(id),
    (id) => this.serviceAdvertisements.publication(id), () => Date.parse(this.clock()));
  readonly teamBackupPolicy = memoryTeamBackupPolicy();
  private readonly personalSettings = memoryPersonalNotifications();
  private readonly inbox = memoryNotificationInbox(this, this.personalSettings);
  readonly personalNotifications: PersonalNotifications = {
    read: this.personalSettings.read,
    change: (request) => this.personalSettings.change(request, (personId, now) => {
      const { change } = request;
      this.inbox.wake(personId, now);
      if (change.action === 'unfollow') {
        const current = this.personProfiles.get(personId);
        if (current?.profile.sharedFollowIds?.includes(change.listingId)) {
          this.personProfiles.set(personId, { revision: current.revision + 1,
            profile: { ...current.profile, sharedFollowIds: current.profile.sharedFollowIds.filter((id) => id !== change.listingId) } });
        }
      }
    }),
  };
  readonly notificationInbox: NotificationInbox = this.inbox;
  readonly workerProcessingReports = memoryWorkerProcessingReports();
  private readonly appDeployments = new Map<string, AppDeploymentRecord>();
  private readonly appBuilds = new Map<string, AppBuild>();

  async reserveAppBuild(intent: AppBuildIntent) {
    const { teamId, actorId, appId, environment, requestKey, source, composeDigest, definitionCommit } = intent;
    const [app, environments] = await Promise.all([this.findAppDraft(teamId, { id: appId }), this.listAppEnvironments(teamId, appId)]);
    if (this.members.get(`${teamId}\u0000${actorId}`)?.role !== 'owner') return;
    const previous = [...this.appBuilds.values()].find((entry) => entry.teamId === teamId && entry.actorId === actorId && entry.requestKey === requestKey);
    if (previous) return sameBuild(previous, intent) ? copy(previous) : undefined;
    if (!environments.some(({ name }) => name === environment) || app?.compose?.digest !== composeDigest ||
      app.compose.repositorySource?.repository !== source.repository || app.compose.repositorySource.commit !== definitionCommit ||
      this.activeAppBuild(intent)) return;
    const record = queuedBuild(intent);
    this.appBuilds.set(record.id, record);
    this.recordTeamWork(buildTeamActivity(record));
    return copy(record);
  }

  private activeAppBuild({ id, appId, environment }: Pick<AppBuild, 'id' | 'appId' | 'environment'>) {
    return [...this.appBuilds.values()].some((entry) => entry.id !== id && entry.appId === appId &&
      entry.environment === environment && activeBuild(entry.state));
  }

  async readAppBuild(id: string) {
    const row = this.appBuilds.get(id);
    return row && copy(row);
  }

  async findVerifiedAppBuild(scope: Parameters<Store['findVerifiedAppBuild']>[0]) {
    const { teamId, appId, environment, pinDigest, prepared } = scope;
    const found = [...this.appBuilds.values()].filter((entry) => entry.teamId === teamId && entry.appId === appId &&
      entry.environment === environment && entry.pinDigest === pinDigest && entry.state === 'succeeded' &&
      (!prepared || entry.source.tag === prepared.tag && entry.source.commit === entry.definitionCommit &&
        entry.verifiedArtifacts && entry.preparation && prepared.entries.every(({ service, source }) =>
          entry.preparation?.entries.some((image) => image.service === service && image.source === source))))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id))[0];
    return found && copy(found);
  }

  async pendingAppBuilds(teamId: string, at: string) {
    return [...this.appBuilds.values()].filter((entry) => entry.teamId === teamId && entry.state !== 'uncertain' &&
      (activeBuild(entry.state) || entry.state === 'awaiting_artifacts' &&
        (entry.artifactReport || entry.preparation?.entries.every(({ source }) => source !== 'build'))) && entry.nextCheck <= at)
      .sort((a, b) => a.nextCheck.localeCompare(b.nextCheck) || a.id.localeCompare(b.id)).slice(0, 20).map(copy);
  }

  async writeAppBuild(next: AppBuild) {
    const record = AppBuildSchema.parse(next);
    const current = this.appBuilds.get(record.id);
    if (!current || current.revision + 1 !== record.revision || activeBuild(record.state) && this.activeAppBuild(record)) return;
    this.appBuilds.set(record.id, record);
    this.recordTeamWork(buildTeamActivity(record, current.state));
    return copy(record);
  }

  async reserveAppDeployment(intent: AppDeploymentIntent) {
    const { id, teamId, actorId, appId, environment, approvalId, mappingRevision, action, previous } = intent;
    const approval = await this.readWorkspaceReview(id, actorId);
    if (!approval || approval.teamId !== teamId || approval.approvalId !== approvalId) return;
    const saved = this.appDeployments.get(id);
    if (saved) return copy(saved);
    const current = (await this.listAppEnvironments(teamId, appId)).find(({ name }) => name === environment);
    const review = approval.document as { kind?: string; mappingRevision?: string; previousDeploymentId?: string; unusedEnvironmentRemoval?: true;
      plan?: { action: string; scope: { appId?: string; environment?: string } } };
    if (Date.parse(approval.expiresAt) <= Date.parse(this.clock()) || current?.revision !== mappingRevision ||
      review.kind !== 'deployment' || review.mappingRevision !== mappingRevision || review.plan?.action !== action ||
      review.previousDeploymentId !== previous || this.members.get(teamId + '\u0000' + actorId)?.role !== 'owner' ||
      review.plan?.scope.appId !== appId || review.plan.scope.environment !== environment) return;
    const existing = this.appDeployments.get(id);
    if (existing) return copy(existing);
    if (action === 'deploy' && this.appRemovalFence(appId, environment)) return;
    const used = action === 'remove' && !previous && (review.unusedEnvironmentRemoval !== true ||
      [...this.appDeployments.values()].some(record => record.appId === appId && record.environment === environment &&
        (record.state !== 'failed' && record.state !== 'cancelled' || record.attempts > 0)));
    if (used || (previous ? this.currentAppDeployment(intent)?.id !== previous : action !== 'deploy' && action !== 'remove')) return;
    const record = queuedAppDeployment(intent);
    if (intent.inviteFirstAdministrator) record.firstAdministrator = 'pending';
    if (deploymentConflicts(record, this.appDeployments.values())) return;
    this.appDeployments.set(id, record);
    this.recordTeamWork(deploymentTeamActivity(record));
    return copy(record);
  }

  async readAppDeployment(id: string) {
    const record = this.appDeployments.get(id);
    return record && copy(record);
  }

  private currentAppDeployment({ teamId, appId, environment }: AppDeploymentScope) {
    return [...this.appDeployments.values()].filter((entry) => entry.teamId === teamId && entry.appId === appId &&
      entry.environment === environment && entry.state === 'succeeded')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))[0];
  }

  async latestAppDeployment(scope: AppDeploymentScope) {
    const current = this.currentAppDeployment(scope);
    return current && copy(current);
  }

  async listAppWork({ teamId, personId, appId, environment, states, before, limit, reviews }: AppWorkWindow): Promise<AppWorkEntry[]> {
    const member = this.members.get(teamId + '\u0000' + personId);
    if (!member) return [];
    const inScope = (entry: Pick<AppWorkEntry, 'appId' | 'environment' | 'createdAt' | 'id'>) =>
      (!appId || entry.appId === appId) && (!environment || entry.environment === environment) &&
      (!before || entry.createdAt < before.createdAt || (entry.createdAt === before.createdAt && entry.id < before.id));
    const selected = (entries: Iterable<AppBuild | AppDeploymentRecord>, kind: AppWorkEntry['kind']) =>
      [...entries].filter((entry) => entry.teamId === teamId && inScope(entry) && (!states || states.includes(entry.state)))
        .map(({ id, appId, environment, createdAt }) => ({ id, appId, environment, createdAt, kind }));
    const pending = reviews && member.role === 'owner' ? [...this.workspaceReviews.values()].flatMap((row): AppWorkEntry[] => {
      if (row.teamId !== teamId || row.actorId !== personId || row.completedAt ||
          Date.parse(row.expiresAt) <= Date.parse(reviews.now) || this.appDeployments.has(row.id)) return [];
      const document = row.document as { kind?: string; plan?: { scope?: { teamId?: string; installationId?: string; appId?: string; environment?: string } } };
      const scope = document.plan?.scope;
      if (document.kind !== 'deployment' || scope?.installationId !== reviews.installationId || scope.teamId !== teamId ||
          !scope.appId || !scope.environment) return [];
      const createdAt = this.workspaceReviewCreation.get(row.id)!;
      const entry = { id: row.id, appId: scope.appId, environment: scope.environment, createdAt, kind: 'review' as const };
      return inScope(entry) ? [entry] : [];
    }) : [];
    return [...selected(this.appDeployments.values(), 'deployment'), ...selected(this.appBuilds.values(), 'build'), ...pending]
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id)).slice(0, limit);
  }

  async readAppDeploymentEvidence({ id, teamId, appId, environment, personId }: AppDeploymentAddress) {
    const record = this.appDeployments.get(id);
    const review = this.workspaceReviews.get(id);
    if (!record || !review || record.teamId !== teamId || record.appId !== appId || record.environment !== environment ||
      !this.members.has(`${teamId}\u0000${personId}`)) return;
    return { record: copy(record), review: copy(review.document) };
  }

  async pendingAppDeployments(teamId: string) {
    return [...this.appDeployments.values()].filter((entry) =>
      entry.teamId === teamId && (entry.state === 'queued' || entry.state === 'applying' ||
        entry.state === 'succeeded' && entry.firstAdministrator === 'pending'))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id)).slice(0, 20).map(copy);
  }

  async writeAppDeployment(next: AppDeploymentRecord) {
    const record = AppDeploymentRecordSchema.parse(next);
    const current = this.appDeployments.get(record.id);
    if (!current || current.teamId !== record.teamId || current.appId !== record.appId || current.action !== record.action ||
      current.environment !== record.environment || record.revision !== current.revision + 1) return;
    if (deploymentConflicts(record, this.appDeployments.values())) return;
    this.appDeployments.set(record.id, record);
    this.recordTeamWork(deploymentTeamActivity(record, current.state));
    const app = this.appDrafts.get(record.appId);
    const signal = app && deploymentInboxSignal(record, current.state, app.kind);
    if (signal) await this.inbox.publish(signal);
    return copy(record);
  }

  withAppDeploymentExecution<T>(appId: string, execute: () => Promise<T>): Promise<T | undefined> {
    return this.withMarketplaceReleaseExecution('app-deployment/' + appId, execute);
  }

  async hasAppRemovalFence(appId: string, environment?: string) {
    return this.appRemovalFence(appId, environment);
  }

  private appRemovalFence(appId: string, environment?: string) {
    return [...this.appDeployments.values()].some((entry) => entry.appId === appId &&
      (environment === undefined || entry.environment === environment) && appRemovalFencesBindings(entry));
  }

  async hasAppRemovalDependants(appId: string, environment: string) {
    return [...this.bindings.values()].some(({ providerInstanceId }) => providerInstanceId === appId) ||
      this.identityClients.has(appId + '\u0000' + environment) || await this.serviceRequests.hasPlacement(appId, environment);
  }
  readonly driver = 'memory';
  private readonly appDrafts = new Map<string, AppDraft>();
  private readonly appEnvironments = new Map<string, AppEnvironmentDraft>();
  private readonly appEnvironmentEdits = new Map<string, AppEnvironmentCreate>();
  private readonly managedUpdateRetries = new Set<string>();
  private readonly managedUpdateReads = new Map<string, number>();
  private readonly installationJournals = new Map<string, InstallationJournal>();
  private readonly workspaceReviews = new Map<string, StoredWorkspaceReview>();
  private readonly workspaceReviewCreation = new Map<string, string>();
  private readonly setupOperations = new Map<string, SetupOperation>();
  private readonly setupPreferences = new Map<string, Map<string, SetupPreference>>();
  private readonly marketplaceLinks = new Map<string, {
    teamId: string;
    disconnected: boolean;
    enrollment?: { digest: string; expiresAt: string };
    reauthorization?: MarketplaceReauthorizationRequest;
    registryDigest?: string;
  }>();
  private readonly teams = new Map<string, Team>();
  private readonly teamProfiles = new Map<string, TeamPresentation>();
  private readonly personProfiles = new Map<string, ProfileSnapshot>();
  private readonly profileAvatars = new Map<string, ProfileAvatar>();
  private readonly profileMutations = new Map<string, { contentHash: string; result: ProfileSnapshot }>();
  private readonly teamProfileRevisions = new Map<string, number>();
  private readonly teamProfileMutations = new Map<string, { contentHash: string; result: TeamDirectoryEntry }>();
  private readonly teamCreationHashes = new Map<string, string>();
  private readonly replacedInvitations = new Map<string, string>();
  private readonly invitationMailAttempts = new Set<string>();
  private readonly memberRevisions = new Map<string, string>();
  private readonly memberMutations = new Map<string, { contentHash: string; result: TeamMember }>();
  private readonly notificationRules = new Map<string, { personId: string; rule: NotificationRule; activeSince: string }>();
  private readonly notificationEmail = new Map<string, NotificationEmailPreference>();
  private readonly notificationDeliveries = new Map<string, { leaseId: string; attempts: number; dueAt: string | null }>();
  private readonly hostedChecks = new Map<string, HostedAppCheck>();
  private readonly hostedStarters = new Map<string, HostedStarter>();
  private readonly instances = new Map<string, Instance>();
  private readonly marketplaceReceipts = new Map<string, MarketplacePlatformAcquisition>();
  private readonly marketplaceReleasePins = new Map<string, MarketplaceReleasePin>();
  private readonly marketplaceRecoveryCheckpoints = new Map<string, Map<string, MarketplaceRecoveryCheckpoint>>();
  private readonly marketplaceReleaseUpdates = new Map<string, MarketplaceReleaseUpdateRecord>();
  private readonly marketplaceReleaseExecutions = new Set<string>();
  private readonly repos = new Map<string, RepoConnection>();
  private readonly providers = new Map<string, ProviderConnection>();
  private readonly dispatches = new Map<string, DispatchRecord>();
  private readonly invitations = new Map<string, Invitation>();
  private readonly envStates = new Map<string, InstanceEnvironmentState>();
  private readonly plans = new Map<string, { instanceId: string; planHash: string; plan: unknown }>();
  /** One current artifact per `<instanceId>/<service>` (D54) -- newest report wins. */
  private readonly artifacts = new Map<string, ArtifactRecord>();
  private readonly persons = new Map<string, Person>();
  private readonly identities = new Map<string, Identity>();
  private readonly hubSignIn = new Map<string, HubSignInTrust>();
  private readonly hubLinks = new Map<string, HubLinkContinuation>();
  readonly hubLinkRecords: HubLinkRecords = {
    reserveHubLink: async (input, now) => {
      for (const [id, row] of this.hubLinks) if (row.expiresAt <= now) this.hubLinks.delete(id);
      const active = [...this.hubLinks.values()].filter(({ personId }) => personId === input.personId);
      const previous = active.find(({ key }) => key === input.key);
      if (previous) return copy(previous);
      if (active.length >= 8) return;
      this.hubLinks.set(input.id, copy(input));
      return copy(input);
    },
    prepareHubLink: async (id, personId, attempt, now) => {
      const row = this.hubLinks.get(id);
      if (!row || row.personId !== personId || row.expiresAt <= now || row.attempt && row.attempt.key !== attempt.key) return;
      row.attempt ??= copy(attempt);
      return copy(row);
    },
    takeHubLink: async (state, personId, issuer, now) => {
      const row = [...this.hubLinks.values()].find((entry) => entry.personId === personId && entry.expiresAt > now &&
        entry.attempt?.state === state && entry.attempt.issuer === issuer);
      if (!row) return;
      this.hubLinks.delete(row.id);
      return copy(row);
    },
  };

  withHubIdentityExecution<T>(teamId: string, execute: () => Promise<T>): Promise<T | undefined> {
    return this.withMarketplaceReleaseExecution('hub-identity/' + teamId, execute);
  }
  private readonly members = new Map<string, TeamMember>();
  private readonly offers = new Map<string, CapabilityOffer>();
  private readonly shares = new Map<string, CapabilityShare>();
  private readonly bindings = new Map<string, BindingRecord>();
  private readonly identityClients = new Map<string, IdentityClientTarget>();
  private readonly attestations = new Map<string, AttestationRecord>();
  private readonly auditLog: AuditEntry[] = [];
  private readonly clock: () => string;
  private closed = false;

  constructor(options: MemoryStoreOptions = {}) {
    this.clock = options.now ?? (() => new Date().toISOString());
  }

  private readonly supportGrants = new Map<string, SupportGrant>();
  private readonly supportReports = new Map<string, SupportReportRecord>();
  private readonly supportProposals = new Map<string, Map<string, SupportProposal>>();
  private readonly supportCases = new Map<string, SupportCase>();
  private readonly supportWork = new Map<string, SupportWork>();

  private readonly proposalBallots = new Map<string, { projectId: string; actor: ProposalBallotActor; input: ProposalBallotInput; castBy?: string }>();
  private readonly proposalStatuses = new Map<string, ProposalStatus>();
  private readonly proposalReviews = new Map<string, ProposalReview[]>();

  private readonly supportContacts = new Map<string, SupportContact>();
  private readonly feedbackCredits = new Map<string, FeedbackCredit>();
  private readonly creditLinks = new Map<string, Set<string>>();
  private readonly confirmedProjections = new Set<string>();
  private readonly proposalDelivery = new Map<string, ProposalDeliveryStep[]>();
  private readonly proposalMilestones = new Map<string, { projectId: string; proposalId: string; milestone: ProposalMilestone; noticesScheduled?: boolean }>();
  private readonly proposalNotices = new Map<string, { value: ProposalNotice; due: string; done: boolean; sentAt?: string }>();

  private readonly supportEmbedOrigins = new Map<string, { revision: number; origins: string[] }>();

  async getSupportEmbedOrigins(projectId: string) { return copy(this.supportEmbedOrigins.get(projectId)); }

  async saveSupportEmbedOrigins(projectId: string, revision: number, origins: string[]) {
    if ((this.supportEmbedOrigins.get(projectId)?.revision ?? 0) !== revision) return false;
    this.supportEmbedOrigins.set(projectId, { revision: revision + 1, origins: [...origins] });
    return true;
  }

  async getSupportContact(projectId: string, reporter: string) {
    return copy(this.supportContacts.get(JSON.stringify([projectId, reporter])));
  }

  async putSupportContact(projectId: string, reporter: string, value: SupportContact) {
    this.supportContacts.set(JSON.stringify([projectId, reporter]), copy(value));
  }

  async getFeedbackCredit(projectId: string, id: string) {
    return copy(this.feedbackCredits.get(JSON.stringify([projectId, id])));
  }

  async reserveFeedbackCredit(projectId: string, value: FeedbackCredit, now: string) {
    const key = JSON.stringify([projectId, value.id]);
    const prior = this.feedbackCredits.get(key);
    if (prior) return prior.personId === value.personId && prior.actorId === value.actorId &&
      prior.credits === value.credits && !prior.released;
    const ballot = this.proposalBallotValue(projectId, { kind: value.actorKind, id: value.actorId }, now);
    if (ballot.cycleStart !== value.cycleStart || ballot.available < value.credits) return false;
    this.feedbackCredits.set(key, copy(value));
    return true;
  }

  async settleFeedbackCredit(projectId: string, id: string, now: string, proposalId?: string) {
    const key = JSON.stringify([projectId, id]);
    const prior = this.feedbackCredits.get(key);
    if (!prior || prior.released || prior.proposalId) return copy(prior);
    const ballot = this.proposalBallotValue(projectId, { kind: prior.actorKind, id: prior.actorId }, now);
    if (ballot.cycleStart !== prior.cycleStart || !ballot.capacity) return copy(prior);
    if (proposalId && !this.supportProposals.get(projectId)?.has(proposalId)) return copy(prior);
    const next = proposalId ? { ...prior, proposalId } : { ...prior, released: true };
    this.feedbackCredits.set(key, next);
    return copy(next);
  }

  async trackFeedbackCredit(projectId: string, reportId: string) {
    const links = this.creditLinks.get(projectId) ?? new Set<string>();
    links.add(reportId);
    this.creditLinks.set(projectId, links);
  }

  async listTrackedFeedbackCredits(projectId: string) {
    return [...(this.creditLinks.get(projectId) ?? [])];
  }

  async untrackFeedbackCredit(projectId: string, reportId: string) {
    this.creditLinks.get(projectId)?.delete(reportId);
  }

  async listProposalReporters(projectId: string, id: string) {
    return [...new Set([...this.supportReports.values()].filter(report => report.projectId === projectId &&
      report.published && report.proposalRef === id).map(report => report.reporter))];
  }

  async listProposalVoters(projectId: string, id: string) {
    const people = new Set<string>();
    const add = (kind: 'person' | 'team', actorId: string) => {
      if (kind === 'person') people.add(actorId);
      else for (const member of this.members.values()) {
        if (member.teamId === actorId && member.role === 'owner') people.add(member.personId);
      }
    };
    for (const ballot of this.proposalBallots.values()) {
      if (ballot.projectId !== projectId || !ballot.input.allocations.some(item => item.proposalId === id)) continue;
      if (ballot.castBy) people.add(ballot.castBy);
      else add(ballot.actor.kind, ballot.actor.id);
    }
    for (const [key, credit] of this.feedbackCredits) {
      if (JSON.parse(key)[0] === projectId && credit.proposalId === id) people.add(credit.personId);
    }
    return [...people];
  }

  async listPendingProposalDelivery(projectId: string) {
    const pending = [];
    for (const [key, events] of this.proposalDelivery) {
      const [project, proposalId] = JSON.parse(key) as [string, string];
      if (project !== projectId) continue;
      for (const event of events) {
        if (['start', 'stage', 'request-changes', 'publish'].includes(event.action) && !this.confirmedProjections.has(JSON.stringify([projectId, event.id]))) {
          pending.push({ proposalId, event: copy(event) });
        }
      }
    }
    return pending;
  }

  async confirmProposalProjection(projectId: string, eventId: string) {
    this.confirmedProjections.add(JSON.stringify([projectId, eventId]));
  }

  async listProposalDelivery(projectId: string, id: string) {
    return copy(this.proposalDelivery.get(JSON.stringify([projectId, id])) ?? []);
  }

  async saveProposalDelivery(projectId: string, id: string, event: ProposalDeliveryStep) {
    const key = JSON.stringify([projectId, id]);
    const history = this.proposalDelivery.get(key) ?? [];
    if (event.revision !== history.length || history.some(item => item.id === event.id)) return false;
    this.proposalDelivery.set(key, [...history, copy(event)]);
    return true;
  }

  async saveProposalMilestone(projectId: string, id: string, milestone: ProposalMilestone) {
    if (!this.supportProposals.get(projectId)?.has(id)) return false;
    const key = JSON.stringify([projectId, id, milestone.state]);
    const known = this.proposalMilestones.get(key);
    if (milestone.phase) {
      if (!known || !milestone.phaseAt || known.milestone.at > milestone.phaseAt) return false;
      if (this.proposalMilestones.has(JSON.stringify([projectId, id, 'delivered'])) ||
          (known.milestone.phaseAt && known.milestone.phaseAt >= milestone.phaseAt)) return true;
      known.milestone = { ...known.milestone, phase: milestone.phase, phaseAt: milestone.phaseAt };
      return true;
    }
    if (known) {
      const { phase: _phase, phaseAt: _phaseAt, ...saved } = known.milestone;
      return isDeepStrictEqual(saved, milestone);
    }
    const start = this.proposalMilestones.get(JSON.stringify([projectId, id, 'in-progress']));
    if (milestone.state === 'delivered' && (!start || start.milestone.at > milestone.at)) return false;
    this.proposalMilestones.set(key, copy({ projectId, proposalId: id, milestone }));
    return true;
  }

  async confirmProposalNotices(projectId: string, milestoneId: string) {
    for (const row of this.proposalMilestones.values()) {
      if (row.projectId === projectId && row.milestone.id === milestoneId) row.noticesScheduled = true;
    }
  }

  async listProposalMilestones(projectId: string) {
    return [...this.proposalMilestones.values()].filter(row => row.projectId === projectId && !row.noticesScheduled).slice(0, 50)
      .map(({ proposalId, milestone }) => ({ proposalId, milestone: copy(milestone) }));
  }

  async latestProposalMilestone(projectId: string, id: string) {
    return copy((this.proposalMilestones.get(JSON.stringify([projectId, id, 'delivered'])) ??
      this.proposalMilestones.get(JSON.stringify([projectId, id, 'in-progress'])))?.milestone);
  }

  async queueProposalNotice(value: Omit<ProposalNotice, 'attempts' | 'leaseId'>) {
    if (!this.proposalNotices.has(value.id)) this.proposalNotices.set(value.id,
      { value: { ...copy(value), attempts: 0, leaseId: '' }, due: value.milestone.at, done: false });
  }

  async leaseProposalNotices(now: string) {
    const due = new Date(Date.parse(now) + 120_000).toISOString();
    return [...this.proposalNotices.values()].filter(row => !row.done && row.due <= now).slice(0, 50).map(row => {
      row.due = due;
      row.value = { ...row.value, attempts: row.value.attempts + 1, leaseId: randomUUID() };
      return copy(row.value);
    });
  }

  async settleProposalNotice(notice: ProposalNotice, retryAt?: string, sentAt?: string) {
    const row = this.proposalNotices.get(notice.id);
    if (!row || row.value.leaseId !== notice.leaseId) return;
    if (retryAt) row.due = retryAt;
    else {
      row.done = true;
      if (sentAt) row.sentAt = sentAt;
    }
  }

  private proposalBallotKey(projectId: string, actor: ProposalBallotActor, cycleStart: string) {
    return JSON.stringify([projectId, actor.kind, actor.id, cycleStart]);
  }

  private proposalBallotValue(projectId: string, actor: ProposalBallotActor, now: string) {
    const cycle = developmentCycle(new Date(now));
    const prior = this.proposalBallots.get(this.proposalBallotKey(projectId, actor, cycle.cycleStart))?.input;
    const feedback = [...this.feedbackCredits].filter(([key, credit]) => JSON.parse(key)[0] === projectId &&
      credit.actorKind === actor.kind && credit.actorId === actor.id && credit.cycleStart === cycle.cycleStart && !credit.released)
      .reduce((sum, [, credit]) => sum + credit.credits, 0);
    if (actor.kind === 'person') return ballotValue(cycle, 1, feedback, prior);
    const period = this.developmentPeriods.get(JSON.stringify([actor.id, projectId, cycle.cycleStart]));
    if (period?.payment !== 'paid') return ballotValue(cycle, 0, 0, prior);
    const other = this.developmentAllocations.get(JSON.stringify([period.scope, period.invoiceRef]));
    return ballotValue(cycle, period.price.plan.monthlyCredits, feedback + [...(other?.values() ?? [])].reduce((sum, row) => sum + row.credits, 0), prior);
  }

  async getProposalBallot(projectId: string, actor: ProposalBallotActor, now: string) {
    return copy(this.proposalBallotValue(projectId, actor, now));
  }

  async putProposalBallot(projectId: string, actor: ProposalBallotActor, now: string, input: ProposalBallotInput) {
    return this.putAttributedProposalBallot(projectId, actor, now, input);
  }

  async putAttributedProposalBallot(projectId: string, actor: ProposalBallotActor, now: string, input: ProposalBallotInput, castBy?: string) {
    const current = this.proposalBallotValue(projectId, actor, now);
    const result = checkProposalBallot(input, current, this.proposalRanking(projectId, current.cycleStart));
    if (result.ok && result.value.revision !== current.revision) {
      const { cycleStart, revision, allocations } = result.value;
      this.proposalBallots.set(this.proposalBallotKey(projectId, actor, cycleStart), copy({ projectId, actor, input: { cycleStart, revision, allocations }, ...(castBy ? { castBy } : {}) }));
    }
    return copy(result);
  }

  private proposalRanking(projectId: string, cycleStart: string, actorKind?: ProposalBallotActor['kind']): RankedProposal[] {
    const totals = new Map<string, { credits: number; feedbackCredits: number; supporters: Set<string> }>();
    const add = (id: string, actor: string, amount: number, feedback: boolean) => {
      const total = totals.get(id) ?? { credits: 0, feedbackCredits: 0, supporters: new Set<string>() };
      total.credits += amount;
      if (feedback) total.feedbackCredits += amount;
      total.supporters.add(actor);
      totals.set(id, total);
    };
    for (const { projectId: project, actor, input } of this.proposalBallots.values()) {
      if (project !== projectId || input.cycleStart !== cycleStart || (actorKind && actor.kind !== actorKind)) continue;
      if (actor.kind === 'team' && this.developmentPeriods.get(JSON.stringify([actor.id, projectId, cycleStart]))?.payment !== 'paid') continue;
      for (const row of input.allocations) {
        add(row.proposalId, actor.kind + ':' + actor.id, row.credits, false);
      }
    }
    for (const [key, credit] of this.feedbackCredits) {
      if (JSON.parse(key)[0] !== projectId || !credit.proposalId || credit.cycleStart !== cycleStart || (actorKind && credit.actorKind !== actorKind)) continue;
      if (credit.actorKind === 'team' && this.developmentPeriods.get(JSON.stringify([credit.actorId, projectId, cycleStart]))?.payment !== 'paid') continue;
      add(credit.proposalId, credit.actorKind + ':' + credit.actorId, credit.credits, true);
    }
    return sortProposals([...(this.supportProposals.get(projectId)?.values() ?? [])].map(proposal => {
      const reviewStatus = this.proposalStatuses.get(JSON.stringify([projectId, proposal.id]));
      const total = totals.get(proposal.id);
      const milestone = (this.proposalMilestones.get(JSON.stringify([projectId, proposal.id, 'delivered'])) ??
        this.proposalMilestones.get(JSON.stringify([projectId, proposal.id, 'in-progress'])))?.milestone;
      return { ...proposal, credits: total?.credits ?? 0, supporters: total?.supporters.size ?? 0,
        ...(total?.feedbackCredits ? { feedbackCredits: total.feedbackCredits } : {}),
        ...(milestone ? { milestone } : {}), ...(reviewStatus ? { reviewStatus } : {}) };
    }));
  }

  async registerSupportIntent() { return { status: 404 as const }; }
  async readSupportIntent() { return undefined; }
  async approveSupportIntent() { return { status: 404 as const }; }
  async readSupportReservation() { return undefined; }
  async supportReservationOwnedBy() { return false; }
  async settleSupportReservation() { return { status: 404 as const }; }

  async readTeamPriority() { return undefined; }

  async writeTeamPriority() { return { status: 404 as const }; }

  async listProposalRanking(projectId: string, cycleStart: string) {
    return copy(this.proposalRanking(projectId, cycleStart));
  }

  async listTeamProposalRanking(projectId: string, cycleStart: string) {
    return copy(this.proposalRanking(projectId, cycleStart, 'team'));
  }

  async projectProposalStatus(projectId: string, proposalId: string, status: ProposalStatus): Promise<StoreResult<ProposalStatus>> {
    if (!this.supportProposals.get(projectId)?.has(proposalId)) return err({ code: 'not-found', what: 'proposal', id: proposalId });
    const key = JSON.stringify([projectId, proposalId]);
    const prior = this.proposalStatuses.get(key);
    if (isDeepStrictEqual(prior, status)) return ok(copy(status));
    if (status.revision !== (prior?.revision ?? 0) + 1) return err({ code: 'conflict', reason: 'This proposal has a different review revision.' });
    this.proposalStatuses.set(key, copy(status));
    return ok(copy(status));
  }

  async getProposalReview(projectId: string, proposalId: string) {
    return copy(this.proposalReviews.get(JSON.stringify([projectId, proposalId]))?.at(-1));
  }

  async saveProposalReview(projectId: string, proposalId: string, _actorId: string, review: ProposalReview) {
    const key = JSON.stringify([projectId, proposalId]);
    const history = this.proposalReviews.get(key) ?? [];
    if (review.revision !== history.length + 1) return false;
    history.push(copy(review));
    this.proposalReviews.set(key, history);
    return true;
  }

  async saveSupportGrant(grant: SupportGrant, now: string): Promise<void> {
    for (const [digest, prior] of this.supportGrants) {
      if (prior.expiresAt <= now) this.supportGrants.delete(digest);
    }
    this.supportGrants.set(grant.digest, copy(grant));
  }

  async readSupportGrant(scope: Pick<SupportGrant, 'digest' | 'projectId' | 'purpose'>, now: string, consumeFromOrigin?: string) {
    const grant = this.supportGrants.get(scope.digest);
    if (!grant || grant.projectId !== scope.projectId || grant.purpose !== scope.purpose || grant.expiresAt <= now) return;
    if (consumeFromOrigin !== undefined) {
      if (grant.origin !== consumeFromOrigin) return;
      this.supportGrants.delete(scope.digest);
    }
    return copy(grant);
  }

  async saveSupportReport(report: SupportReportRecord, previousRevision: number | null) {
    const key = JSON.stringify([report.projectId, report.id]);
    const current = this.supportReports.get(key);
    if ((current?.revision ?? null) !== previousRevision) return false;
    this.supportReports.set(key, copy(report));
    return true;
  }

  private readonly stagedSupportFiles = new Map<string, { scope: SupportFileScope; upload: SupportFileUpload; report?: string }>();

  async stageSupportFile(scope: SupportFileScope, upload: SupportFileUpload): Promise<StagedSupportFile | 'quota' | 'conflict'> {
    let bytes = 0;
    for (const [id, row] of this.stagedSupportFiles) {
      if (!isDeepStrictEqual(row.scope, scope)) continue;
      if (!row.report && Date.parse(row.upload.now) + 86_400_000 <= Date.parse(upload.now)) {
        this.stagedSupportFiles.delete(id);
      } else if (row.upload.key === upload.key) {
        return isDeepStrictEqual({ ...upload.metadata, id }, row.upload.metadata) &&
          Buffer.from(row.upload.content).equals(upload.content) ? copy(row.upload.metadata) : 'conflict';
      } else if (!row.report) bytes += row.upload.content.byteLength;
    }
    if (bytes + upload.content.byteLength > 2 * feedbackFileLimit) return 'quota';
    this.stagedSupportFiles.set(upload.metadata.id, copy({ scope, upload }));
    return copy(upload.metadata);
  }

  async attachSupportFiles(report: SupportReportRecord, ids: string[]): Promise<SupportReportRecord | 'missing' | 'conflict'> {
    const key = JSON.stringify([report.projectId, report.id]);
    const prior = this.supportReports.get(key);
    if (prior) return prior.reporter === report.reporter && prior.site === report.site
      ? prior.reportRequestHash === report.reportRequestHash ? copy(prior) : 'conflict' : 'missing';
    const files = ids.map(id => this.stagedSupportFiles.get(id));
    if (files.some(row => !row || row.report || row.scope.projectId !== report.projectId || row.scope.reporter !== report.reporter ||
        row.scope.origin !== report.site || Date.parse(row.upload.now) + 86_400_000 <= Date.parse(report.submittedAt))) return 'missing';
    const saved = { ...report, stagedAttachments: files.map(row => row!.upload.metadata) };
    this.supportReports.set(key, copy(saved));
    for (const row of files) row!.report = report.id;
    return copy(saved);
  }

  async getSupportFile(projectId: string, reportId: string, attachmentId: string) {
    const entry = this.stagedSupportFiles.get(attachmentId);
    if (entry?.scope.projectId === projectId && entry.report === reportId) {
      return copy({ metadata: entry.upload.metadata, content: entry.upload.content });
    }
  }

  async getSupportReport(projectId: string, reportId: string) {
    const report = this.supportReports.get(JSON.stringify([projectId, reportId]));
    return report && copy(report);
  }

  async listSupportCases(projectId: string) {
    return [...this.supportCases.values()].filter(record => record.projectId === projectId).map(copy);
  }

  async saveSupportCase(record: SupportCase) {
    const issue = record.issue;
    if (issue.state === 'linked' && [...this.supportCases.values()].some(current => current.id !== record.id &&
      current.projectId === record.projectId && current.repositoryId === record.repositoryId &&
      current.issue.state === 'linked' && current.issue.number === issue.number)) {
      throw new Error('This support issue is already linked');
    }
    this.supportCases.set(JSON.stringify([record.projectId, record.id]), copy(record));
  }

  withSupportExecution<T>(projectId: string, execute: () => Promise<T>) {
    return this.withMarketplaceReleaseExecution('support:' + projectId, execute);
  }

  async listSupportWork(projectId: string) {
    return [...this.supportWork.values()].filter(value => value.projectId === projectId).map(copy);
  }

  async saveSupportWork(work: SupportWork, previousRevision: number | null) {
    const key = JSON.stringify([work.projectId, work.id]);
    if ((this.supportWork.get(key)?.revision ?? null) !== previousRevision) return false;
    this.supportWork.set(key, copy(work));
    return true;
  }

  listSupportInputs(projectId: string): Promise<SupportReportRecord[]>;
  listSupportInputs(projectId: string, type: string): Promise<SupportReportRecord[]>;
  async listSupportInputs(projectId: string, type?: string) {
    const handled = new Set((await this.listSupportWork(projectId))
      .flatMap(work => work.inputs.map(input => input.entryId)));
    const at = this.clock();
    return [...this.supportReports.values()].filter(report => report.projectId === projectId && (!type || report.type === type) &&
      ['received', 'under-review'].includes(report.status) && !report.published &&
      supportInputId(report) && !handled.has(supportInputId(report)!))
      .sort((a, b) => compareSupportQueue(a, b, at)).slice(0, 24).map(copy);
  }

  async listSupportReports(projectId: string, reporter?: string) {
    return [...this.supportReports.values()].filter((report) =>
      report.projectId === projectId && (reporter === undefined || report.reporter === reporter))
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt) || a.id.localeCompare(b.id))
      .slice(0, 50).map(copy);
  }

  async saveSupportProposal(projectId: string, proposal: SupportProposal) {
    let byId = this.supportProposals.get(projectId);
    if (!byId) {
      byId = new Map();
      this.supportProposals.set(projectId, byId);
    }
    const current = byId.get(proposal.id);
    if (current) return copy(current);
    byId.set(proposal.id, copy(proposal));
    return copy(proposal);
  }

  private readonly proposalEditions = new Map<string, PublicProposalEdition[]>();

  async listLatestPublicProposalEditions(projectId: string) {
    const editions = Array.from(this.supportProposals.get(projectId)?.keys() ?? []).flatMap(proposalId => {
      const edition = this.proposalEditions.get(JSON.stringify([projectId, proposalId]))?.[0];
      return edition ? [{ proposalId, edition }] : [];
    });
    return copy(editions);
  }

  async listPublicProposalEditions(projectId: string, proposalId: string) {
    return copy(this.proposalEditions.get(JSON.stringify([projectId, proposalId])) ?? []);
  }

  async publishPublicProposalEdition(projectId: string, proposalId: string, input: PublicProposalEditionInput, at: string) {
    if (!this.supportProposals.get(projectId)?.has(proposalId)) return 'missing' as const;
    const key = JSON.stringify([projectId, proposalId]);
    const editions = this.proposalEditions.get(key) ?? [];
    const { expectedRevision, ...text } = input;
    const replay = editions.find(row => row.id === input.id);
    if (replay) {
      const { revision, publishedAt: _publishedAt, ...previous } = replay;
      return revision === expectedRevision + 1 && isDeepStrictEqual(previous, text) ? copy(replay) : 'conflict' as const;
    }
    if ((editions[0]?.revision ?? 0) !== expectedRevision) return 'conflict' as const;
    const edition = { ...text, revision: expectedRevision + 1, publishedAt: at };
    this.proposalEditions.set(key, [edition, ...editions]);
    return copy(edition);
  }

  async listSupportProposals(projectId: string) {
    return [...this.supportProposals.get(projectId)?.values() ?? []]
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id))
      .slice(0, 50).map(copy);
  }

  async listInstallationJournals(teamId: string, personId: string) {
    return [...this.installationJournals.values()].filter((row) => row.teamId === teamId && row.personId === personId).map(copy);
  }

  private workspaceLogos = new Map<string, { id: string; logo: string | null; revision: string }>();
  async readWorkspaceLogos(teamId: string, personId: string, ids: string[]) {
    if (!this.members.has(teamId + '\u0000' + personId)) return [];
    return ids.flatMap(id => {
      const row = this.workspaceLogos.get(JSON.stringify([teamId, id]));
      return row ? [{ ...row }] : [];
    });
  }
  async writeWorkspaceLogo(teamId: string, personId: string, id: string, logo: string | null, expected: string, revision: string) {
    if (this.members.get(teamId + '\u0000' + personId)?.role !== 'owner') return false;
    const key = JSON.stringify([teamId, id]);
    const current = this.workspaceLogos.get(key)?.revision ?? '0';
    if (current !== expected && current !== revision) return false;
    this.workspaceLogos.set(key, { id, logo, revision });
    return true;
  }

  async readTeamSpokeJournals(teamId: string, personId: string, retiredId?: string) {
    if (!this.members.has(`${teamId}\u0000${personId}`)) return;
    return [...this.installationJournals.values()]
      .filter((row) => row.teamId === teamId && row.packageReleaseId && (!row.removedAt || row.id === retiredId)).map(copy);
  }

  async reserveWorkspaceReview(input: WorkspaceReviewRef) {
    if (this.members.get(`${input.teamId}\u0000${input.actorId}`)?.role !== 'owner') return;
    const previous = [...this.workspaceReviews.values()].find((row) => row.teamId === input.teamId &&
      row.actorId === input.actorId && row.requestKey === input.requestKey);
    if (previous) return previous.intentDigest === input.intentDigest ? copy(previous) : undefined;
    if (this.workspaceReviews.has(input.id)) return;
    this.workspaceReviews.set(input.id, copy(input));
    this.workspaceReviewCreation.set(input.id, new Date().toISOString());
    return copy(input);
  }

  async findWorkspaceReviewByRequest(teamId: string, actorId: string, requestKey: string) {
    if (this.members.get(`${teamId}\u0000${actorId}`)?.role !== 'owner') return;
    const found = [...this.workspaceReviews.values()].find((row) =>
      row.teamId === teamId && row.actorId === actorId && row.requestKey === requestKey);
    return found && copy(found);
  }

  async workspaceReviewCompleted(teamId: string, id: string) {
    const row = this.workspaceReviews.get(id);
    return row?.teamId === teamId && Boolean(row.completedAt);
  }

  async readWorkspaceReview(id: string, actorId: string) {
    const row = this.workspaceReviews.get(id);
    if (row?.actorId === actorId && this.members.get(`${row.teamId}\u0000${actorId}`)?.role === 'owner') return copy(row);
  }

  async approveWorkspaceReview(id: string, actorId: string, digest: string, approvalId: string, now: string) {
    const row = this.workspaceReviews.get(id);
    if (!row || row.actorId !== actorId || row.digest !== digest || Date.parse(row.expiresAt) <= Date.parse(now) ||
        this.members.get(`${row.teamId}\u0000${actorId}`)?.role !== 'owner') return;
    if (!row.approvalId) {
      row.approvalId = approvalId;
      row.approvedAt = now;
      this.recordTeamWork(reviewTeamActivity(row, 'plan_approved', now));
    }
    return copy(row);
  }

  async submitManagedWorkspaceUpdate(...[id, actorId, approvalId, submission]: Parameters<WorkspaceReviews['submitManagedWorkspaceUpdate']>) {
    const row = this.workspaceReviews.get(id);
    if (!row || row.actorId !== actorId || row.approvalId !== approvalId ||
        this.members.get(`${row.teamId}\u0000${actorId}`)?.role !== 'owner') return;
    if (row.managedUpdateSubmission) return row.managedUpdateSubmission.intentDigest === submission.intentDigest ? copy(row) : undefined;
    if (Date.parse(submission.submittedAt) >= Date.parse(row.expiresAt)) return;
    row.managedUpdateSubmission = copy(submission);
    return copy(row);
  }

  async finishManagedWorkspaceUpdate(...[id, actorId, approvalId, now]: Parameters<WorkspaceReviews['finishManagedWorkspaceUpdate']>) {
    const row = this.workspaceReviews.get(id);
    if (!row || row.actorId !== actorId || row.approvalId !== approvalId || !row.managedUpdateSubmission ||
        row.operation && row.operation.state !== 'ready' || this.members.get(`${row.teamId}\u0000${actorId}`)?.role !== 'owner') return;
    row.completedAt ??= now;
    return copy(row);
  }

  async rejectLocalWorkspaceUpdate(id: string, actorId: string, now: string) {
    const row = this.workspaceReviews.get(id);
    if (row?.actorId === actorId && (row.document as { kind?: string }).kind === 'managed-update-local' &&
        row.managedUpdateSubmission && !row.completedAt && this.members.get(`${row.teamId}\u0000${actorId}`)?.role === 'owner') {
      row.managedUpdateSubmission.rejectedAt ??= now;
    }
  }

  async latestLocalWorkspaceUpdate(teamId: string, actorId: string) {
    if (this.members.get(`${teamId}\u0000${actorId}`)?.role !== 'owner') return;
    const row = [...this.workspaceReviews.values()].filter((entry) => entry.teamId === teamId && entry.actorId === actorId &&
      (entry.document as { kind?: string }).kind === 'managed-update-local' && entry.managedUpdateSubmission && !entry.managedUpdateSubmission.rejectedAt && !entry.completedAt)
      .sort((a, b) => b.managedUpdateSubmission!.submittedAt.localeCompare(a.managedUpdateSubmission!.submittedAt))[0];
    return row && copy(row);
  }

  async completeWorkspaceReview(id: string, actorId: string, approvalId: string, now: string) {
    const row = this.workspaceReviews.get(id);
    if (!row || row.actorId !== actorId || row.approvalId !== approvalId ||
        this.members.get(`${row.teamId}\u0000${actorId}`)?.role !== 'owner') return;
    if (row.operation) {
      const review = row.document as { managedUpdate?: unknown; intent?: { action?: string }; release?: { id?: string } };
      const placement = this.installationJournals.get(row.operation.id);
      if (!placement || placement.teamId !== row.teamId || placement.version !== row.operation.version ||
          placement.updateOperationId !== id || placement.removedAt || placement.state !== 'ready' ||
          row.operation.state !== 'ready' || row.managedUpdateSubmission || review.managedUpdate ||
          review.intent?.action !== 'update' || row.operation.packageReleaseId !== review.release?.id) return;
      row.completedAt ??= now;
      return copy(row);
    }
    if (!row.completedAt) {
      row.completedAt = now;
      this.recordTeamWork(reviewTeamActivity(row, 'connection_completed', now));
    }
    return copy(row);
  }

  async recordAppDomainExecution(...[id, actorId, approvalId, execution]: Parameters<WorkspaceReviews['recordAppDomainExecution']>) {
    const row = this.workspaceReviews.get(id);
    const document = row?.document as { kind?: string; command?: { action?: string } } | undefined;
    if (!row || row.actorId !== actorId || row.approvalId !== approvalId ||
      document?.kind !== 'app-domain' || !approvalId && document.command?.action !== 'list' ||
      this.members.get(`${row.teamId}\u0000${actorId}`)?.role !== 'owner') return;
    row.appDomainExecution ??= AppDomainExecutionSchema.parse(execution);
    return copy(row);
  }

  async recordAppHealthExecution(...[id, actorId, execution]: Parameters<WorkspaceReviews['recordAppHealthExecution']>) {
    const row = this.workspaceReviews.get(id);
    if (!row || row.actorId !== actorId || (row.document as { kind?: string }).kind !== 'app-health' ||
      this.members.get(`${row.teamId}\u0000${actorId}`)?.role !== 'owner') return;
    row.appHealthExecution ??= AppHealthExecutionSchema.parse(execution);
    return copy(row);
  }

  async recordAppAccessExecution(...[id, actorId, approvalId, execution]: Parameters<WorkspaceReviews['recordAppAccessExecution']>) {
    const row = this.workspaceReviews.get(id);
    if (!row || row.actorId !== actorId || row.approvalId !== approvalId || !['app-access-revocation', 'app-access-enrollment', 'app-access-recovery'].includes(String((row.document as { kind?: string }).kind)) ||
      this.members.get(`${row.teamId}\u0000${actorId}`)?.role !== 'owner') return;
    const parsed = AppAccessExecutionSchema.parse(execution);
    if (parsed.state === 'started' ? row.appAccessExecution || Date.parse(parsed.startedAt) >= Date.parse(row.expiresAt)
      : row.appAccessExecution?.state !== 'started' || row.appAccessExecution.startedAt !== parsed.startedAt) return;
    row.appAccessExecution = parsed;
    if (parsed.state === 'verified') row.completedAt = parsed.observedAt;
    return copy(row);
  }

  async latestAppHealthExecution({ teamId, appId, environment }: AppDeploymentScope, deploymentId: string) {
    const matches = [...this.workspaceReviews.values()].flatMap((row) => {
      const doc = row.document as { kind?: string; probe?: string; appId?: string; environment?: string; deploymentId?: string };
      return row.teamId === teamId && row.appHealthExecution && doc.kind === 'app-health' && doc.probe !== 'worker_processing' && doc.appId === appId &&
        doc.environment === environment && doc.deploymentId === deploymentId ? [row.appHealthExecution] : [];
    });
    return copy(matches.sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0]);
  }

  async managedUpdateJournal(id: string) {
    const row = this.installationJournals.get(id);
    return row?.managedUpdateKey && !row.removedAt && row.projectId && row.environments.some(({ name }) => name === 'production')
      ? copy(row) : undefined;
  }

  async claimManagedUpdateRetry(id: string, requestDigest: string) {
    const key = id + '/' + requestDigest;
    if (this.managedUpdateRetries.has(key)) return false;
    this.managedUpdateRetries.add(key);
    return true;
  }

  async claimManagedUpdateRead(id: string, nonce: string, expiresAt: string) {
    const now = Date.now();
    for (const [used, expiry] of this.managedUpdateReads) if (expiry <= now) this.managedUpdateReads.delete(used);
    const key = id + '/' + nonce;
    if (this.managedUpdateReads.has(key)) return false;
    this.managedUpdateReads.set(key, Date.parse(expiresAt));
    return true;
  }

  async getInstallationJournal(teamId: string, personId: string, id: string) {
    const row = this.installationJournals.get(id);
    return row?.teamId === teamId && row.personId === personId ? copy(row) : undefined;
  }

  async reserveSetupOperation(input: SetupOperationInput) {
    if (this.closed || !this.persons.has(input.actorId)) return;
    const operations = [...this.setupOperations.values()].filter(({ action }) => setupExecutionScope(action) === setupExecutionScope(input.action));
    for (const row of operations) {
      if (row.state === 'applying' && Date.parse(row.expiresAt) <= Date.parse(input.createdAt)) {
        Object.assign(row, { state: 'uncertain', finishedAt: input.createdAt });
      }
    }
    const previous = operations.find(({ action, actorId, requestKey }) => action === input.action && actorId === input.actorId && requestKey === input.requestKey);
    if (previous) return previous.inputDigest === input.inputDigest ? { created: false, operation: copy(previous) } : undefined;
    if (operations.some(({ state }) => state === 'applying') || this.setupOperations.has(input.id)) return;
    const operation = { ...input, state: 'applying' } as const;
    this.setupOperations.set(input.id, operation);
    return { created: true, operation: copy(operation) };
  }

  async readSetupOperation(id: string, actorId: string) {
    const row = this.setupOperations.get(id);
    if (row?.actorId === actorId) return copy(row);
  }

  async latestSetupOperation(actorId: string, action: SetupAction, includeIncomplete = false) {
    const latest = [...this.setupOperations.values()].filter((row) => row.actorId === actorId && row.action === action &&
      (includeIncomplete || row.state === 'succeeded'))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))[0];
    return latest && copy(latest);
  }

  async finishSetupOperation(id: string, state: 'succeeded' | 'failed' | 'uncertain', now: string) {
    const row = this.setupOperations.get(id);
    if (!row || row.state !== 'applying' || Date.parse(row.expiresAt) <= Date.parse(now)) return false;
    Object.assign(row, { state, finishedAt: now });
    return true;
  }

  async saveSetupPreference(actorId: string, requestKey: string, preference: SetupPreference) {
    if (this.closed || !this.persons.has(actorId)) return false;
    const choices = this.setupPreferences.get(actorId) ?? new Map<string, SetupPreference>();
    const existing = choices.get(requestKey);
    if (existing) return isDeepStrictEqual(existing, preference);
    choices.set(requestKey, copy(preference));
    this.setupPreferences.set(actorId, choices);
    return true;
  }

  async readSetupPreference(actorId: string) {
    const latest = Array.from(this.setupPreferences.get(actorId)?.values() ?? []).at(-1);
    return latest && copy(latest);
  }

  async forgetInstallationJournal(teamId: string, personId: string, id: string, version: number): Promise<boolean> {
    const current = this.installationJournals.get(id);
    return Boolean(current?.removedAt && !current.maintenance && current.teamId === teamId && current.personId === personId && current.version === version &&
      this.installationJournals.delete(id));
  }

  async saveInstallationJournal(next: InstallationJournal): Promise<boolean> {
    const result = InstallationJournalSchema.safeParse(next);
    if (this.closed || !result.success) return false;
    const current = this.installationJournals.get(next.id);
    if (current) {
      if (next.version !== current.version + 1 || current.teamId !== next.teamId || current.personId !== next.personId ||
          current.provider !== next.provider || current.name !== next.name || current.workspaceId !== next.workspaceId) return false;
    } else if (next.version !== 0 || !this.teams.has(next.teamId) || !this.persons.has(next.personId) ||
        [...this.installationJournals.values()].some((row) => !row.removedAt && row.provider === next.provider && row.workspaceId === next.workspaceId && row.name === next.name)) {
      return false;
    }
    if (next.packageReleaseId && next.removedAt && next.projectId && next.updateOperationId) {
      const link = this.marketplaceLinks.get(next.projectId);
      if (link && link.teamId !== next.teamId) return false;
      this.marketplaceLinks.set(next.projectId, { teamId: next.teamId, disconnected: true });
    }
    this.installationJournals.set(next.id, result.data);
    const review = next.packageReleaseId && this.workspaceReviews.get(next.updateOperationId ?? next.id);
    if (review && review.teamId === next.teamId) {
      const document = review.document as { kind?: string; command?: { action?: string } };
      if (review.approvalId || (document.kind === 'domain' && document.command?.action === 'probe')) review.operation = copy(result.data);
    }
    if (next.packageReleaseId && next.state !== 'running') await this.inbox.workspace(result.data, this.clock());
    return true;
  }

  private refuse(label: string): StoreResult<never> {
    if (this.closed) return err({ code: 'conflict', reason: `${label}: the store is closed` });
    return err({ code: 'conflict', reason: label });
  }

  describe() {
    return { driver: this.driver, contract: CONTRACT_VERSION, schemaReady: !this.closed };
  }

  async ping(): Promise<boolean> {
    // A closed store says so. Reporting healthy after close() is how a pool pretends to work while every
    // query fails.
    return !this.closed;
  }

  async connectMarketplaceInstallation(teamId: string, installationId: string): Promise<boolean> {
    if (this.closed || !this.teams.has(teamId)) return false;
    const found = this.marketplaceLinks.get(installationId);
    if (found) return found.teamId === teamId && !found.disconnected && !found.enrollment;
    this.marketplaceLinks.set(installationId, { teamId, disconnected: false });
    return true;
  }

  async marketplaceInstallationConnected(teamId: string, installationId: string): Promise<boolean> {
    const found = this.marketplaceLinks.get(installationId);
    return !this.closed && found?.teamId === teamId && !found.disconnected && !found.enrollment;
  }

  async listMarketplaceInstallations(teamId: string): Promise<MarketplaceInstallation[]> {
    if (this.closed) return [];
    const result: MarketplaceInstallation[] = [];
    for (const [installationId, link] of this.marketplaceLinks) {
      if (link.teamId !== teamId) continue;
      const state = link.disconnected ? 'disconnected' : link.registryDigest ? 'connected' : link.enrollment ? 'pending' : 'linked';
      result.push({ installationId, state });
    }
    return result.sort((left, right) => left.installationId.localeCompare(right.installationId));
  }

  async disconnectMarketplaceInstallation(teamId: string, installationId: string): Promise<boolean> {
    const found = this.marketplaceLinks.get(installationId);
    if (this.closed || found?.teamId !== teamId) return false;
    found.disconnected = true;
    delete found.enrollment;
    return true;
  }

  async revokeMarketplaceCredential(installationId: string, registryDigest: string): Promise<boolean> {
    const found = this.marketplaceLinks.get(installationId);
    if (this.closed || !found || found.registryDigest !== registryDigest) return false;
    found.disconnected = true;
    return true;
  }

  async issueMarketplaceEnrollment(teamId: string, installationId: string, digest: string, expiresAt: string): Promise<boolean> {
    if (this.closed || !this.teams.has(teamId)) return false;
    const found = this.marketplaceLinks.get(installationId);
    if (found && (found.teamId !== teamId || found.disconnected || !found.enrollment)) return false;
    this.marketplaceLinks.set(installationId, { teamId, disconnected: false, enrollment: { digest, expiresAt } });
    return true;
  }

  async redeemMarketplaceEnrollment(installationId: string, enrollmentDigest: string, registryDigest: string, now: string): Promise<boolean> {
    const found = this.marketplaceLinks.get(installationId);
    if (this.closed || !found?.enrollment || found.disconnected || found.enrollment.digest !== enrollmentDigest ||
        Date.parse(found.enrollment.expiresAt) <= Date.parse(now)) return false;
    delete found.enrollment;
    found.registryDigest = registryDigest;
    return true;
  }

  async reserveMarketplaceReauthorization(input: MarketplaceReauthorizationRequest) {
    const owner = await this.getTeamMember(input.teamId, input.actorId);
    const link = this.marketplaceLinks.get(input.installationId);
    if (this.closed || !link?.disconnected || link.teamId !== input.teamId || !owner.ok || owner.value.role !== 'owner') return;
    const pending = link.reauthorization;
    if (pending && Date.parse(pending.expiresAt) > Date.parse(input.now)) {
      if (pending.requestKey !== input.requestKey || pending.actorId !== input.actorId) return;
      return { id: pending.id, expiresAt: pending.expiresAt };
    }
    link.reauthorization = { ...input };
    return { id: input.id, expiresAt: input.expiresAt };
  }

  async redeemMarketplaceReauthorization(input: MarketplaceReauthorizationRedemption): Promise<boolean> {
    const link = this.marketplaceLinks.get(input.installationId);
    const pending = link?.reauthorization;
    if (this.closed || !link?.disconnected || link.teamId !== input.teamId || !pending || pending.id !== input.id ||
        Date.parse(pending.expiresAt) <= Date.parse(input.now)) return false;
    const owner = await this.getTeamMember(input.teamId, pending.actorId);
    // Concurrent requests can only consume the same reservation once.
    if (!owner.ok || owner.value.role !== 'owner' || link.reauthorization !== pending || !link.disconnected ||
        link.registryDigest === input.registryDigest) return false;
    link.disconnected = false;
    link.registryDigest = input.registryDigest;
    delete link.reauthorization;
    return true;
  }

  private readonly marketplaceReleases = new Map<string, MarketplaceReleasePublication>();
  private readonly marketplacePlatforms = new Map<string, MarketplacePublisherPlatform>();
  private readonly platformReleases = new Map<string, Map<string, MarketplacePlatformDescriptor>>();
  private readonly marketplaceAcquisitions = new Map<string, MarketplacePlatformAcquisitionRecord & { descriptorDigest: string }>();

  async listMarketplacePlatformAliases(): Promise<MarketplacePlatformAlias[]> {
    if (this.closed) return [];
    return [
      { id: 'platfolio.shared-identity', variant: 'shared-service', legacyTemplate: 'shared-identity' },
      { id: 'platfolio.starter-web', variant: 'starter-template', legacyTemplate: 'starter-web' },
      { id: 'platfolio.starter-worker', variant: 'starter-template', legacyTemplate: 'starter-worker' },
    ];
  }

  async createMarketplacePlatform(teamId: string, input: MarketplacePlatformCreation) {
    if (this.closed || !this.teams.has(teamId)) return err({ code: 'not-found', what: 'team', id: teamId });
    const platform = MarketplacePublisherPlatformSchema.parse({ ...input, id: newId('platform'), publisherTeamId: teamId });
    if ([...this.marketplacePlatforms.values()].some((entry) => entry.publisherTeamId === teamId && entry.slug === platform.slug)) {
      return err({ code: 'conflict', reason: 'A platform with that slug already exists for this team.' });
    }
    this.marketplacePlatforms.set(platform.id, platform);
    return ok(copy(platform));
  }

  async getMarketplacePublisherPlatformBySlug(teamId: string, slug: string) {
    const platform = [...this.marketplacePlatforms.values()].find((entry) => entry.publisherTeamId === teamId && entry.slug === slug);
    return !this.closed && platform ? copy(platform) : undefined;
  }

  async getMarketplacePublisherPlatform(teamId: string, platformId: string) {
    const platform = this.marketplacePlatforms.get(platformId);
    return !this.closed && platform?.publisherTeamId === teamId ? copy(platform) : undefined;
  }

  async publishMarketplacePlatformRelease(teamId: string, input: MarketplacePlatformDescriptor): Promise<"not-found" | "conflict" | "created" | "existing"> {
    const descriptor = MarketplacePlatformDescriptorSchema.parse(input);
    if (this.closed || this.marketplacePlatforms.get(descriptor.platformId)?.publisherTeamId !== teamId) return 'not-found';
    const releases = this.platformReleases.get(descriptor.platformId) ?? new Map<string, MarketplacePlatformDescriptor>();
    const previous = releases.get(descriptor.version);
    if (previous) return marketplacePlatformDescriptorDigest(previous) === marketplacePlatformDescriptorDigest(descriptor) ? 'existing' : 'conflict';
    releases.set(descriptor.version, descriptor);
    this.platformReleases.set(descriptor.platformId, releases);
    return 'created';
  }

  async listMarketplacePublishedPlatformReleases() {
    if (this.closed) return [];
    return [...this.marketplacePlatforms.values()].flatMap((platform) =>
      [...this.platformReleases.get(platform.id)?.values() ?? []].map((descriptor) => copy({ platform, descriptor })));
  }

  private readonly recoveredCatalog = new Map<string, MarketplaceCatalogPublication>();

  async recoverMarketplaceCatalogRelease(input: RetainedCatalogRelease): Promise<CatalogRecoveryResult> {
    const { platform, descriptor, summary, sourceCommit, visibility = 'published' } = RetainedCatalogReleaseSchema.parse(input);
    const { id, publisherTeamId, variant, slug } = platform;
    const publisher = this.teams.get(publisherTeamId);
    if (this.closed || !publisher) return 'not-found';
    const owner = this.marketplacePlatforms.get(id);
    const bySlug = [...this.marketplacePlatforms.values()].find((row) => row.publisherTeamId === publisherTeamId && row.slug === slug);
    if (owner && (owner.publisherTeamId !== publisherTeamId || owner.variant !== variant || owner.slug !== slug) ||
      bySlug && bySlug.id !== id) return 'conflict';
    const releases = this.platformReleases.get(id) ?? new Map<string, MarketplacePlatformDescriptor>();
    const previous = releases.get(descriptor.version);
    if (previous && marketplacePlatformDescriptorDigest(previous) !== marketplacePlatformDescriptorDigest(descriptor)) return 'conflict';

    const target = id + '@' + descriptor.version;
    if (this.recoveredCatalog.has(target)) return 'existing';
    const publishedAt = new Date().toISOString();
    const first = [...this.recoveredCatalog.values()].find((record) => record.platform.id === id);
    if (!owner) this.marketplacePlatforms.set(id, platform);
    releases.set(descriptor.version, descriptor);
    this.platformReleases.set(id, releases);
    this.recoveredCatalog.set(target, { platform: owner ?? platform, descriptor, visibility: first?.visibility ?? visibility, publisher: publisher.name,
      summary: first?.summary ?? summary, firstPublishedAt: first?.firstPublishedAt ?? publishedAt, publishedAt,
      releaseId: newId('release'), delivery: 'hub_registry', acquisitions: 0 });
    await this.appendAudit({ actorKind: 'controller', actorRef: 'catalog-recovery', action: 'marketplace.platform.recover-publication',
      target, detail: { publisherTeamId, sourceCommit } });
    return 'created';
  }

  private readonly taggedComposeAutomation = new Map<string, TaggedComposeAutomation>();

  async readTaggedComposeAutomation(publisherTeamId: string, platformId: string) {
    const platform = this.marketplacePlatforms.get(platformId);
    const automation = this.taggedComposeAutomation.get(platformId);
    if (platform?.publisherTeamId === publisherTeamId && !this.marketplaceListingRetired(platformId) && automation) return copy(automation);
  }

  private readonly approvedCatalogDigests = new Map<string, string>();

  async recordApprovedMarketplacePublication(input: ApprovedMarketplacePublication): Promise<CatalogRecoveryResult> {
    return this.recordApprovedPublication(input);
  }

  async recordApprovedHubMarketplacePublication(input: ApprovedHubMarketplacePublication): Promise<CatalogRecoveryResult> {
    return this.recordApprovedPublication(input);
  }

  private async recordApprovedPublication(input: ApprovedMarketplacePublication | ApprovedHubMarketplacePublication) {
    const { platform, descriptor, publicationDigest, recipeDigest, visibility, summary, presentation, changes, delivery } = input;
    const { id, publisherTeamId, slug, variant } = platform;
    const publisher = this.teams.get(publisherTeamId);
    if (this.closed || !publisher) return 'not-found';
    let actorRef: string;
    if ('hubApproval' in input) {
      const { planId, personId, digest } = input.hubApproval;
      const review = this.workspaceReviews.get(planId);
      if (review?.teamId !== publisherTeamId || review.actorId !== personId || !review.approvalId || review.digest !== digest ||
          (review.document as { kind?: string }).kind !== 'release-publication' ||
          this.members.get(publisherTeamId + '\u0000' + personId)?.role !== 'owner') return 'not-found';
      if (input.expectedAutomation && !isDeepStrictEqual(input.expectedAutomation, this.taggedComposeAutomation.get(id))) return 'not-found';
      actorRef = personId;
    } else {
      const link = this.marketplaceLinks.get(input.spokeId);
      if (!link || link.teamId !== publisherTeamId || link.disconnected || link.registryDigest !== input.registryDigest) return 'not-found';
      actorRef = input.spokeId;
    }
    const key = id + '@' + descriptor.version;
    const old = this.recoveredCatalog.get(key);
    if (old) return this.approvedCatalogDigests.get(key) === publicationDigest ? 'existing' : 'conflict';
    const owner = this.marketplacePlatforms.get(id);
    const matchingSlug = [...this.marketplacePlatforms.values()].find((row) => row.publisherTeamId === publisherTeamId && row.slug === slug);
    if (owner && (owner.publisherTeamId !== publisherTeamId || owner.variant !== variant || owner.slug !== slug || owner.title !== platform.title) ||
        matchingSlug && matchingSlug.id !== id) return 'conflict';
    const releases = this.platformReleases.get(id) ?? new Map<string, MarketplacePlatformDescriptor>();
    if (releases.has(descriptor.version)) return 'conflict';
    const publishedAt = new Date().toISOString();
    const first = [...this.recoveredCatalog.values()].find((record) => record.platform.id === id);
    if (first && (first.visibility !== visibility || first.summary !== summary ||
        !isDeepStrictEqual(first.presentation, presentation) || first.platform.title !== platform.title)) return 'conflict';
    const record = this.recordAudit({ actorKind: 'controller', actorRef, action: 'marketplace.platform.approved-publication',
      target: key, detail: { publisherTeamId, publicationDigest } });
    if (!record.ok) return 'conflict';
    this.marketplacePlatforms.set(id, copy(platform));
    releases.set(descriptor.version, copy(descriptor));
    this.platformReleases.set(id, releases);
    this.approvedCatalogDigests.set(key, publicationDigest);
    if ('hubApproval' in input && !input.expectedAutomation) {
      if (input.automation) this.taggedComposeAutomation.set(id, copy({ ...input.automation, grant: input.hubApproval }));
      else this.taggedComposeAutomation.delete(id);
    }
    this.recoveredCatalog.set(key, { platform: copy(platform), descriptor: copy(descriptor), visibility,
      publisher: publisher.name, summary, firstPublishedAt: first?.firstPublishedAt ?? publishedAt, publishedAt,
      releaseId: newId('release'), delivery, recipeDigest, acquisitions: 0,
      ...(presentation ? { presentation: copy(presentation) } : {}), ...(changes ? { changes } : {}) });
    return 'created';
  }

  async findApprovedMarketplacePublication(selection: ApprovedMarketplaceSelection): Promise<ApprovedMarketplaceResult> {
    return this.findApprovedPublication(selection);
  }

  async findApprovedHubMarketplacePublication(selection: ApprovedHubMarketplaceSelection): Promise<ApprovedMarketplaceResult> {
    return this.findApprovedPublication(selection);
  }

  private findApprovedPublication(selection: ApprovedMarketplaceSelection | ApprovedHubMarketplaceSelection): ApprovedMarketplaceResult {
    const key = selection.platformId + '@' + selection.version;
    const record = this.recoveredCatalog.get(key);
    if (this.closed || record?.platform.publisherTeamId !== selection.publisherTeamId) return;
    if ('hubPersonId' in selection) {
      if (this.members.get(selection.publisherTeamId + '\u0000' + selection.hubPersonId)?.role !== 'owner') return;
    } else {
      const link = this.marketplaceLinks.get(selection.spokeId);
      if (!link || link.teamId !== selection.publisherTeamId || link.disconnected || link.registryDigest !== selection.registryDigest) return;
    }
    return this.approvedCatalogDigests.get(key) === selection.publicationDigest ? copy(record) : 'conflict';
  }

  private marketplaceListingRetired(platformId: string) {
    return [...this.recoveredCatalog.values()].some(({ platform, visibility }) => platform.id === platformId && visibility === 'retired');
  }

  private readonly marketplaceListingRevisions = new Map<string, string>();

  private marketplaceListingAvailability({ platformId, publisherTeamId, spokeId, registryDigest }: MarketplaceListingScope) {
    const link = this.marketplaceLinks.get(spokeId);
    if (this.closed || !link || link.teamId !== publisherTeamId || link.disconnected || link.registryDigest !== registryDigest) return;
    const listing = [...this.recoveredCatalog.values()].find(({ platform }) => platform.id === platformId && platform.publisherTeamId === publisherTeamId);
    return listing && { state: listing.visibility, revision: this.marketplaceListingRevisions.get(platformId) ?? initialMarketplaceListingRevision };
  }

  async readMarketplaceListingAvailability(scope: MarketplaceListingScope) {
    return this.marketplaceListingAvailability(scope);
  }

  async changeMarketplaceListingAvailability(input: MarketplaceListingAvailabilityChange) {
    const current = this.marketplaceListingAvailability(input);
    if (!current) return;
    const revision = marketplaceListingDecisionRevision(input);
    if (current.revision === revision && current.state === input.state) return current;
    if (current.revision !== input.expectedRevision) return 'conflict' as const;
    const audit = this.recordAudit({ actorKind: 'controller', actorRef: input.spokeId, action: 'marketplace.listing.visibility',
      target: input.platformId, detail: { previous: current.state, state: input.state, operationId: input.operationId } });
    if (!audit.ok) return 'conflict' as const;
    for (const listing of this.recoveredCatalog.values()) {
      if (listing.platform.id === input.platformId) listing.visibility = input.state;
    }
    this.marketplaceListingRevisions.set(input.platformId, revision);
    return { revision, state: input.state };
  }

  async readMarketplaceCatalogPublications(): Promise<MarketplaceCatalogPublication[]> {
    return this.closed ? [] : [...this.recoveredCatalog.values()].map(copy);
  }

  async getMarketplacePublisherRelease(teamId: string, platformId: string, version: string) {
    if (this.closed || this.marketplacePlatforms.get(platformId)?.publisherTeamId !== teamId) return undefined;
    return copy(this.platformReleases.get(platformId)?.get(version));
  }

  private readonly marketplaceOffers = new Map<string, MarketplaceOfferRevision[]>();

  async saveMarketplaceOfferRevision(input: MarketplaceOfferRevision, actorRef: string) {
    const revision = MarketplaceOfferRevisionSchema.parse({ ...input, id: input.id.toLowerCase() });
    const revisions = this.marketplaceOffers.get(revision.id) ?? [];
    const current = revisions.at(-1);
    if (this.closed || !this.teams.has(revision.sellerTeamId) ||
        (current ? current.sellerTeamId !== revision.sellerTeamId : revision.revision !== 1)) {
      return err({ code: 'not-found', what: 'offer', id: revision.id });
    }
    const previous = revisions[revision.revision - 1];
    if (previous && isDeepStrictEqual(previous, revision)) return ok(copy(previous));
    if (revision.revision !== revisions.length + 1 ||
        (current && !isDeepStrictEqual(marketplaceOfferAnchor(current.offer), marketplaceOfferAnchor(revision.offer)))) {
      return err({ code: 'conflict', reason: 'Publish the next revision without changing the target or editing a published revision.' });
    }
    const audit = this.recordAudit(marketplaceOfferRevisionAudit(actorRef, revision));
    if (!audit.ok) return audit;
    revisions.push(revision);
    this.marketplaceOffers.set(revision.id, revisions);
    return ok(copy(revision));
  }

  async getMarketplaceOffer(offerId: string) {
    const current = this.marketplaceOffers.get(offerId.toLowerCase())?.at(-1);
    return !this.closed && current ? copy(current) : undefined;
  }

  async listMarketplaceOffers(projectId: string) {
    if (this.closed) return [];
    return [...this.marketplaceOffers.values()].flatMap((revisions) => {
      const current = revisions.at(-1)!;
      const { offer } = current;
      const targetProject = offer.kind === 'release' ? offer.release.platformId : offer.projectId;
      return offer.available && targetProject === projectId ? [copy(current)] : [];
    }).sort((a, b) => a.id.localeCompare(b.id));
  }

  private readonly marketplaceMaintenance = new Map<string, SavedCoverageGrant>();
  private readonly marketplaceOrders = new Map<string, MarketplaceOrderRecord>();
  private readonly marketplacePilotOrders = new Map<string, string>();
  private readonly marketplaceCheckoutRequests = new Map<string, { input: MarketplaceCheckoutInput; orderId: string }>();
  private readonly marketplacePaymentEvents = new Map<string, { work: MarketplacePaymentWork; availableAt: number; complete: boolean }>();
  private readonly marketplaceSellers = new Map<string, MarketplaceSellerBinding>();

  async getMarketplaceSellerScope(teamId: string) { return copy(this.marketplaceSellers.get(teamId)); }

  async setMarketplaceSellerScope(teamId: string, scope: string, enabled: boolean) {
    const previous = this.marketplaceSellers.get(teamId);
    if (this.closed || !this.teams.has(teamId) || (previous && previous.scope !== scope) ||
        [...this.marketplaceSellers].some(([id, value]) => id !== teamId && value.scope === scope)) return false;
    this.marketplaceSellers.set(teamId, { scope, enabled });
    return true;
  }

  async listSellerMarketplaceOffers(teamId: string) {
    return [...this.marketplaceOffers.values()].map(rows => rows.at(-1)!).filter(row => row.sellerTeamId === teamId).map(copy);
  }

  async getMarketplaceSellerOrder(teamId: string, orderId: string) {
    const order = [...this.marketplaceOrders.values()].find(record => record.order.id === orderId &&
      record.order.quote.sellerTeamId === teamId && record.order.connectFeeMinor !== undefined);
    return copy(order);
  }

  async listMarketplaceSellerOrders(teamId: string) {
    return [...this.marketplaceOrders.values()].filter(({ order }) =>
      order.quote.sellerTeamId === teamId && order.connectFeeMinor !== undefined)
      .sort((a, b) => b.order.createdAt.localeCompare(a.order.createdAt) || b.order.id.localeCompare(a.order.id))
      .slice(0, 10).map(copy);
  }

  async beginMarketplaceCheckout(teamId: string, raw: MarketplaceCheckoutInput, actorRef: string, providerScope?: string) {
    return this.beginMarketplaceCheckoutWithSeller(teamId, raw, actorRef, providerScope);
  }

  async beginMarketplaceCheckoutWithSeller(teamId: string, raw: MarketplaceCheckoutInput, actorRef: string, providerScope?: string,
    connect?: { teamId: string; scope: string }) {
    const input = MarketplaceCheckoutInputSchema.parse({ ...raw, requestId: raw.requestId.toLowerCase(), offerId: raw.offerId.toLowerCase() });
    if (this.closed || !this.teams.has(teamId)) return err({ code: 'not-found', what: 'team', id: teamId });
    const key = JSON.stringify([teamId, input.requestId]);
    const replay = this.marketplaceCheckoutRequests.get(key);
    if (replay) return isDeepStrictEqual(replay.input, input)
      ? ok({ state: 'order' as const, order: copy(this.marketplaceOrders.get(replay.orderId)!.order) })
      : err({ code: 'conflict', reason: 'Use a new request ID when changing your checkout selection.' });
    const quote = this.marketplaceOffers.get(input.offerId)?.at(-1);
    if (!quote) return err({ code: 'not-found', what: 'offer', id: input.offerId });
    const project = marketplaceOrderProject(quote);
    const { offer } = quote;
    const scope = this.ordersFor(teamId, offer.kind, project);
    let order = scope.find(marketplaceOrderOpen);
    if (order && (order.quote.id !== quote.id || order.purpose !== input.purpose || !marketplaceQuoteMatches(order.quote, input))) {
      return err({ code: 'conflict', reason: 'Finish the existing checkout for this project before starting another.' });
    }
    if (!order) {
      if (!marketplaceQuoteMatches(quote, input)) return err({ code: 'conflict', reason: 'Review the exact current price and release again.' });
      if (!offer.available || input.revision !== quote.revision) return err({ code: 'conflict', reason: 'Refresh the offer to see the current terms.' });
      const saved = offer.kind === 'release' ? this.marketplaceAcquisitions.get(JSON.stringify([teamId, project, offer.release.version])) : undefined;
      if (offer.kind === 'release' && saved && saved.descriptorDigest !== offer.release.descriptorDigest) {
        return err({ code: 'conflict', reason: 'The team already has a different digest for this version.' });
      }
      const receipt = saved && { id: saved.id, teamId: saved.teamId, acquiredAt: saved.acquiredAt };
      const now = this.clock();
      if (offer.kind === 'release' && offer.coverageInterval === 'month' &&
          scope.some(row => row.renewal && row.renewal.state !== 'ended')) {
        return err({ code: 'conflict', reason: 'Review the existing coverage subscription.' });
      }
      const through = this.marketplaceBenefitThrough(teamId, offer.kind, project, now);
      const access = marketplaceCheckoutAccess(quote, input.purpose, receipt, through);
      if (!access.ok) return access;
      if (offer.kind !== 'service' && access.value?.state !== 'acquired' && this.marketplaceListingRetired(project)) {
        return err({ code: 'not-found', what: 'offer', id: quote.id });
      }
      if (access.value) return ok(copy(access.value));
      const fee = marketplaceConnectFee(quote);
      const binding = this.marketplaceSellers.get(quote.sellerTeamId);
      if (fee !== undefined && (!fee || !connect || connect.teamId !== quote.sellerTeamId ||
          !binding?.enabled || binding.scope !== connect.scope)) {
        return err({ code: 'conflict', reason: 'This seller cannot accept new payments. Check back after the seller reconnects Stripe.' });
      }
      const paymentScope = fee === undefined ? providerScope : connect!.scope;
      order = { id: randomUUID(), buyerTeamId: teamId, quote: copy(quote), purpose: input.purpose, createdAt: now,
        payment: 'awaiting-payment', fulfillment: { state: 'pending' }, ...(fee !== undefined ? { connectFeeMinor: fee } : {}) };
      const audit = this.recordAudit(marketplaceOrderAudit(order, 'created', actorRef));
      if (!audit.ok) return audit;
      this.marketplaceOrders.set(order.id, { order, ...(paymentScope ? { providerScope: paymentScope } : {}) });
    }
    this.marketplaceCheckoutRequests.set(key, { input, orderId: order.id });
    return ok({ state: 'order' as const, order: copy(order) });
  }

  private ordersFor(teamId: string, kind: MarketplaceOfferRevision['offer']['kind'], projectId: string) {
    return [...this.marketplaceOrders.values()].map(({ order }) => order).filter(({ buyerTeamId, quote }) =>
      buyerTeamId === teamId && quote.offer.kind === kind && marketplaceOrderProject(quote) === projectId);
  }

  private marketplaceBenefitThrough(teamId: string, kind: MarketplaceOfferRevision['offer']['kind'], projectId: string, now: string) {
    const dates = this.ordersFor(teamId, kind, projectId).flatMap(order => marketplacePaidThrough(order) ?? []);
    const granted = kind === 'release' && this.marketplaceMaintenance.get(JSON.stringify([projectId, teamId]));
    if (granted && !granted.revoked) dates.push(granted.endsAt);
    const newest = dates.map((date) => Date.parse(date)).sort((a, b) => b - a)[0];
    return newest !== undefined && newest > Date.parse(now) ? new Date(newest).toISOString() : undefined;
  }

  private marketplaceOrderFor(teamId: string, orderId: string) {
    const record = this.marketplaceOrders.get(orderId.toLowerCase());
    return !this.closed && record?.order.buyerTeamId === teamId ? record : undefined;
  }

  async listMarketplaceBuyerOrders(teamId: string, limit: number, afterId?: string) {
    const rows = Array.from(this.marketplaceOrders.values()).filter(({ order }) => order.buyerTeamId === teamId)
      .sort((a, b) => b.order.createdAt.localeCompare(a.order.createdAt) || b.order.id.localeCompare(a.order.id));
    const start = afterId ? rows.findIndex(row => row.order.id === afterId) + 1 : 0;
    if (afterId && start === 0) return;
    return copy(rows.slice(start, start + limit));
  }

  async getMarketplaceOrder(teamId: string, orderId: string) {
    return copy(this.marketplaceOrderFor(teamId, orderId));
  }

  private readonly coverageInvoices = new Map<string, { orderId: string; invoice: MarketplaceCoverageInvoice }>();

  async listMarketplaceCoverageInvoices(teamId: string, orderId: string) {
    if (!this.marketplaceOrderFor(teamId, orderId)) return [];
    return [...this.coverageInvoices.values()].filter(row => row.orderId === orderId).map(row => copy(row.invoice))
      .sort((a, b) => b.start.localeCompare(a.start) || b.id.localeCompare(a.id));
  }

  async recordMarketplaceCoverage(teamId: string, orderId: string, scope: string, status: MarketplaceCoverageStatus,
    invoice?: MarketplaceCoverageInvoice) {
    const record = this.marketplaceOrderFor(teamId, orderId);
    if (!record || record.providerScope !== scope || !record.sessionRef || !monthlyCoverage(record.order)) {
      return err({ code: 'not-found', what: 'coverage order', id: orderId });
    }
    if (record.order.renewal && record.order.renewal.subscriptionRef !== status.subscriptionRef) {
      return err({ code: 'conflict', reason: 'The subscription changed.' });
    }
    if (invoice) {
      const key = JSON.stringify([scope, invoice.id]);
      const prior = this.coverageInvoices.get(key);
      if (prior && (prior.orderId !== orderId || prior.invoice.start !== invoice.start || prior.invoice.end !== invoice.end ||
        (prior.invoice.state === 'refunded' && invoice.state !== 'refunded') ||
        (prior.invoice.state === 'paid' && !['paid', 'refunded'].includes(invoice.state)))) {
        return err({ code: 'conflict', reason: 'The invoice evidence conflicts with the saved period.' });
      }
      this.coverageInvoices.set(key, { orderId, invoice: copy(invoice) });
    }
    record.order = updateMarketplaceCoverage(record.order, status, await this.listMarketplaceCoverageInvoices(teamId, orderId));
    return ok(copy(record.order));
  }

  async enqueueMarketplacePaymentEvent(event: MarketplacePaymentEvent) {
    const key = JSON.stringify([event.scope, event.eventId]);
    if (!this.marketplacePaymentEvents.has(key)) this.marketplacePaymentEvents.set(key, {
      work: { ...event, attempts: 0 }, availableAt: Date.parse(this.clock()), complete: false,
    });
  }

  async claimMarketplacePaymentEvent(scope: string) {
    const now = Date.parse(this.clock());
    const item = [...this.marketplacePaymentEvents.values()].find(({ work, complete, availableAt }) =>
      work.scope === scope && !complete && availableAt <= now);
    if (!item) return;
    item.work.attempts++;
    item.availableAt = now + 120_000;
    return copy(item.work);
  }

  async finishMarketplacePaymentEvent(work: MarketplacePaymentWork, success: boolean) {
    const item = this.marketplacePaymentEvents.get(JSON.stringify([work.scope, work.eventId]));
    if (!item || item.complete || item.work.attempts !== work.attempts) return;
    item.complete = success;
    item.availableAt = Date.parse(this.clock()) + Math.min(300, 2 * work.attempts) * 1000;
  }

  async reserveMarketplacePilotOrder(scope: string, orderId: string) {
    if (this.marketplaceOrders.get(orderId)?.providerScope !== scope) return false;
    const reserved = this.marketplacePilotOrders.get(scope);
    if (reserved) return reserved === orderId;
    this.marketplacePilotOrders.set(scope, orderId);
    return true;
  }

  async recordMarketplaceCheckoutSession(teamId: string, orderId: string, sessionRef: string) {
    const record = this.marketplaceOrderFor(teamId, orderId);
    if (!record) return err({ code: 'not-found', what: 'order', id: orderId });
    if (!marketplacePaymentRef.safeParse(sessionRef).success || (record.sessionRef && record.sessionRef !== sessionRef) ||
        [...this.marketplaceOrders.values()].some((other) => other !== record && other.providerScope === record.providerScope && other.sessionRef === sessionRef)) {
      return err({ code: 'conflict', reason: 'The processor session differs from this order.' });
    }
    record.sessionRef = sessionRef;
    return ok(copy(record));
  }

  async recordMarketplacePayment(teamId: string, orderId: string, raw: MarketplacePaymentObservation) {
    const record = this.marketplaceOrderFor(teamId, orderId);
    if (!record) return err({ code: 'not-found', what: 'order', id: orderId });
    const result = applyMarketplacePayment(record, MarketplacePaymentObservationSchema.parse(raw));
    if (!result.ok) return result;
    if (result.value.paymentRef && [...this.marketplaceOrders.values()].some((other) => other !== record &&
        other.providerScope === record.providerScope && other.paymentRef === result.value.paymentRef)) {
      return err({ code: 'conflict', reason: 'The processor payment is already associated with another order.' });
    }
    if (!isDeepStrictEqual(result.value, record)) {
      const audit = this.recordAudit(marketplaceOrderAudit(result.value.order, 'payment'));
      if (!audit.ok) return audit;
      this.marketplaceOrders.set(record.order.id, result.value);
    }
    return ok(copy(result.value));
  }

  async fulfillMarketplaceOrder(teamId: string, orderId: string) {
    const record = this.marketplaceOrderFor(teamId, orderId);
    if (!record) return err({ code: 'not-found', what: 'order', id: orderId });
    const { order } = record;
    const through = marketplaceOrderTerm(order);
    if (!through) return ok(copy(order));
    const { offer } = order.quote;
    let receipt: MarketplacePlatformAcquisitionRecord | undefined;
    if (offer.kind === 'release') {
      const { platformId, version, descriptorDigest } = offer.release;
      const key = JSON.stringify([teamId, platformId, version]);
      const saved = this.marketplaceAcquisitions.get(key);
      if (saved && saved.descriptorDigest !== descriptorDigest) return err({ code: 'conflict', reason: 'The existing receipt has a different release digest.' });
      receipt = saved ? { id: saved.id, teamId, acquiredAt: saved.acquiredAt } : { id: newId('acquisition'), teamId, acquiredAt: this.clock() };
      this.marketplaceAcquisitions.set(key, { ...receipt, descriptorDigest });
    }
    const fulfilled: MarketplaceOrder = { ...order, fulfillment: { state: 'fulfilled', through, ...(receipt ? { receipt } : {}) } };
    this.recordAudit(marketplaceOrderAudit(fulfilled, 'fulfilled'));
    record.order = fulfilled;
    return ok(copy(fulfilled));
  }

  async readMarketplacePublisherCoverage(scope: CoverageScope) {
    if (this.closed || !this.marketplaceListingAvailability(scope) || !this.teams.has(scope.buyerTeamId)) return;
    const grant = this.marketplaceMaintenance.get(JSON.stringify([scope.platformId, scope.buyerTeamId]));
    return publisherCoverage(scope, grant, Date.parse(this.clock()));
  }

  async readMarketplaceBuyerCoverage({ buyerTeamId, platformId, spokeId, registryDigest }:
    Pick<CoverageScope, 'buyerTeamId' | 'platformId' | 'spokeId' | 'registryDigest'>) {
    const platform = this.marketplacePlatforms.get(platformId);
    const link = this.marketplaceLinks.get(spokeId);
    if (this.closed || !platform || ![...this.recoveredCatalog.values()].some(({ platform }) => platform.id === platformId) ||
        !link || link.teamId !== buyerTeamId || link.registryDigest !== registryDigest || link.disconnected) return;
    const scope = { buyerTeamId, platformId, publisherTeamId: platform.publisherTeamId, spokeId, registryDigest };
    const grant = this.marketplaceMaintenance.get(JSON.stringify([platformId, buyerTeamId]));
    const paid = this.ordersFor(buyerTeamId, 'release', platformId).flatMap(order => marketplacePaidThrough(order) ?? []).sort().at(-1);
    const now = Date.parse(this.clock());
    return effectiveCoverage(publisherCoverage(scope, grant, now).coverage, paid, now);
  }

  async changeMarketplaceCoverage(input: CoverageChange) {
    if (this.closed || !this.marketplaceListingAvailability(input) || !this.teams.has(input.buyerTeamId)) return;
    const key = JSON.stringify([input.platformId, input.buyerTeamId]);
    const saved = this.marketplaceMaintenance.get(key);
    const now = Date.parse(this.clock());
    const next = nextCoverageGrant(input, saved, now);
    if (typeof next === 'string') return next;
    if (next !== saved) {
      const audit = this.recordAudit({ actorKind: 'controller', actorRef: input.spokeId, action: 'marketplace.listing.coverage',
        target: input.platformId, detail: { buyerTeamId: input.buyerTeamId, action: input.action, operationId: input.operationId } });
      if (!audit.ok) return 'conflict' as const;
      this.marketplaceMaintenance.set(key, next);
    }
    return publisherCoverage(input, next, now);
  }

  async setMarketplaceMaintenance(publisherTeamId: string, platformId: string, buyerTeamId: string, through: string) {
    if (this.closed || this.marketplacePlatforms.get(platformId)?.publisherTeamId !== publisherTeamId || !this.teams.has(buyerTeamId)) return false;
    this.marketplaceMaintenance.set(JSON.stringify([platformId, buyerTeamId]), { endsAt: through, revoked: false, revision: newId('coverage') });
    return true;
  }

  async hasMarketplaceAcquisition(installationId: string, registryDigest: string, release: MarketplacePlatformAcquisitionInput) {
    const link = this.marketplaceLinks.get(installationId);
    if (this.closed || !link || link.disconnected || link.registryDigest !== registryDigest) return false;
    return this.marketplaceAcquisitions.get(JSON.stringify([link.teamId, release.platformId, release.version]))?.descriptorDigest === release.descriptorDigest;
  }

  private readonly spokeAcquisitionRequests = new Map<string, SpokeAcquisitionRequest>();
  private readonly spokeAcquisitions = new Map<string, { teamId: string; acquired: SpokeAcquiredRelease }>();

  private spokeAcquisitionScope(input: SpokeAcquisitionRequest) {
    const role = this.members.get(input.teamId + '\u0000' + input.personId)?.role;
    const request = JSON.stringify([input.teamId, input.personId, input.requestDigest]);
    const release = JSON.stringify([input.teamId, input.releaseId]);
    return { role, request, release };
  }

  async reserveSpokeAcquisition(raw: SpokeAcquisitionRequest): Promise<SpokeAcquisitionReservation> {
    const input = SpokeAcquisitionRequestSchema.parse(raw);
    const { role, request, release } = this.spokeAcquisitionScope(input);
    if (!role) return { status: 'hidden' };
    if (role !== 'owner') return { status: 'forbidden' };
    const earlier = this.spokeAcquisitionRequests.get(request);
    if (earlier && !sameAcquisitionRequest(earlier, input)) return { status: 'conflict' };
    this.spokeAcquisitionRequests.set(request, input);
    const saved = this.spokeAcquisitions.get(release)?.acquired;
    return saved && (!input.orderId || saved.receipt.orderId === input.orderId)
      ? { status: 'saved', acquired: copy(saved) } : { status: 'pending' };
  }

  async saveSpokeAcquisition(raw: SpokeAcquisitionRequest, received: SpokeAcquiredRelease): Promise<SpokeAcquisitionReservation> {
    const input = SpokeAcquisitionRequestSchema.parse(raw);
    const acquired = SpokeAcquiredReleaseSchema.parse(received);
    const { role, request, release } = this.spokeAcquisitionScope(input);
    if (!role) return { status: 'hidden' };
    if (role !== 'owner') return { status: 'forbidden' };
    const reservation = this.spokeAcquisitionRequests.get(request);
    if (!reservation || !sameAcquisitionRequest(reservation, input) || acquired.receipt.releaseId !== input.releaseId ||
      acquired.receipt.orderId !== input.orderId) return { status: 'conflict' };
    const saved = this.spokeAcquisitions.get(release)?.acquired;
    if (saved && (saved.receipt.id !== acquired.receipt.id || saved.receipt.pin.digest !== acquired.receipt.pin.digest)) {
      return { status: 'conflict' };
    }
    if (!saved) {
      if ([...this.spokeAcquisitions.values()].some((row) => row.teamId === input.teamId && row.acquired.receipt.id === acquired.receipt.id)) {
        return { status: 'conflict' };
      }
      this.spokeAcquisitions.set(release, { teamId: input.teamId, acquired });
    }
    return { status: 'saved', acquired: copy(saved ?? acquired) };
  }

  async listSpokeAcquisitions(teamId: string) {
    return [...this.spokeAcquisitions.values()].filter((row) => row.teamId === teamId).map(({ acquired }) => copy(acquired));
  }

  private readonly spokeRetention = new Map<string, SpokeRetentionOperation>();
  private readonly spokeRetentionRequests = new Map<string, SpokeRetentionOperation>();
  private readonly spokeRetentionRetries = new Set<string>();

  async reserveSpokeRetention(operation: SpokeRetentionOperation) {
    const { teamId, personId, requestDigest, receiptId } = operation;
    const membership = this.members.get(teamId + '\u0000' + personId);
    if (membership?.role !== 'owner') return;
    const request = JSON.stringify([teamId, personId, requestDigest]);
    const existing = this.spokeRetentionRequests.get(request);
    if (existing) return existing.receiptId === receiptId ? copy(existing) : undefined;
    this.spokeRetention.set(operation.id, copy(operation));
    this.spokeRetentionRequests.set(request, copy(operation));
    return copy(operation);
  }

  async readSpokeRetention(id: string, personId: string) {
    const row = this.spokeRetention.get(id);
    return row && this.members.has(row.teamId + '\u0000' + personId) ? copy(row) : undefined;
  }

  async reserveSpokeRetentionRetry(id: string, personId: string, requestDigest: string) {
    const row = this.spokeRetention.get(id);
    if (!row || this.members.get(row.teamId + '\u0000' + personId)?.role !== 'owner') return false;
    const request = JSON.stringify([id, requestDigest]);
    if (this.spokeRetentionRetries.has(request)) return false;
    this.spokeRetentionRetries.add(request);
    return true;
  }

  async readSpokeAcquisition(teamId: string, receiptId: string) {
    const row = [...this.spokeAcquisitions.values()].find((item) => item.teamId === teamId && item.acquired.receipt.id === receiptId);
    return row && copy(row.acquired);
  }

  async findMarketplaceAcquisition(installationId: string, registryDigest: string, receiptId: string) {
    const link = this.marketplaceLinks.get(installationId);
    if (this.closed || !link || link.disconnected || link.registryDigest !== registryDigest) return;
    for (const [key, { id, teamId, acquiredAt, descriptorDigest }] of this.marketplaceAcquisitions) {
      if (id !== receiptId || teamId !== link.teamId) continue;
      const [, platformId, version] = JSON.parse(key) as [string, string, string];
      return { receipt: { id, teamId, acquiredAt }, release: { platformId, version, descriptorDigest } };
    }
  }

  async acquireMarketplacePlatformRelease(installationId: string, registryDigest: string, release: MarketplacePlatformAcquisitionInput, requiresMaintenance = false) {
    const link = this.marketplaceLinks.get(installationId);
    if (this.closed || !link || link.disconnected || link.registryDigest !== registryDigest) return;
    const key = JSON.stringify([link.teamId, release.platformId, release.version]);
    const saved = this.marketplaceAcquisitions.get(key);
    if (saved && saved.descriptorDigest !== release.descriptorDigest) return;
    if (!saved && this.marketplaceListingRetired(release.platformId)) return;
    if (!saved && requiresMaintenance && !this.marketplaceBenefitThrough(link.teamId, 'release', release.platformId, this.clock())) return;
    const record = saved ?? { id: newId('acquisition'), teamId: link.teamId, acquiredAt: this.clock(), descriptorDigest: release.descriptorDigest };
    this.marketplaceAcquisitions.set(key, record);
    const { id, teamId, acquiredAt } = record;
    return { id, teamId, acquiredAt };
  }

  async listMarketplaceReleases() {
    return [...this.marketplaceReleases.values()].map((release) => ({ ...release }));
  }

  async publishMarketplaceRelease(release: MarketplaceReleasePublication): Promise<"conflict" | "created" | "existing"> {
    const key = `${release.template}:${release.version}`;
    const existing = this.marketplaceReleases.get(key);
    if (existing) return existing.revision === release.revision && existing.installer === release.installer &&
      existing.image === release.image ? 'existing' : 'conflict';
    this.marketplaceReleases.set(key, { ...release });
    return 'created';
  }

  async readMarketplaceLinkRevision(teamId: string, installationId: string) {
    const found = this.marketplaceLinks.get(installationId);
    return !this.closed && found?.teamId === teamId && !found.disconnected ? found.registryDigest : undefined;
  }

  async verifyMarketplaceCredential(installationId: string, registryDigest: string): Promise<boolean> {
    const found = this.marketplaceLinks.get(installationId);
    return !this.closed && !!found && !found.disconnected && found.registryDigest === registryDigest;
  }

  async createTeam(input: { name: string }) {
    if (this.closed) return this.refuse('createTeam');
    // Uniqueness mirrored from Postgres's unique index (D45): `team/name` addresses one thing only if the
    // team half cannot collide, and a rule enforced by one driver is a rule the other will forget.
    const name = normaliseName(input.name);
    if (name.length > 40 || !SLUG_PATTERN.test(name)) return err({ code: 'conflict', reason: SLUG_MESSAGE });
    if ([...this.teams.values()].some((x) => x.name === name)) {
      return err({ code: 'conflict', reason: `a team named "${name}" already exists` });
    }
    const admitted = admit(TeamSchema, { id: newId('team'), name, createdAt: this.clock() }, 'team');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    this.teams.set(admitted.value.id, admitted.value);
    return ok(admitted.value);
  }
  async seedInstallationTeam({ id, name, personId, displayName, requestHash }: TeamSeed) {
    if (this.closed) return this.refuse('seedInstallationTeam');
    const existing = this.teams.get(id);
    if (existing?.name === name && this.teamCreationHashes.get(id) === requestHash) return ok(copy(existing));
    if (existing || [...this.teams.values()].some((team) => team.name === name) || !this.persons.has(personId)) {
      return err({ code: 'conflict', reason: 'The requested team could not be created' });
    }
    const now = this.clock();
    const admitted = admit(TeamSchema, { id, name, createdAt: now }, 'installation team');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    this.teams.set(id, admitted.value);
    if (displayName) this.teamProfiles.set(id, initialTeamPresentation(admitted.value, displayName));
    if (requestHash) this.teamCreationHashes.set(id, requestHash);
    this.members.set(`${id}\u0000${personId}`, { teamId: id, personId, role: 'owner', addedAt: now });
    return ok(copy(admitted.value));
  }

  async getTeam(id: string) {
    const found = this.teams.get(id);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'team', id });
  }
  async listTeams() {
    return [...this.teams.values()].map(copy);
  }
  async readTeamDirectory(personId: string): Promise<TeamDirectoryEntry[]> {
    return [...this.teams.values()].flatMap((team) => {
      const member = this.members.get(team.id + '\u0000' + personId);
      return member ? [{ team: copy(team), role: member.role, revision: this.teamProfileRevisions.get(team.id) ?? 0,
        profile: copy(this.teamProfiles.get(team.id) ?? initialTeamPresentation(team)) }] : [];
    }).sort((a, b) => a.team.name.localeCompare(b.team.name));
  }
  async readTeamPresentation(teamId: string): Promise<TeamPresentation | undefined> {
    const team = this.teams.get(teamId);
    if (team) return copy(this.teamProfiles.get(teamId) ?? initialTeamPresentation(team));
  }
  async readPersonProfile(personId: string): Promise<ProfileSnapshot | undefined> {
    const current = this.personProfiles.get(personId);
    if (current) return copy(current);
  }
  async readPublicPersonProfile(handle: string): Promise<PersonProfile | undefined> {
    const found = [...this.personProfiles.values()].find(({ profile }) => profile.handle === handle && profile.public);
    if (found) return copy(found.profile);
  }
  async readProfileAvatar(id: string, personId?: string): Promise<Uint8Array | undefined> {
    for (const [owner, avatar] of this.profileAvatars) {
      if (avatar.id === id && (owner === personId || this.personProfiles.get(owner)?.profile.public)) return avatar.image.slice();
    }
  }
  async writePersonProfile(input: PersonProfileWrite) {
    if (!this.persons.has(input.personId)) return err({ code: 'not-found', what: 'person', id: input.personId });
    const replay = this.profileMutations.get(input.proof.id);
    if (replay) return replay.contentHash === input.proof.contentHash ? ok(copy(replay.result)) :
      err({ code: 'conflict', reason: 'The profile request is already in use' });
    const previous = this.personProfiles.get(input.personId);
    if ((previous?.revision ?? 0) !== input.revision) return err({ code: 'conflict', reason: staleProfile });
    const sharedFollowIds = input.profile.sharedFollowIds ?? previous?.profile.sharedFollowIds;
    if (input.profile.sharedFollowIds?.length) {
      const follows = new Set(this.personalSettings.follows(input.personId));
      if (input.profile.sharedFollowIds.some((id) => !follows.has(id))) return err({ code: 'conflict', reason: ineligibleSharedFollows });
    }
    const same = [...this.personProfiles].some(([personId, { profile }]) => personId !== input.personId && profile.handle === input.profile.handle);
    if (same) return err({ code: 'conflict', reason: 'This username is already in use' });
    const result = { profile: copy({ ...input.profile, ...(sharedFollowIds ? { sharedFollowIds } : {}) }), revision: input.revision + 1 };
    this.personProfiles.set(input.personId, result);
    if (input.avatar) this.profileAvatars.set(input.personId, { ...input.avatar, image: input.avatar.image.slice() });
    else if (previous?.profile.avatarUrl !== result.profile.avatarUrl) this.profileAvatars.delete(input.personId);
    this.profileMutations.set(input.proof.id, { result, contentHash: input.proof.contentHash });
    return ok(copy(result));
  }
  async readPublicTeamPresentation(slug: string): Promise<TeamPresentation | undefined> {
    const team = [...this.teams.values()].find(({ name }) => name === slug);
    const profile = team && this.teamProfiles.get(team.id);
    if (profile?.public) return copy(profile);
  }
  async updateTeamPresentation(input: TeamProfileUpdate) {
    const role = this.members.get(input.teamId + '\u0000' + input.actorId)?.role;
    const team = this.teams.get(input.teamId);
    if (role !== 'owner' || !team) return err({ code: 'not-found', what: 'team', id: input.teamId });
    const replay = this.teamProfileMutations.get(input.proof.id);
    if (replay) return replay.contentHash === input.proof.contentHash ? ok(copy(replay.result)) :
      err({ code: 'conflict', reason: 'The team settings request is already in use' });
    const revision = this.teamProfileRevisions.get(input.teamId) ?? 0;
    if (revision !== input.revision) return err({ code: 'conflict', reason: staleTeamProfile });
    const result: TeamDirectoryEntry = { team: copy(team), role, profile: copy(input.profile), revision: revision + 1 };
    this.teamProfiles.set(input.teamId, result.profile);
    this.teamProfileRevisions.set(input.teamId, result.revision);
    this.teamProfileMutations.set(input.proof.id, { contentHash: input.proof.contentHash, result });
    return ok(copy(result));
  }

  async createInstance(input: NewInstance) {
    if (this.closed) return this.refuse('createInstance');
    if (!this.teams.has(input.teamId)) return err({ code: 'not-found', what: 'team', id: input.teamId });
    // Uniqueness per team, mirrored from the database's unique index (D45). If only one driver enforced it,
    // the suite would pass on one and the other would be free to drift -- which is the failure mode the
    // second implementation exists to catch, not one it should itself exhibit.
    if ([...this.instances.values()].some((i) => i.teamId === input.teamId && i.name === input.name)) {
      return err({ code: 'conflict', reason: `team ${input.teamId} already has an instance named "${input.name}"` });
    }
    const now = this.clock();
    const admitted = admit(InstanceSchema, {
      id: newId('inst'), teamId: input.teamId, name: input.name, template: input.template,
      ...(input.templateRef === undefined ? {} : { templateRef: input.templateRef }),
      state: input.state ?? 'pending', provider: input.provider ?? 'railway', createdAt: now, updatedAt: now,
    }, 'instance');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    this.instances.set(admitted.value.id, admitted.value);
    return ok(admitted.value);
  }
  async recordMarketplaceInstall(instance: Instance, verified: VerifiedMarketplaceInstall): Promise<StoreResult<Instance>> {
    if (this.closed) return this.refuse('recordMarketplaceInstall');
    const admitted = admit(MarketplaceInstallRecordSchema, { instance, verified }, 'marketplace install');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const { receipt, plan } = admitted.value.verified;
    if (!this.teams.has(instance.teamId)) return err({ code: 'not-found', what: 'team', id: instance.teamId });
    if (this.instances.has(instance.id) || [...this.instances.values()].some((i) => i.teamId === instance.teamId && i.name === instance.name)) {
      return err({ code: 'conflict', reason: 'This name already belongs to an instance' });
    }
    this.instances.set(instance.id, admitted.value.instance);
    this.marketplaceReceipts.set(instance.id, copy(receipt));
    if (plan) this.plans.set(instance.id, { instanceId: instance.id, planHash: plan.planHash, plan: copy(plan) });
    return ok(copy(instance));
  }

  async getMarketplaceInstall(teamId: string, name: string) {
    const instance = [...this.instances.values()].find((i) => i.teamId === teamId && i.name === name);
    const receipt = instance && this.marketplaceReceipts.get(instance.id);
    return instance && receipt ? copy({ instance, receipt }) : undefined;
  }

  async getMarketplaceReleasePin(instanceId: string, environment: MarketplaceReleasePin['environment']) {
    const pin = this.marketplaceReleasePins.get(`${instanceId}/${environment}`);
    return pin && copy(pin);
  }

  async listMarketplaceRecoveryCheckpoints(instanceId: string): Promise<MarketplaceRecoveryCheckpoint[]> {
    const checkpoints = this.marketplaceRecoveryCheckpoints.get(instanceId);
    return [...(checkpoints?.values() ?? [])].sort((a, b) =>
      b.recordedAt.localeCompare(a.recordedAt) || b.id.localeCompare(a.id)).slice(0, 20).map(copy);
  }

  async getMarketplaceRecoveryCheckpoint(instanceId: string, checkpointId: string): Promise<MarketplaceRecoveryCheckpoint | undefined> {
    const found = [...(this.marketplaceRecoveryCheckpoints.get(instanceId)?.values() ?? [])].find(({ id }) => id === checkpointId);
    return found && copy(found);
  }

  async latestStagingMarketplaceRecovery(instanceId: string): Promise<MarketplaceReleaseUpdateRecord | undefined> {
    const found = [...this.marketplaceReleaseUpdates.values()].filter(({ operation }) => operation.instanceId === instanceId &&
      operation.environment === 'staging' && operation.checkpointId && operation.restoreVolumeInstanceId)
      .sort((a, b) => b.operation.requestedAt.localeCompare(a.operation.requestedAt) || b.operation.id.localeCompare(a.operation.id))[0];
    return found && copy(found);
  }

  async recordMarketplaceRecoveryCheckpoint(instanceId: string, checkpoint: MarketplaceRecoveryCheckpoint): Promise<StoreResult<MarketplaceRecoveryCheckpoint>> {
    if (this.closed) return this.refuse('recordMarketplaceRecoveryCheckpoint');
    const parsed = MarketplaceRecoveryCheckpointSchema.parse(checkpoint);
    const checkpoints = this.marketplaceRecoveryCheckpoints.get(instanceId) ?? new Map<string, MarketplaceRecoveryCheckpoint>();
    const existing = checkpoints.get(parsed.backup.id);
    if (existing) return sameRecoverySelection(existing, parsed) ? ok(copy(existing)) :
      err({ code: 'conflict', reason: 'This backup already has a different checkpoint.' });
    if (!isDeepStrictEqual(this.marketplaceReleasePins.get(`${instanceId}/staging`), parsed.pin) ||
        this.instances.get(instanceId)?.state !== 'live') {
      return err({ code: 'conflict', reason: 'The verified staging pin changed. Refresh recovery checkpoints.' });
    }
    checkpoints.set(parsed.backup.id, parsed);
    this.marketplaceRecoveryCheckpoints.set(instanceId, checkpoints);
    return ok(copy(parsed));
  }

  async getMarketplaceReleaseUpdate(instanceId: string, operationId: string) {
    const record = this.marketplaceReleaseUpdates.get(operationId);
    return record?.operation.instanceId === instanceId ? copy(record) : undefined;
  }

  async latestStagingMarketplaceReleaseUpdate(instanceId: string): Promise<MarketplaceReleaseUpdateRecord | undefined> {
    const latest = [...this.marketplaceReleaseUpdates.values()].filter(({ operation }) =>
      operation.instanceId === instanceId && operation.environment === 'staging' &&
      (operation.action === 'stage' || operation.action === 'restore' && !operation.checkpointId))
      .sort((a, b) => b.operation.requestedAt.localeCompare(a.operation.requestedAt) || b.operation.id.localeCompare(a.operation.id))[0];
    return latest && copy(latest);
  }

  async latestProductionMarketplacePromotion(instanceId: string): Promise<MarketplaceReleaseUpdateRecord | undefined> {
    const latest = [...this.marketplaceReleaseUpdates.values()].filter(({ operation }) =>
      operation.instanceId === instanceId && operation.action === 'promote')
      .sort((a, b) => b.operation.requestedAt.localeCompare(a.operation.requestedAt) || b.operation.id.localeCompare(a.operation.id))[0];
    return latest && copy(latest);
  }

  async withMarketplaceReleaseExecution<T>(instanceId: string, execute: () => Promise<T>): Promise<T | undefined> {
    if (this.closed || this.marketplaceReleaseExecutions.has(instanceId)) return;
    this.marketplaceReleaseExecutions.add(instanceId);
    try { return await execute(); }
    finally { this.marketplaceReleaseExecutions.delete(instanceId); }
  }

  private readonly developmentSubscriptions = new Map<string, DevelopmentSubscription>();
  private readonly developmentPrices = new Map<string, Map<string, DevelopmentPrice>>();
  private readonly developmentPeriods = new Map<string, DevelopmentPeriod>();
  private readonly developmentContributors = new Map<string, DevelopmentContributorProfile>();

  async getDevelopmentSubscription(teamId: string, projectId: string) {
    return copy([...this.developmentSubscriptions.values()].reverse().find((r) => r.teamId === teamId && r.projectId === projectId));
  }

  async findDevelopmentSubscription(id: string, scope: string) {
    const record = this.developmentSubscriptions.get(id);
    return record?.scope === scope ? copy(record) : undefined;
  }

  async recordDevelopmentSubscription(input: DevelopmentSubscription) {
    const record = DevelopmentSubscriptionSchema.parse(input);
    const previous = this.developmentSubscriptions.get(record.id);
    if (previous && (previous.teamId !== record.teamId || previous.projectId !== record.projectId || previous.scope !== record.scope)) {
      throw new Error('Development subscription coordinates changed.');
    }
    if (record.status !== 'canceled' && [...this.developmentSubscriptions.values()].some(
      (r) => r.id !== record.id && r.teamId === record.teamId && r.projectId === record.projectId && r.status !== 'canceled',
    )) throw new Error('The team already has an open development subscription.');
    this.developmentSubscriptions.set(record.id, record);
  }

  async rememberDevelopmentPrice(scope: string, projectId: string, input: DevelopmentPrice) {
    const price = DevelopmentPriceSchema.parse(input);
    const key = JSON.stringify([scope, projectId]);
    const catalog = this.developmentPrices.get(key) ?? new Map<string, DevelopmentPrice>();
    const existing = catalog.get(price.stripePriceId);
    if (existing) return isDeepStrictEqual(existing, price);
    if ([...catalog.values()].some((entry) => entry.plan.id === price.plan.id)) return false;
    catalog.set(price.stripePriceId, price);
    this.developmentPrices.set(key, catalog);
    return true;
  }

  async getDevelopmentPrice(scope: string, projectId: string, stripePriceId: string) {
    return copy(this.developmentPrices.get(JSON.stringify([scope, projectId]))?.get(stripePriceId));
  }

  async recordDevelopmentPeriod(input: DevelopmentPeriod) {
    const period = DevelopmentPeriodSchema.parse(input);
    const subscription = await this.findDevelopmentSubscription(period.subscriptionId, period.scope);
    if (!subscription) throw new Error('Development period has no matching subscription.');
    const key = JSON.stringify([subscription.teamId, subscription.projectId, period.cycleStart]);
    const previous = this.developmentPeriods.get(key);
    const { payment: _payment, netPaidCredits: _units, late: _late, ...identity } = period;
    if (previous) {
      const { payment: _priorPayment, netPaidCredits: _priorUnits, late: _priorLate, ...priorIdentity } = previous;
      if (!isDeepStrictEqual(identity, priorIdentity)) throw new Error('The development invoice does not match the stored billing period.');
      if (previous.payment === 'refunded' || (previous.payment === 'paid' &&
        (period.payment === 'unpaid' || period.payment === 'paid' && previous.netPaidCredits !== undefined &&
          period.netPaidCredits !== undefined && previous.netPaidCredits <= period.netPaidCredits))) return;
    }
    if ([...this.developmentPeriods].some(([id, row]) => id !== key && row.scope === period.scope && row.invoiceRef === period.invoiceRef)) {
      throw new Error('The development invoice does not match the stored billing period.');
    }
    this.developmentPeriods.set(key, previous?.late ? { ...period, late: true } : period);
  }

  async getDevelopmentPeriod(teamId: string, projectId: string, cycleStart: string) {
    return copy(this.developmentPeriods.get(JSON.stringify([teamId, projectId, cycleStart])));
  }

  private readonly developmentAllocations = new Map<string, Map<string, DevelopmentAllocation>>();

  async listDevelopmentPeriods(teamId: string, projectId: string, scope: string, subscriptionId: string) {
    return [...this.developmentPeriods].flatMap(([key, period]) => {
      const [savedTeam, savedProject] = JSON.parse(key);
      return savedTeam === teamId && savedProject === projectId && period.scope === scope &&
        period.subscriptionId === subscriptionId ? [copy(period)] : [];
    }).sort((a, b) => b.cycleStart.localeCompare(a.cycleStart));
  }

  async getDevelopmentAllocatedCredits(scope: string, invoiceRef: string) {
    const budget = this.developmentAllocations.get(JSON.stringify([scope, invoiceRef]));
    return [...(budget?.values() ?? [])].reduce((total, current) => total + current.credits, this.paidProposalCredits(scope, invoiceRef));
  }

  private paidProposalCredits(scope: string, invoiceRef: string) {
    const period = [...this.developmentPeriods.entries()].find(([, row]) => row.scope === scope && row.invoiceRef === invoiceRef);
    if (!period) return 0;
    const [teamId, projectId, cycleStart] = JSON.parse(period[0]) as [string, string, string];
    const ballot = this.proposalBallots.get(this.proposalBallotKey(projectId, { kind: 'team', id: teamId }, cycleStart));
    const reserved = [...this.feedbackCredits].filter(([key, credit]) => JSON.parse(key)[0] === projectId &&
      credit.actorKind === 'team' && credit.actorId === teamId && credit.cycleStart === cycleStart && !credit.released)
      .reduce((sum, [, credit]) => sum + credit.credits, 0);
    return reserved + (ballot?.input.allocations.reduce((sum, row) => sum + row.credits, 0) ?? 0);
  }

  async putDevelopmentAllocation(teamId: string, projectId: string, now: string, input: DevelopmentAllocation): Promise<StoreResult<DevelopmentAllocation>> {
    const allocation = DevelopmentAllocationSchema.parse(input);
    const { cycleStart } = developmentCycle(new Date(now));
    const period = this.developmentPeriods.get(JSON.stringify([teamId, projectId, cycleStart]));
    if (period?.payment !== 'paid') return err({ code: 'conflict', reason: 'This cycle has no paid credit budget.' });
    const key = JSON.stringify([period.scope, period.invoiceRef]);
    const ledger = this.developmentAllocations.get(key) ?? new Map<string, DevelopmentAllocation>();
    const previous = ledger.get(allocation.id);
    if (previous?.state === 'recorded' && !isDeepStrictEqual(previous, allocation)) {
      return err({ code: 'conflict', reason: 'A recorded allocation cannot be changed.' });
    }
    const total = [...ledger.values()].filter(({ id }) => id !== allocation.id).reduce((sum, row) => sum + row.credits, allocation.credits);
    if (total + this.paidProposalCredits(period.scope, period.invoiceRef) > period.price.plan.monthlyCredits) return err({ code: 'conflict', reason: 'This cycle has insufficient credits.' });
    ledger.set(allocation.id, allocation);
    this.developmentAllocations.set(key, ledger);
    return ok(copy(allocation));
  }

  private readonly publicContributors = new Map<string, ContributorRecognitionProfile>();
  private readonly contributorRequests = new Map<string, ContributorRecognitionProfile | null>();

  async getContributorRecognition(teamId: string, projectId: string) {
    return copy(this.publicContributors.get(JSON.stringify([projectId, teamId])));
  }

  async saveContributorRecognition(scope: ContributorRecognitionScope, update: ContributorRecognitionUpdate): Promise<ContributorRecognitionResult> {
    const member = await this.getTeamMember(scope.teamId, scope.personId);
    if (!member.ok || member.value.role !== 'owner') return { status: 404 };
    const key = JSON.stringify([scope.projectId, scope.teamId, scope.personId, update.key]);
    const target = JSON.stringify([scope.projectId, scope.teamId]);
    const profile = update.profile ?? null;
    const prior = this.contributorRequests.get(key);
    if (prior !== undefined) return { status: isDeepStrictEqual(prior, profile) ? 200 : 409 };
    this.contributorRequests.set(key, copy(profile));
    if (profile) this.publicContributors.set(target, copy(profile));
    else this.publicContributors.delete(target);
    return { status: 200 };
  }

  async listContributorRecognition(projectId: string, startsAt: string, asOf: string) {
    const units = new Map<string, number>();
    for (const [key, period] of this.developmentPeriods) {
      const [team, project] = JSON.parse(key) as [string, string];
      if (project !== projectId || period.payment !== 'paid' || period.cycleStart < startsAt || period.cycleStart > asOf) continue;
      units.set(team, (units.get(team) ?? 0) + (period.netPaidCredits ?? period.price.plan.monthlyCredits));
    }
    const result: ContributorRecognition[] = [];
    for (const [id, paidUnits] of units) {
      const profile = this.publicContributors.get(JSON.stringify([projectId, id]));
      if (profile) result.push({ id, paidUnits, profile: copy(profile) });
    }
    return result;
  }

  async getDevelopmentContributor(teamId: string, projectId: string) {
    return copy(this.developmentContributors.get(JSON.stringify([teamId, projectId])));
  }

  async setDevelopmentContributor(teamId: string, projectId: string, profile: DevelopmentContributorProfile | undefined) {
    const key = JSON.stringify([teamId, projectId]);
    if (profile) this.developmentContributors.set(key, DevelopmentContributorProfileSchema.parse(profile));
    else this.developmentContributors.delete(key);
  }

  async listDevelopmentContributorCapacity(projectId: string, cycleStart: string) {
    const entries = [];
    for (const [teamId, team] of this.teams) {
      const period = await this.getDevelopmentPeriod(teamId, projectId, cycleStart);
      const profile = await this.getDevelopmentContributor(teamId, projectId);
      if (period?.payment === 'paid' && profile) entries.push({ teamId, name: team.name, credits: period.price.plan.monthlyCredits, profile });
    }
    return entries;
  }

  withMarketplacePaymentExecution<T>(orderId: string, execute: () => Promise<T>): Promise<T | undefined> {
    return this.withMarketplaceReleaseExecution('payment:' + orderId, execute);
  }

  async findMarketplaceReleaseUpdate(instanceId: string, idempotencyKey: string) {
    const record = [...this.marketplaceReleaseUpdates.values()].find((entry) =>
      entry.operation.instanceId === instanceId && entry.idempotencyKey === idempotencyKey);
    return record && copy(record);
  }

  async findRetainedMarketplaceRelease(instanceId: string, release: MarketplacePlatformAcquisitionInput) {
    const record = [...this.marketplaceReleaseUpdates.values()].find(({ operation }) =>
      operation.instanceId === instanceId && operation.state === 'verified' && matchesMarketplaceRelease(operation.release, release));
    return record && copy(record.candidate);
  }

  async recordMarketplaceReleaseUpdate(record: MarketplaceReleaseUpdateRecord): Promise<StoreResult<MarketplaceReleaseUpdateRecord>> {
    if (this.closed) return this.refuse('recordMarketplaceReleaseUpdate');
    const parsed = MarketplaceReleaseUpdateRecordSchema.parse(record);
    const { operation, previous, idempotencyKey, requestHash } = parsed;
    const { id, instanceId, environment } = operation;
    if (!this.marketplaceReceipts.get(instanceId)?.release.bundle) return err({ code: 'not-found', what: 'marketplace instance', id: instanceId });
    const operations = [...this.marketplaceReleaseUpdates.values()].filter((entry) => entry.operation.instanceId === instanceId);
    const replay = operations.find((entry) => entry.idempotencyKey === idempotencyKey);
    if (replay) return replay.requestHash === requestHash ? ok(copy(replay)) : err({ code: 'conflict', reason: 'This idempotency key is already in use.' });
    if (operations.some(({ operation }) => operation.environment === environment && operation.state === 'recorded' && !operation.cancelledAt)) {
      return err({ code: 'conflict', reason: 'Finish the recorded release operation for this environment before starting another.' });
    }
    const pinKey = `${instanceId}/${environment}`;
    const active = this.marketplaceReleasePins.get(pinKey);
    const reason = releaseUpdateConflict(parsed, active);
    if (reason) return err({ code: 'conflict', reason });
    if (!active) this.marketplaceReleasePins.set(pinKey, previous);
    this.marketplaceReleaseUpdates.set(id, parsed);
    await this.appendAudit({ actorKind: 'user', actorRef: operation.requestedBy, action: 'marketplace.release-update.recorded',
      target: instanceId, detail: { operationId: id, action: operation.action, environment } });
    return ok(copy(parsed));
  }

  async verifyMarketplaceReleaseUpdate(instanceId: string, operationId: string, evidence: MarketplaceReleasePin): Promise<StoreResult<MarketplaceReleaseUpdateRecord>> {
    if (this.closed) return this.refuse('verifyMarketplaceReleaseUpdate');
    const prior = this.marketplaceReleaseUpdates.get(operationId);
    if (prior?.operation.instanceId !== instanceId) return err({ code: 'not-found', what: 'release operation', id: operationId });
    const pin = MarketplaceReleasePinSchema.parse(evidence);
    if (prior.operation.state === 'verified') return ok(copy(prior));
    if (prior.operation.cancelledAt) return err({ code: 'conflict', reason: 'The release operation was cancelled.' });
    if (!releaseEvidenceMatches(prior, pin)) return err({ code: 'conflict', reason: 'Deployment evidence does not match the recorded release.' });
    const verified = { ...prior, operation: { ...prior.operation, state: 'verified' as const, evidence: pin } };
    this.marketplaceReleasePins.set(`${instanceId}/${pin.environment}`, pin);
    this.marketplaceReleaseUpdates.set(operationId, verified);
    return ok(copy(verified));
  }

  async cancelMarketplacePromotion(instanceId: string, operationId: string): Promise<StoreResult<MarketplaceReleaseUpdateRecord>> {
    const prior = this.marketplaceReleaseUpdates.get(operationId);
    if (prior?.operation.instanceId !== instanceId || prior.operation.action !== 'promote') {
      return err({ code: 'not-found', what: 'promotion', id: operationId });
    }
    if (prior.operation.state === 'verified') return err({ code: 'conflict', reason: 'The promotion already deployed.' });
    if (prior.operation.cancelledAt) return ok(copy(prior));
    const cancelled = { ...prior, operation: { ...prior.operation, cancelledAt: this.clock() } };
    this.marketplaceReleaseUpdates.set(operationId, cancelled);
    return ok(copy(cancelled));
  }

  async recordHostedStarter(input: NewHostedStarter): Promise<StoreResult<Instance>> {
    if (this.closed) return this.refuse('recordHostedStarter');
    if (!this.teams.has(input.teamId)) return err({ code: 'not-found', what: 'team', id: input.teamId });
    const existing = [...this.instances.values()].find(({ teamId, name }) => teamId === input.teamId && name === input.name);
    const current = existing && this.hostedStarters.get(existing.id);
    if (input.state !== 'live' && !current) return err({ code: 'not-found', what: 'hosted starter', id: input.name });
    const replacement = input.state === 'live' && current?.state === 'removed';
    if (existing && (!current || (!replacement && current.projectId !== input.projectId) || existing.template !== input.template ||
        (!replacement && existing.templateRef?.commitSha !== input.templateRef.commitSha) ||
        existing.templateRef?.repo !== input.templateRef.repo)) {
      return err({ code: 'conflict', reason: 'This name already belongs to a different instance' });
    }
    if ([...this.hostedStarters.values()].some((item) => item.projectId === input.projectId && item.instanceId !== existing?.id)) {
      return err({ code: 'conflict', reason: 'This project is already managed' });
    }
    if (existing && current && Date.parse(current.observedAt) >= Date.parse(input.observedAt)) {
      return ok(copy(existing));
    }

    const id = existing?.id ?? newId('inst');
    const staging = { instanceId: id, environment: 'staging', state: input.state, updatedAt: input.observedAt };
    const environments = [...this.envStates.values()].filter((row) => row.instanceId === id && row.environment !== 'staging');
    const instance = admit(InstanceSchema, {
      ...existing, id, teamId: input.teamId, name: input.name, template: input.template, templateRef: input.templateRef,
      state: rollupState([...environments, staging]), provider: 'railway', createdAt: existing?.createdAt ?? this.clock(), updatedAt: this.clock(),
    }, 'instance');
    if (!instance.accepted) return err({ code: 'conflict', reason: instance.reason });
    const observation = admit(HostedStarterSchema, {
      instanceId: id, projectId: input.projectId, state: input.state, observedAt: input.observedAt,
      deploymentId: input.state === 'live' ? input.deploymentId : current?.deploymentId,
      origin: input.state === 'live' ? input.origin : current?.origin,
    }, 'hosted starter');
    if (!observation.accepted) return err({ code: 'conflict', reason: observation.reason });

    this.instances.set(instance.value.id, instance.value);
    this.hostedStarters.set(instance.value.id, observation.value);
    this.envStates.set(`${id}\u0000staging`, staging);
    await this.appendAudit({ actorKind: 'controller', actorRef: 'private-launch-worker', action: input.state === 'live' ? 'hosting.verified' : `hosting.${input.state}`,
      target: id, at: input.observedAt, detail: { environment: 'staging', deploymentId: observation.value.deploymentId } });
    return ok(copy(instance.value));
  }

  async getHostedStarter(instanceId: string): Promise<StoreResult<HostedStarter>> {
    const found = this.hostedStarters.get(instanceId);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'hosted starter', id: instanceId });
  }

  async recordHostedAppCheck(input: Parameters<Store['recordHostedAppCheck']>[0]): Promise<void> {
    const hosting = this.hostedStarters.get(input.instanceId);
    if (this.closed || hosting?.state !== 'live' || hosting.deploymentId !== input.deploymentId) return;
    const next = nextAppCheck(this.hostedChecks.get(input.instanceId), input);
    if (!next) return;
    this.hostedChecks.set(input.instanceId, next.check);
    if (next.changed) await this.appendAudit({
      actorKind: 'controller', actorRef: 'private-app-check', action: `availability.${next.changed}`,
      target: input.instanceId, at: input.checkedAt, detail: { environment: 'staging' },
    });
  }

  async getHostedAppCheck(instanceId: string): Promise<HostedAppCheck | undefined> {
    const check = this.hostedChecks.get(instanceId);
    return check && copy(check);
  }

  async getInstance(id: string) {
    const found = this.instances.get(id);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'instance', id });
  }
  async listInstances(teamId?: string) {
    const all = [...this.instances.values()].map(copy);
    return teamId ? all.filter((i) => i.teamId === teamId) : all;
  }
  async updateInstanceState(id: string, state: Instance['state'], patch: { desiredPlanHash?: string; lastAppliedPlanHash?: string } = {}) {
    if (this.closed) return this.refuse('updateInstanceState');
    const found = this.instances.get(id);
    if (!found) return err({ code: 'not-found', what: 'instance', id });
    const admitted = admit(InstanceSchema, {
      ...found,
      state,
      updatedAt: this.clock(),
      ...(patch.desiredPlanHash === undefined ? {} : { desiredPlanHash: patch.desiredPlanHash }),
      ...(patch.lastAppliedPlanHash === undefined ? {} : { lastAppliedPlanHash: patch.lastAppliedPlanHash }),
    }, 'instance');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    this.instances.set(id, admitted.value);
    return ok(admitted.value);
  }

  async listAppEnvironments(teamId: string, appId: string) {
    if (this.appDrafts.get(appId)?.teamId !== teamId) return [];
    return [...this.appEnvironments.values()].filter((row) => row.appId === appId)
      .sort((a, b) => a.name.localeCompare(b.name)).map(copy);
  }

  private saveAppEnvironment(input: AppEnvironmentCreate | AppEnvironmentWrite): AppEnvironmentWriteResult {
    let draft = AppEnvironmentDraftSchema.parse(input.draft);
    const app = this.appDrafts.get(draft.appId);
    const member = this.members.get(draft.teamId + '\u0000' + input.actorId);
    if (!member || app?.teamId !== draft.teamId) return { status: 'missing' };
    if (member.role !== 'owner') return { status: 'forbidden' };
    const updating = 'previousRevision' in input;
    const request = JSON.stringify([draft.appId, input.actorId, updating, input.key]);
    const replay = this.appEnvironmentEdits.get(request);
    const name = JSON.stringify([draft.appId, draft.name]);
    const existing = this.appEnvironments.get(name);

    if (replay) return copy(appEnvironmentReplay(replay, input.requestHash));
    if ((!updating || !input.change) && appDraftDefinitionDigest(app) !== draft.mappings.definitionDigest) return { status: 'stale' };
    if (this.appRemovalFence(draft.appId, draft.name)) return { status: 'conflict' };
    if (updating && !existing) return { status: 'missing' };
    if (updating && existing?.revision !== input.previousRevision) return { status: 'stale' };
    if (!updating) {
      if (existing) return { status: 'conflict' };
      if ([...this.appEnvironments.values()].filter((row) => row.appId === draft.appId).length >= 100) return { status: 'limit' };
    }
    if (updating && existing) draft = mergeAppEnvironmentWrite(draft, existing, input.change);
    this.appEnvironments.set(name, draft);
    this.appEnvironmentEdits.set(request, { ...input, draft });
    return { status: 'saved', draft: copy(draft) };
  }

  async createAppEnvironment(input: AppEnvironmentCreate) { return this.saveAppEnvironment(input); }
  async writeAppEnvironment(input: AppEnvironmentWrite) { return this.saveAppEnvironment(input); }

  async reserveAppDraft(input: AppDraft) {
    const draft = AppDraftSchema.parse(input);
    const records = [...this.appDrafts.values()];
    const team = records.filter((entry) => entry.teamId === draft.teamId);
    if (this.closed || !this.teams.has(draft.teamId) || !this.persons.has(draft.authorId)) return;
    const replay = team.find((entry) => entry.authorId === draft.authorId && entry.requestDigest === draft.requestDigest);
    if (replay) return replay.inputDigest === draft.inputDigest ? AppDraftSchema.parse(replay) : undefined;
    if (team.some((entry) => entry.slug === draft.slug) || this.appDrafts.has(draft.id) ||
        records.some((entry) => entry.operationId === draft.operationId)) return;
    this.appDrafts.set(draft.id, draft);
    return AppDraftSchema.parse(draft);
  }

  private readonly appDefinitionRevisions = new Map<string, AppDraft>();
  private readonly publicationDrafts = new Map<string, PublicationDraftRecord>();

  async listPublicationDrafts(teamId: string, kind: PublicationDraftRecord['kind']) {
    return [...this.publicationDrafts.values()].filter((record) => record.teamId === teamId && record.kind === kind).map(copy);
  }

  async readPublicationDraft(teamId: string, id: string) {
    const record = this.publicationDrafts.get(teamId + '\u0000' + id);
    return record && copy(record);
  }

  async writePublicationDraft(record: PublicationDraftRecord, previousRevision?: string) {
    const key = record.teamId + '\u0000' + record.id;
    const prior = this.publicationDrafts.get(key);
    if (this.closed || prior?.revision !== previousRevision || prior && prior.kind !== record.kind) return;
    this.publicationDrafts.set(key, copy(record));
    return copy(record);
  }

  async reviseAppDraft(input: AppDraft, expectedOperationId: string) {
    const next = AppDraftSchema.parse(input);
    const current = this.appDrafts.get(next.id);
    const replay = [...this.appDefinitionRevisions.values(), ...this.appDrafts.values()].find((entry) =>
      entry.teamId === next.teamId && entry.authorId === next.authorId && entry.requestDigest === next.requestDigest);
    if (replay) return replay.inputDigest === next.inputDigest ? AppDraftSchema.parse(replay) : undefined;
    if (this.closed || current?.teamId !== next.teamId || current.operationId !== expectedOperationId ||
      current.slug !== next.slug || Boolean(current.compose) !== Boolean(next.compose)) return;
    this.appDefinitionRevisions.set(current.operationId, current);
    this.appDrafts.set(next.id, next);
    return AppDraftSchema.parse(next);
  }

  async findAppDefinition(teamId: string, appId: string, digest: string) {
    const current = await this.findAppDraft(teamId, { id: appId });
    if (current && appDraftDefinitionDigest(current) === digest) return current;
    const past = [...this.appDefinitionRevisions.values()].find((entry) => entry.teamId === teamId && entry.id === appId &&
      appDraftDefinitionDigest(entry) === digest);
    return past && AppDraftSchema.parse(past);
  }

  async listAppDrafts(teamId: string) {
    if (this.closed) return [];
    return [...this.appDrafts.values()].filter((entry) => entry.teamId === teamId).map((entry) => AppDraftSchema.parse(entry));
  }

  async findAppDraft(teamId: string, address: { id: string } | { slug: string }) {
    if (this.closed) return;
    const found = 'id' in address ? this.appDrafts.get(address.id)
      : [...this.appDrafts.values()].find((entry) => entry.teamId === teamId && entry.slug === address.slug);
    return found?.teamId === teamId ? AppDraftSchema.parse(found) : undefined;
  }

  async findAppDraftByRequest(teamId: string, authorId: string, requestDigest: string) {
    const found = [...this.appDrafts.values(), ...this.appDefinitionRevisions.values()].find((draft) =>
      draft.teamId === teamId && draft.authorId === authorId && draft.requestDigest === requestDigest);
    return found && AppDraftSchema.parse(found);
  }

  async findAppDraftByOperation(operationId: string) {
    if (this.closed) return;
    const found = [...this.appDrafts.values()].find((entry) => entry.operationId === operationId) ?? this.appDefinitionRevisions.get(operationId);
    return found && AppDraftSchema.parse(found);
  }

  async putRepoConnection(conn: RepoConnection) {
    if (this.closed) return this.refuse('putRepoConnection');
    const admitted = admit(RepoConnectionSchema, conn, 'repo connection');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    if (!this.instances.has(admitted.value.instanceId)) return err({ code: 'not-found', what: 'instance', id: admitted.value.instanceId });
    this.repos.set(admitted.value.instanceId, admitted.value);
    return ok(admitted.value);
  }
  async getRepoConnection(instanceId: string) {
    const found = this.repos.get(instanceId);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'repo connection', id: instanceId });
  }
  async putProviderConnection(conn: ProviderConnection) {
    if (this.closed) return this.refuse('putProviderConnection');
    const admitted = admit(ProviderConnectionSchema, conn, 'provider connection');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    if (!this.instances.has(admitted.value.instanceId)) return err({ code: 'not-found', what: 'instance', id: admitted.value.instanceId });
    this.providers.set(admitted.value.instanceId, admitted.value);
    return ok(admitted.value);
  }
  async getProviderConnection(instanceId: string) {
    const found = this.providers.get(instanceId);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'provider connection', id: instanceId });
  }

  async resolvePerson(input: { issuer: string; subject: string; kind?: Person['kind']; label?: string }) {
    if (this.closed) return this.refuse('resolvePerson');
    const existing = this.identities.get(`${input.issuer}\u0000${input.subject}`);
    if (existing) {
      const person = this.persons.get(existing.personId);
      if (person) return ok({ person: copy(person), created: false });
    }
    const person = admit(PersonSchema, { id: newId('person'), kind: input.kind ?? 'human', ...(input.label === undefined ? {} : { label: input.label }), createdAt: this.clock() }, 'person');
    if (!person.accepted) return err({ code: 'conflict', reason: person.reason });
    this.persons.set(person.value.id, person.value);
    const linked = await this.linkIdentity({ personId: person.value.id, issuer: input.issuer, subject: input.subject });
    if (!linked.ok) {
      this.persons.delete(person.value.id);
      return err({ code: 'conflict', reason: `identity link refused: ${reasonOf(linked)}` });
    }
    return ok({ person: copy(person.value), created: true });
  }
  async rebindLocalIdentityIssuer(previous: string, current: string) {
    if (this.closed) throw new Error('The store is closed');
    const bindings = [...this.identities.values()].filter(({ issuer }) => issuer === previous);
    for (const { subject, personId } of bindings) {
      const target = this.identities.get(`${current}\u0000${subject}`);
      if (target && target.personId !== personId) throw new Error('The new identity address already has a conflicting account binding');
    }
    for (const binding of bindings) {
      const key = `${current}\u0000${binding.subject}`;
      if (!this.identities.has(key)) this.identities.set(key, { ...binding, issuer: current });
    }
    for (const [personId, preference] of this.notificationEmail) {
      if (preference.issuer === previous) this.notificationEmail.set(personId, { ...preference, issuer: current });
    }
  }

  async getPerson(id: string) {
    const found = this.persons.get(id);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'person', id });
  }
  async listPersons() {
    return [...this.persons.values()].map(copy);
  }
  async linkIdentity(input: { personId: string; issuer: string; subject: string }) {
    if (this.closed) return this.refuse('linkIdentity');
    if (!this.persons.has(input.personId)) return err({ code: 'not-found', what: 'person', id: input.personId });
    const admitted = admit(IdentitySchema, { ...input, verifiedAt: this.clock() }, 'identity');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const key = `${admitted.value.issuer}\u0000${admitted.value.subject}`;
    const existing = this.identities.get(key);
    if (existing && existing.personId !== input.personId) return err({ code: 'conflict', reason: 'identity already linked' });
    this.identities.set(key, admitted.value);
    return ok(copy(admitted.value));
  }
  async unlinkIdentity(issuer: string, subject: string) {
    return this.removeIdentity(issuer, subject);
  }

  async unlinkOwnedIdentity(issuer: string, subject: string, personId: string) {
    return this.removeIdentity(issuer, subject, personId);
  }

  private async removeIdentity(issuer: string, subject: string, expectedPersonId?: string) {
    const key = `${issuer}\u0000${subject}`;
    const personId = this.identities.get(key)?.personId;
    const existed = (expectedPersonId === undefined || personId === expectedPersonId) && this.identities.delete(key);
    if (!existed) return err({ code: 'not-found', what: 'identity', id: `${issuer}/${subject}` });
    if (personId) {
      const preference = this.notificationEmail.get(personId);
      if (preference?.issuer === issuer && preference.subject === subject) this.notificationEmail.delete(personId);
    }
    return ok({ removed: true });
  }
  async listIdentities(personId: string) {
    return [...this.identities.values()].filter((i) => i.personId === personId).map(copy);
  }
  async getPersonByIdentity(issuer: string, subject: string) {
    const identity = this.identities.get(`${issuer}\u0000${subject}`);
    const person = identity ? this.persons.get(identity.personId) : undefined;
    return person ? ok(copy(person)) : err({ code: 'not-found', what: 'person', id: `${issuer}/${subject}` });
  }

  async getHubSignIn(teamId: string) {
    return copy(this.hubSignIn.get(teamId));
  }

  async setHubSignIn(teamId: string, trust: HubSignInTrust | undefined) {
    if (!this.teams.has(teamId)) throw new Error('Hub sign-in requires an existing workspace');
    if (trust) this.hubSignIn.set(teamId, copy(trust));
    else this.hubSignIn.delete(teamId);
  }

  async putTeamMember(member: Omit<TeamMember, 'addedAt'> & { addedAt?: string }) {
    if (this.closed) return this.refuse('putTeamMember');
    if (!this.teams.has(member.teamId)) return err({ code: 'not-found', what: 'team', id: member.teamId });
    if (!this.persons.has(member.personId)) return err({ code: 'not-found', what: 'person', id: member.personId });
    const admitted = admit(TeamMemberSchema, { ...member, addedAt: member.addedAt ?? this.clock() }, 'team member');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const key = `${admitted.value.teamId}\u0000${admitted.value.personId}`;
    this.members.set(key, admitted.value);
    this.memberRevisions.set(key, randomUUID());
    return ok(admitted.value);
  }
  async getTeamMember(teamId: string, personId: string) {
    const found = this.members.get(`${teamId}\u0000${personId}`);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'team membership', id: `${teamId}/${personId}` });
  }
  async readTeamMemberRevision(teamId: string, personId: string) {
    const key = `${teamId}\u0000${personId}`;
    const member = this.members.get(key);
    if (!member) return;
    const revision = this.memberRevisions.get(key) ?? randomUUID();
    this.memberRevisions.set(key, revision);
    return { member: copy(member), revision };
  }
  async listTeamMembers(teamId: string) {
    return [...this.members.values()].filter((m) => m.teamId === teamId).map(copy);
  }

  async changeTeamMember(teamId: string, actorId: string, personId: string, role: TeamRole | null,
    proof?: TeamMemberChangeProof): Promise<StoreResult<TeamMember>> {
    if (this.closed) return this.refuse('changeTeamMember');
    const owner = this.members.get(`${teamId}\u0000${actorId}`);
    if (owner?.role !== 'owner') return err({ code: 'not-found', what: 'ownership', id: teamId });
    if (actorId === personId) {
      const sole = ![...this.members.values()].some((member) => member.teamId === teamId && member.role === 'owner' && member.personId !== personId);
      return err({ code: 'conflict', reason: sole && role !== 'owner' ? lastOwnerRequired : 'Another owner must change your membership' });
    }
    const operation = proof?.idempotency;
    const replay = operation && this.memberMutations.get(operation.id);
    if (replay) return replay.contentHash === operation?.contentHash ? ok(copy(replay.result)) :
      err({ code: 'conflict', reason: 'The membership request is already in use' });
    const key = `${teamId}\u0000${personId}`;
    const member = this.members.get(key);
    if (!member) return err({ code: 'not-found', what: 'team membership', id: personId });
    if (proof?.revision && this.memberRevisions.get(key) !== proof.revision) return err({ code: 'conflict', reason: staleMembership });
    if (role === null) {
      this.members.delete(key);
      this.memberRevisions.delete(key);
      if (operation) this.memberMutations.set(operation.id, { contentHash: operation.contentHash, result: copy(member) });
      return ok(copy(member));
    }
    const updated = { ...member, role };
    this.members.set(key, updated);
    this.memberRevisions.set(key, randomUUID());
    if (operation) this.memberMutations.set(operation.id, { contentHash: operation.contentHash, result: copy(updated) });
    return ok(copy(updated));
  }

  async teamsForPerson(personId: string) {
    return [...this.members.values()].filter((m) => m.personId === personId).map((m) => m.teamId);
  }

  publishCapability(offer: NewCapabilityOffer) { return this.saveCapabilityOffer(offer, false); }
  ensureCapabilityOffer(offer: NewCapabilityOffer) { return this.saveCapabilityOffer(offer, true); }

  private async saveCapabilityOffer(offer: NewCapabilityOffer, preserve: boolean) {
    if (this.closed) return this.refuse('publishCapability');
    if (!this.instances.has(offer.instanceId)) return err({ code: 'not-found', what: 'instance', id: offer.instanceId });
    const admitted = admit(CapabilityOfferSchema, { ...offer, publishedAt: offer.publishedAt ?? this.clock() }, 'capability offer');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const key = `${admitted.value.instanceId}\u0000${admitted.value.capability}`;
    const existing = this.offers.get(key);
    if (preserve && existing) return ok(copy(existing));
    this.offers.set(key, admitted.value);
    return ok(admitted.value);
  }
  async getCapabilityOffer(instanceId: string, capability: string) {
    const found = this.offers.get(`${instanceId}\u0000${capability}`);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'capability offer', id: `${instanceId}/${capability}` });
  }
  async listCapabilityOffers(teamId?: string) {
    return [...this.offers.values()].filter((o) => teamId === undefined || o.teamId === teamId).map(copy);
  }

  async shareCapability(share: NewCapabilityShare) {
    if (this.closed) return this.refuse('shareCapability');
    if (!this.offers.has(`${share.instanceId}\u0000${share.capability}`)) return err({ code: 'not-found', what: 'capability offer', id: `${share.instanceId}/${share.capability}` });
    const admitted = admit(CapabilityShareSchema, { ...share, sharedAt: share.sharedAt ?? this.clock() }, 'capability share');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    this.shares.set(`${admitted.value.instanceId}\u0000${admitted.value.capability}\u0000${admitted.value.toTeamId}`, admitted.value);
    return ok(admitted.value);
  }
  async revokeCapabilityShare(instanceId: string, capability: string, toTeamId: string) {
    if (this.closed) return this.refuse('revokeCapabilityShare');
    const key = `${instanceId}\u0000${capability}\u0000${toTeamId}`;
    const existed = this.shares.delete(key);
    if (!existed) return err({ code: 'not-found', what: 'capability share', id: key.replace(/\u0000/g, '/') });
    // D42: the running app keeps its configuration; the *intent* is withdrawn, so bindings that depended on
    // this share go stale rather than vanishing.
    for (const [key2, binding] of this.bindings.entries()) {
      if (binding.providerInstanceId === instanceId && binding.capability === capability) {
        const consumer = this.instances.get(binding.consumerInstanceId);
        const stillShared = [...this.shares.values()].some((s) => s.instanceId === instanceId && s.capability === capability
          && (s.toTeamId === (consumer?.teamId ?? '') || s.toTeamId === '*'));
        if (!stillShared && binding.state === 'bound') {
          this.bindings.set(key2, { ...binding, state: 'stale' });
        }
      }
    }
    return ok({ revoked: true });
  }
  async listCapabilityShares(instanceId: string, capability?: string) {
    return [...this.shares.values()].filter((s) => s.instanceId === instanceId && (capability === undefined || s.capability === capability)).map(copy);
  }
  async availableOffersForTeam(teamId: string, capability?: string) {
    const own = [...this.offers.values()].filter((o) => o.teamId === teamId);
    const shared = [...this.offers.values()].filter((o) => o.teamId !== teamId
      && [...this.shares.values()].some((s) => s.instanceId === o.instanceId && s.capability === o.capability && (s.toTeamId === teamId || s.toTeamId === '*')));
    const all = [...own, ...shared].filter((o) => capability === undefined || o.capability === capability);
    return all.map(copy);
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
    if (this.closed) return this.refuse('bindCapability');
    const admitted = admit(BindingRecordSchema, { ...binding, boundAt: binding.boundAt ?? this.clock() }, 'binding');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    const b = admitted.value;
    if (!this.instances.has(b.consumerInstanceId)) return err({ code: 'not-found', what: 'instance', id: b.consumerInstanceId });
    const key = `${b.consumerInstanceId}\u0000${b.capability}`;
    const existing = this.bindings.get(key);
    if (preserve && existing) return ok(copy(existing));
    if (b.capability === 'identity' && this.hasIdentityClient(b.consumerInstanceId)) {
      return err({ code: 'conflict', reason: 'Revoke the identity client before replacing this binding.' });
    }
    this.bindings.set(key, b);
    return ok(b);
  }
  async getBinding(consumerInstanceId: string, capability: string) {
    const found = this.bindings.get(`${consumerInstanceId}\u0000${capability}`);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'binding', id: `${consumerInstanceId}/${capability}` });
  }
  async listBindings(consumerInstanceId: string) {
    return [...this.bindings.values()].filter((b) => b.consumerInstanceId === consumerInstanceId).map(copy);
  }
  async listConsumers(providerInstanceId: string, capability?: string) {
    return [...this.bindings.values()].filter((b) => b.providerInstanceId === providerInstanceId && (capability === undefined || b.capability === capability)).map(copy);
  }
  async unbindCapability(consumerInstanceId: string, capability: string) {
    if (this.closed) return this.refuse('unbindCapability');
    if (capability === 'identity' && this.hasIdentityClient(consumerInstanceId)) {
      return err({ code: 'conflict', reason: 'Revoke the identity client before removing this binding.' });
    }
    const key = `${consumerInstanceId}\u0000${capability}`;
    const existed = this.bindings.delete(key);
    if (!existed) return err({ code: 'not-found', what: 'binding', id: key.replace(/\u0000/g, '/') });
    return ok({ removed: true });
  }

  private hasIdentityClient(consumerInstanceId: string) {
    return ['production', 'staging'].some((environment) => this.identityClients.has(consumerInstanceId + '\u0000' + environment));
  }

  async reserveIdentityClient(input: IdentityClientTarget) {
    const target = IdentityClientTargetSchema.parse(input);
    if (!z.uuid().safeParse(target.consumerInstanceId).success) return this.writeIdentityClientReservation(target);
    return this.withAppDeploymentExecution(target.consumerInstanceId, async () => {
      if (await this.hasAppRemovalFence(target.consumerInstanceId, target.environment)) return;
      return this.writeIdentityClientReservation(target);
    });
  }

  private writeIdentityClientReservation(target: IdentityClientTarget) {
    const { consumerInstanceId, providerInstanceId, teamId, environment, boundAt } = target;
    const consumer = this.instances.get(consumerInstanceId);
    const provider = this.instances.get(providerInstanceId);
    const binding = this.bindings.get(consumerInstanceId + '\u0000identity');
    if (this.closed || consumer?.teamId !== teamId || provider?.teamId !== teamId ||
        [consumer.state, provider.state].some((state) => state === 'deprovisioning' || state === 'removed') ||
        binding?.providerInstanceId !== providerInstanceId || binding.state !== 'bound' || binding.boundAt !== boundAt) return;
    const key = consumerInstanceId + '\u0000' + environment;
    const existing = this.identityClients.get(key);
    if (existing) return copy(existing);
    this.identityClients.set(key, target);
    return copy(target);
  }

  async getIdentityClient(consumerInstanceId: string, environment: IdentityClientTarget['environment']) {
    const target = this.identityClients.get(consumerInstanceId + '\u0000' + environment);
    return target && copy(target);
  }

  async releaseIdentityClient(input: IdentityClientTarget) {
    const target = IdentityClientTargetSchema.parse(input);
    const key = target.consumerInstanceId + '\u0000' + target.environment;
    if (JSON.stringify(this.identityClients.get(key)) === JSON.stringify(target)) this.identityClients.delete(key);
  }

  async createInvitation(input: NewInvitation) {
    if (this.closed) return this.refuse('createInvitation');
    if (!this.teams.has(input.teamId)) return err({ code: 'not-found', what: 'team', id: input.teamId });
    const email = normaliseEmail(input.email);
    // The same rule the partial unique index enforces in Postgres: one pending invitation per address per
    // team. Refused as a conflict rather than silently replaced, because replacing would withdraw a live
    // invitation that the invited person may already be acting on.
    if ([...this.invitations.values()].some((i) => i.teamId === input.teamId && i.email === email && i.state === 'pending')) {
      return err({ code: 'conflict', reason: `a pending invitation already exists for ${email} in this team` });
    }
    const now = this.clock();
    const ttl = input.ttlDays ?? 14;
    const admitted = admit(InvitationSchema, {
      id: newId('inv'), teamId: input.teamId, email, role: input.role, state: 'pending', invitedBy: input.invitedBy,
      createdAt: now, expiresAt: new Date(Date.parse(now) + ttl * 86_400_000).toISOString(),
    }, 'invitation');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    this.invitations.set(admitted.value.id, admitted.value);
    return ok(copy(admitted.value));
  }
  async getInvitation(id: string) {
    const found = this.invitations.get(id);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'invitation', id });
  }

  async writeTeamInvitation(input: TeamInvitationWrite) {
    if (this.closed) return this.refuse('writeTeamInvitation');
    const role = this.members.get(input.teamId + '\u0000' + input.actorId)?.role;
    if (role !== 'owner') return err({ code: 'not-found', what: 'team', id: input.teamId });
    const parsed = admit(InvitationSchema, pendingTeamInvitation(input, this.clock()), 'team invitation');
    if (!parsed.accepted) return err({ code: 'conflict', reason: parsed.reason });
    const planned = parsed.value;
    const existing = this.invitations.get(input.id);
    if (existing) {
      const matches = existing.teamId === input.teamId && existing.invitedBy === input.actorId && existing.email === planned.email &&
        existing.role === input.role && this.replacedInvitations.get(input.id) === input.replacesId;
      return matches ? ok({ invitation: copy(this.ageIfExpired(existing)), created: false }) :
        err({ code: 'conflict', reason: 'The invitation request is already in use' });
    }
    const previous = input.replacesId ? this.invitations.get(input.replacesId) : undefined;
    if (input.replacesId && (!previous || previous.teamId !== input.teamId)) {
      return err({ code: 'not-found', what: 'invitation', id: input.replacesId });
    }
    if (previous && this.ageIfExpired(previous).state !== 'pending') {
      return err({ code: 'conflict', reason: 'Only a pending invitation can be replaced' });
    }
    const conflict = [...this.invitations.values()].some((invitation) =>
      invitation.id !== input.replacesId && invitation.teamId === input.teamId &&
      invitation.email === planned.email && this.ageIfExpired(invitation).state === 'pending');
    if (conflict) return err({ code: 'conflict', reason: 'This address already has a pending team invitation' });
    if (previous) this.invitations.set(previous.id, { ...previous, state: 'revoked', revokedAt: planned.createdAt });
    if (input.replacesId) this.replacedInvitations.set(input.id, input.replacesId);
    this.invitations.set(input.id, planned);
    return ok({ invitation: copy(planned), created: true });
  }
  async listInvitations(teamId: string) {
    return [...this.invitations.values()].filter((i) => i.teamId === teamId).map((i) => copy(this.ageIfExpired(i)));
  }
  async findInvitationsForEmail(email: string) {
    const wanted = normaliseEmail(email);
    return [...this.invitations.values()].filter((i) => i.email === wanted).map((i) => copy(this.ageIfExpired(i)));
  }
  private ageIfExpired(invitation: Invitation): Invitation {
    // Expiry is observed on read rather than by a sweeper: a pending row past its date has no different
    // *meaning*, only a different truth-value for acceptance, and a background job that "fixes" it would be a
    // second answer to the same question.
    if (invitation.state === 'pending' && Date.parse(invitation.expiresAt) <= Date.parse(this.clock())) {
      const aged = { ...invitation, state: 'expired' as const };
      this.invitations.set(invitation.id, aged);
      return aged;
    }
    return invitation;
  }
  async acceptInvitation(invitationId: string, personId: string) {
    const current = this.invitations.get(invitationId);
    if (!current) return err({ code: 'not-found', what: 'invitation', id: invitationId });
    const aged = this.ageIfExpired(current);
    if (aged.state !== 'pending') return err({ code: 'conflict', reason: `invitation is ${aged.state}` });
    if (!this.persons.has(personId)) return err({ code: 'not-found', what: 'person', id: personId });
    const now = this.clock();
    const accepted: Invitation = { ...aged, state: 'accepted', acceptedBy: personId, acceptedAt: now };
    // Both writes or neither, in this order: the membership is the thing that grants, so it must not exist
    // without the recorded acceptance, and an accepted invitation granting nothing is a lie in the other
    // direction. The double has no transaction; the database does, and the shared suite asserts the outcome.
    const memberKey = `${accepted.teamId}\u0000${personId}`;
    const existing = this.members.get(memberKey);
    const member: TeamMember = existing ?? { teamId: accepted.teamId, personId, role: accepted.role, addedAt: now };
    this.members.set(memberKey, member);
    this.invitations.set(invitationId, accepted);
    return ok({ invitation: copy(accepted), member: copy(member) });
  }
  async revokeInvitation(id: string) {
    const found = this.invitations.get(id);
    if (!found) return err({ code: 'not-found', what: 'invitation', id });
    if (found.state === 'accepted') return err({ code: 'conflict', reason: 'an accepted invitation is a membership; remove the member instead' });
    const revoked: Invitation = { ...found, state: 'revoked', revokedAt: this.clock() };
    this.invitations.set(id, revoked);
    return ok(copy(revoked));
  }
  async setInvitationEmailResult(id: string, result: { receipt?: string; error?: string }) {
    const found = this.invitations.get(id);
    if (!found) return err({ code: 'not-found', what: 'invitation', id });
    const updated: Invitation = { ...found, ...(result.receipt ? { emailReceipt: result.receipt } : {}),
      ...(result.error ? { emailError: result.error } : {}) };
    this.invitations.set(id, updated);
    return ok(copy(updated));
  }
  async claimInvitationResend({ id, invitationId, teamId, actorId }: { id: string; invitationId: string; teamId: string; actorId: string }) {
    const invitation = this.invitations.get(invitationId);
    const member = this.members.get(teamId + '\u0000' + actorId);
    if (member?.role !== 'owner' || !invitation || invitation.teamId !== teamId ||
      this.ageIfExpired(invitation).state !== 'pending' || this.invitationMailAttempts.has(id)) return false;
    this.invitationMailAttempts.add(id);
    return true;
  }

  async setInstanceEnvironment(input: { instanceId: string; environment: string; state: Instance['state']; appliedPlanHash?: string; attestationId?: string }) {
    if (this.closed) return this.refuse('setInstanceEnvironment');
    if (!this.instances.has(input.instanceId)) return err({ code: 'not-found', what: 'instance', id: input.instanceId });
    // A patch, not a replace: a writer that mentions only the state must not silently shed the hash and the
    // attestation the row already carried -- the rollup would then be computed from rows that lost their own
    // provenance, and the first version of this driver did exactly that.
    const prior = this.envStates.get(`${input.instanceId}\u0000${input.environment}`);
    // Merged into locals first. The previous version inlined `a ?? b === undefined` inside a conditional
    // spread, which parses as `a ?? (b === undefined)` -- a boolean -- so the field was dropped whenever the
    // caller *did* supply it. The suite caught it; the bug was introduced by the fix for a different bug in
    // the same three lines, which is what a gate is for.
    const appliedPlanHash = input.appliedPlanHash ?? prior?.appliedPlanHash;
    const attestationId = input.attestationId ?? prior?.attestationId;
    const admitted = admit(InstanceEnvironmentStateSchema, {
      instanceId: input.instanceId, environment: input.environment, state: input.state,
      ...(appliedPlanHash === undefined ? {} : { appliedPlanHash }),
      ...(attestationId === undefined ? {} : { attestationId }),
      updatedAt: this.clock(),
    }, 'instance environment state');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    this.envStates.set(`${admitted.value.instanceId}\u0000${admitted.value.environment}`, admitted.value);
    return ok(admitted.value);
  }
  async getInstanceEnvironment(instanceId: string, environment: string) {
    const found = this.envStates.get(`${instanceId}\u0000${environment}`);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'instance environment', id: `${instanceId}/${environment}` });
  }
  async listInstanceEnvironments(instanceId: string) {
    return [...this.envStates.values()].filter((e) => e.instanceId === instanceId).sort((a, b) => a.environment.localeCompare(b.environment)).map(copy);
  }

  async putPlan(instanceId: string, plan: unknown, planHash: string) {
    if (this.closed) return this.refuse('putPlan');
    const receipt = this.marketplaceReceipts.get(instanceId);
    if (receipt && receipt.variant !== 'starter-template') {
      return err({ code: 'conflict', reason: 'The verified marketplace image plan is immutable' });
    }
    if (!this.instances.has(instanceId)) return err({ code: 'not-found', what: 'instance', id: instanceId });
    if (!/^[0-9a-f]{64}$/.test(planHash)) return err({ code: 'conflict', reason: `plan hash is not a bare 64-hex digest: ${planHash.slice(0, 24)}` });
    if (!plan || typeof plan !== 'object') return err({ code: 'conflict', reason: 'plan must be an object' });
    const record = { instanceId, planHash, plan: copy(plan) };
    this.plans.set(instanceId, record);
    return ok(copy(record));
  }
  async putArtifact(artifact: Omit<ArtifactRecord, 'reportedAt'> & { reportedAt?: string }) {
    if (this.closed) return this.refuse('putArtifact');
    if (!this.instances.has(artifact.instanceId)) return err({ code: 'not-found', what: 'instance', id: artifact.instanceId });
    // Validated here as well as in the Postgres driver. Without it the double accepts a tag where the real
    // store refuses one, the shared suite passes, and the next time it runs against Postgres it fails --
    // which is the asymmetry the rule of two exists to remove.
    const checked = ArtifactRecordSchema.safeParse({ ...artifact, reportedAt: artifact.reportedAt ?? this.clock() });
    if (!checked.success) return err({ code: 'conflict', reason: `artifact is not well-formed: ${z.prettifyError(checked.error)}` });
    const record: ArtifactRecord = {
      instanceId: artifact.instanceId,
      service: artifact.service,
      image: artifact.image,
      digest: artifact.digest,
      ...(artifact.sourceRef === undefined ? {} : { sourceRef: artifact.sourceRef }),
      ...(artifact.version === undefined ? {} : { version: artifact.version }),
      reportedAt: artifact.reportedAt ?? this.clock(),
      reportedBy: artifact.reportedBy,
    };
    // Replaced, not appended: a release record answers "what is live now", and a plan derived from an old
    // digest would deploy an image the tenant believes was superseded.
    this.artifacts.set(`${record.instanceId}/${record.service}`, record);
    return ok(copy(record));
  }

  async listArtifacts(instanceId: string): Promise<ArtifactRecord[]> {
    return [...this.artifacts.values()].filter((a) => a.instanceId === instanceId).map(copy);
  }

  async getPlan(instanceId: string) {
    const found = this.plans.get(instanceId);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'plan', id: instanceId });
  }

  async createDispatch(input: Omit<DispatchRecord, 'id' | 'consumedAt'> & { id?: string }) {
    if (this.closed) return this.refuse('createDispatch');
    const admitted = admit(DispatchRecordSchema, { ...input, id: input.id ?? newId('disp'), consumedAt: null }, 'dispatch');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    if (!this.instances.has(admitted.value.instanceId)) return err({ code: 'not-found', what: 'instance', id: admitted.value.instanceId });
    if (this.dispatches.has(admitted.value.id)) return err({ code: 'conflict', reason: `dispatch ${admitted.value.id} already exists` });
    this.dispatches.set(admitted.value.id, admitted.value);
    return ok(admitted.value);
  }
  async getDispatch(id: string) {
    const found = this.dispatches.get(id);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'dispatch', id });
  }
  async consumeDispatch(id: string, at?: string) {
    if (this.closed) return this.refuse('consumeDispatch');
    const found = this.dispatches.get(id);
    if (!found) return err({ code: 'not-found', what: 'dispatch', id });
    if (found.consumedAt !== null) return err({ code: 'consumed', reason: `dispatch ${id} was consumed at ${found.consumedAt}` });
    if (Date.parse(found.expiresAt) < Date.parse(at ?? this.clock())) return err({ code: 'expired', reason: `dispatch ${id} expired at ${found.expiresAt}` });
    const next = copy({ ...found, consumedAt: at ?? this.clock() });
    this.dispatches.set(id, next);
    return ok(next);
  }
  async listDispatches(instanceId: string, limit = 50) {
    // Newest first, to match the documented interface and the Postgres driver's ORDER BY ... DESC.
    return [...this.dispatches.values()].filter((d) => d.instanceId === instanceId).slice(-limit).reverse().map(copy);
  }

  async recordAttestation(attestation: Attestation, receivedAt?: string, actor: { kind?: AttestationRecord['actorKind']; ref?: string } = {}) {
    if (this.closed) return this.refuse('recordAttestation');
    const dispatch = this.dispatches.get(attestation.dispatchId);
    const verdict = checkAttestationPolicy(attestation, dispatch ? copy(dispatch) : null);
    if (verdict.ok === false) return err(verdict.error);
    const admitted = admit(AttestationRecordSchema, {
      ...attestation,
      receivedAt: receivedAt ?? this.clock(),
      actorKind: actor.kind ?? 'shared-secret',
      ...(actor.ref === undefined ? {} : { actorRef: actor.ref }),
    }, 'attestation');
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    if (this.attestations.has(admitted.value.dispatchId)) return err({ code: 'conflict', reason: `dispatch ${admitted.value.dispatchId} already attested` });
    this.attestations.set(admitted.value.dispatchId, admitted.value);
    return ok(admitted.value);
  }
  async getAttestation(dispatchId: string) {
    const found = this.attestations.get(dispatchId);
    return found ? ok(copy(found)) : err({ code: 'not-found', what: 'attestation', id: dispatchId });
  }
  async latestAttestation(instanceId: string) {
    const mine = [...this.attestations.values()].filter((a) => a.instanceId === instanceId);
    if (mine.length === 0) return err({ code: 'not-found', what: 'attestation', id: instanceId });
    mine.sort((a, b) => Date.parse(a.finishedAt) - Date.parse(b.finishedAt));
    return ok(copy(mine[mine.length - 1] as AttestationRecord));
  }
  async listAttestations(instanceId: string, limit = 50) {
    return [...this.attestations.values()].filter((a) => a.instanceId === instanceId).slice(-limit).reverse().map(copy);
  }
  async listEnvironmentAttestations(instanceId: string, environment: string, limit = 50) {
    const mine = [...this.attestations.values()].filter((report) => report.instanceId === instanceId && report.environment === environment);
    return mine.sort((a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt) ||
      Date.parse(b.receivedAt) - Date.parse(a.receivedAt) || b.dispatchId.localeCompare(a.dispatchId)).slice(0, limit).map(copy);
  }

  async appendAudit(entry: Omit<AuditEntry, 'id' | 'at'> & { at?: string }) {
    return this.recordAudit(entry);
  }

  private recordAudit(entry: Omit<AuditEntry, 'id' | 'at'> & { at?: string }) {
    if (this.closed) return this.refuse('appendAudit');
    const admitted = admit(AuditEntrySchema, { ...entry, id: newId('aud'), at: entry.at ?? this.clock() }, 'audit entry');
    // Refusal, never a throw: the controller is recording what it did, and failing to record must not abort it.
    if (!admitted.accepted) return err({ code: 'conflict', reason: admitted.reason });
    this.auditLog.push(admitted.value);
    return ok(admitted.value);
  }
  async recentAudit(limit = 50) {
    return this.auditLog.slice(-limit).reverse().map(copy);
  }
  async recentAuditForTargets(targets: readonly string[], limit: number) {
    const scoped = new Set(targets);
    return limit > 0 ? this.auditLog.filter(({ target }) => scoped.has(target)).slice(-limit).reverse().map(copy) : [];
  }

  private recordTeamWork(activity: TeamActivityWrite | undefined) {
    if (activity) this.recordAudit(activity);
  }

  async listTeamActivity({ teamId, personId, types, limit, before }: TeamActivityQuery) {
    if (!this.members.has(`${teamId}\u0000${personId}`)) return [];
    const actions = new Set(types.map(teamActivityAction));
    const rows = this.auditLog.filter(({ action, target }) => target === teamId && actions.has(action)).reverse();
    const start = before ? rows.findIndex(({ id }) => id === before) : -1;
    if (before && start < 0) return [];
    return rows.slice(start + 1, start + 1 + limit).map(copy);
  }

  async saveNotificationRule(personId: string, input: NewNotificationRule): Promise<StoreResult<NotificationRule>> {
    if (this.closed) return this.refuse('saveNotificationRule');
    const app = this.instances.get(input.instanceId);
    if (!app || !this.members.has(`${app.teamId}\u0000${personId}`)) return err({ code: 'not-found', what: 'app', id: input.instanceId });
    if (input.environment && !this.envStates.has(`${app.id}\u0000${input.environment}`)) {
      return err({ code: 'not-found', what: 'environment', id: input.environment });
    }
    const existing = input.id ? this.notificationRules.get(input.id) : undefined;
    if (input.id && (existing?.personId !== personId || existing.rule.instanceId !== app.id)) {
      return err({ code: 'not-found', what: 'notification rule', id: input.id });
    }
    const result = admit(NotificationRuleSchema, { ...input, id: input.id ?? newId('rule'), createdAt: existing?.rule.createdAt ?? this.clock() }, 'notification rule');
    if (!result.accepted) return err({ code: 'conflict', reason: result.reason });
    const { value } = result;
    if ([...this.notificationRules.values()].some((item) => item.personId === personId && item.rule.id !== value.id &&
        item.rule.instanceId === app.id && item.rule.event === value.event && item.rule.environment === value.environment)) {
      return err({ code: 'conflict', reason: 'This event already has a rule for that environment' });
    }
    this.notificationRules.set(value.id, { personId, rule: value, activeSince: this.clock() });
    return ok(copy(value));
  }

  async listNotificationRules(personId: string): Promise<NotificationRule[]> {
    const teams = new Set(await this.teamsForPerson(personId));
    return [...this.notificationRules.values()]
      .filter((row) => row.personId === personId && teams.has(this.instances.get(row.rule.instanceId)?.teamId ?? ''))
      .map(({ rule }) => copy(rule));
  }

  async removeNotificationRule(personId: string, instanceId: string, id: string): Promise<boolean> {
    const current = this.notificationRules.get(id);
    return current?.personId === personId && current.rule.instanceId === instanceId && this.notificationRules.delete(id);
  }

  async getNotificationEmailPreference(personId: string) {
    const preference = this.notificationEmail.get(personId);
    if (preference && this.identities.get(`${preference.issuer}\u0000${preference.subject}`)?.personId === personId) return copy(preference);
  }

  async setNotificationEmailPreference(personId: string, preference: Omit<NotificationEmailPreference, 'personId'> | null) {
    if (this.closed) return false;
    if (!preference) {
      this.notificationEmail.delete(personId);
      return true;
    }
    if (this.identities.get(`${preference.issuer}\u0000${preference.subject}`)?.personId !== personId) return false;
    const previous = this.notificationEmail.get(personId);
    if (previous?.issuer !== preference.issuer || previous?.subject !== preference.subject) {
      this.notificationEmail.set(personId, { ...preference, personId });
    }
    return true;
  }

  async leaseNotificationEmails(issuer: string, now: string): Promise<NotificationEmailDelivery[]> {
    const nowMs = Date.parse(now);
    const rows: NotificationEmailDelivery[] = [];
    for (const audit of this.auditLog) {
      const event = notificationEventFor(audit);
      const app = this.instances.get(audit.target);
      const at = Date.parse(audit.at);
      if (!event || !app || at > nowMs || at < nowMs - 86_400_000) continue;
      const environment = typeof audit.detail.environment === 'string' ? audit.detail.environment : undefined;
      for (const { personId, rule, activeSince } of this.notificationRules.values()) {
        if (rows.length === 5) return rows;
        if (!rule.enabled || rule.instanceId !== app.id || event !== rule.event || at < Date.parse(activeSince) ||
            (rule.environment !== undefined && rule.environment !== environment)) continue;
        const preference = this.notificationEmail.get(personId);
        const member = this.members.get(`${app.teamId}\u0000${personId}`);
        if (!preference || preference.issuer !== issuer || !member || at < Date.parse(member.addedAt) ||
            at < Date.parse(preference.enabledAt) || this.identities.get(`${issuer}\u0000${preference.subject}`)?.personId !== personId) continue;
        const key = `${personId}\u0000${audit.id}`;
        const previous = this.notificationDeliveries.get(key);
        if (previous && (!previous.dueAt || Date.parse(previous.dueAt) > nowMs || previous.attempts >= 4)) continue;
        const leaseId = newId('lease');
        const attempts = (previous?.attempts ?? 0) + 1;
        this.notificationDeliveries.set(key, { leaseId, attempts, dueAt: new Date(nowMs + 180_000).toISOString() });
        rows.push({ auditId: audit.id, leaseId, attempts, preference: copy(preference), teamId: app.teamId, instanceId: app.id, event,
          ...(environment ? { environment } : {}), at: audit.at });
      }
    }
    return rows;
  }

  async settleNotificationEmail(delivery: Pick<NotificationEmailDelivery, 'auditId' | 'leaseId' | 'preference'>, retryAt: string | null) {
    const current = this.notificationDeliveries.get(`${delivery.preference.personId}\u0000${delivery.auditId}`);
    if (current?.leaseId === delivery.leaseId) current.dueAt = retryAt;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.teams.clear();
    this.plans.clear();
    this.envStates.clear();
    this.hostedStarters.clear();
    this.hostedChecks.clear();
    this.notificationRules.clear();
    this.inbox.clear();
    this.notificationEmail.clear();
    this.notificationDeliveries.clear();
    this.invitations.clear();
    this.members.clear();
    this.persons.clear();
    this.identities.clear();
    this.offers.clear();
    this.shares.clear();
    this.bindings.clear();
    this.instances.clear();
    this.dispatches.clear();
    this.attestations.clear();
    this.auditLog.length = 0;
  }
}
