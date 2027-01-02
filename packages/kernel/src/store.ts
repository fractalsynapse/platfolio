import type { AgentJournal, ProposalDeliveryStore, ProposalVotingStore, SupportAgentStore, SupportStore } from '@platfolio/contracts';
import { Context, Service } from 'cordis';
import { MemoryStore, PostgresStore, applyMigrations, safeSchema, type Store, type StoreError, type StoreResult, type TeamPriorityStore, type SupportPriorityStore, type PublicProposalEditionStore } from '@platfolio/contracts';
import { z } from 'zod';

/**
 * The persistence capability as `ctx.store`.
 *
 * The driver is configuration, not a branch at the call site -- the same property E9 measured for providers and
 * D15 protects by making this package the only place that may import Cordis. `memory` is not a test-only
 * indulgence either: it is what lets the control plane boot, and its conformance against the Postgres suite,
 * without a database.
 *
 * One deliberate non-feature: no `query` escape hatch. A capability that leaks SQL upward cannot be swapped,
 * and the reason to have a seam at all is that it can be.
 */
export const StoreConfigSchema = z.object({
  driver: z.enum(['memory', 'postgres']).default('memory'),
  /** Only for postgres. Read from the environment at the composition root, never embedded in a plan. */
  connectionString: z.string().min(10).optional(),
  schema: z.string().default('platfolio'),
  /** Apply migrations at boot. Replicas serialize schema changes through the migration runner. */
  migrate: z.boolean().default(false),
}).strict();

export class StoreService extends Service<z.infer<typeof StoreConfigSchema>> {
  static inject = [] as const;
  static provide = 'store' as const;
  static Config = StoreConfigSchema;

  readonly inner: Store;
  get runtimeIntegrations() { return this.inner.runtimeIntegrations; }
  private readonly feedback: Store & SupportAgentStore & ProposalVotingStore & ProposalDeliveryStore & TeamPriorityStore & SupportPriorityStore & PublicProposalEditionStore;
  readonly supportWorkerStorage?: SupportAgentStore & AgentJournal & Pick<Store, 'ping'>;
  readonly config: z.infer<typeof StoreConfigSchema>;

  constructor(ctx: Context, config: z.infer<typeof StoreConfigSchema>) {
    super(ctx, 'store');
    this.config = config;
    if (config.driver === 'postgres') {
      if (!config.connectionString) throw new Error('store driver "postgres" requires a connectionString (PLATFOLIO_DB_URL) -- refusing to fall back to memory, because silently losing records is worse than failing to start');
      const store = new PostgresStore({ connectionString: config.connectionString, schema: safeSchema(config.schema) });
      this.feedback = store;
      this.supportWorkerStorage = store;
    } else {
      this.feedback = new MemoryStore();
    }
    this.inner = this.feedback;
  }

  *[Service.init]() {
    yield () => this.close();
  }

  /** Migration is explicit and separate from construction; boot order belongs to the composition root. */
  async migrate(): Promise<{ applied: number[]; at: number[] }> {
    if (this.config.driver !== 'postgres' || !this.config.connectionString) return { applied: [], at: [] };
    const result = await applyMigrations({ connectionString: this.config.connectionString, schema: safeSchema(this.config.schema) });
    return { applied: result.applied.map((a) => a.version), at: result.at };
  }

  ping(): Promise<boolean> {
    return this.inner.ping();
  }

  describe() {
    return this.inner.describe();
  }

  get spokePackages() { return this.inner.spokePackages; }
  get appCheckpoints() { return this.inner.appCheckpoints; }
  get registryHandovers() { return this.inner.registryHandovers; }
  get serviceDrafts() { return this.inner.serviceDrafts; }
  get serviceAdvertisements() { return this.inner.serviceAdvertisements; }
  get serverRunners() { return this.inner.serverRunners; }
  get marketplacePairings() { return this.inner.marketplacePairings; }
  get serviceRelay() { return this.inner.serviceRelay; }
  get serviceRequests() { return this.inner.serviceRequests; }
  get teamBackupPolicy() { return this.inner.teamBackupPolicy; }

  get personalNotifications() {
    return this.inner.personalNotifications;
  }

  get notificationInbox() {
    return this.inner.notificationInbox;
  }

  get workerProcessingReports() {
    return this.inner.workerProcessingReports;
  }

  // Pass-through surface. Kept as methods rather than exposing the inner store so the capability can add
  // instrumentation (timing, audit) later without every call site changing.
  getSupportEmbedOrigins(...args: Parameters<SupportStore['getSupportEmbedOrigins']>) { return this.feedback.getSupportEmbedOrigins(...args); }
  saveSupportEmbedOrigins(...args: Parameters<SupportStore['saveSupportEmbedOrigins']>) { return this.feedback.saveSupportEmbedOrigins(...args); }
  getSupportContact(...args: Parameters<ProposalDeliveryStore['getSupportContact']>) { return this.feedback.getSupportContact(...args); }
  putSupportContact(...args: Parameters<ProposalDeliveryStore['putSupportContact']>) { return this.feedback.putSupportContact(...args); }
  getFeedbackCredit(...args: Parameters<ProposalDeliveryStore['getFeedbackCredit']>) { return this.feedback.getFeedbackCredit(...args); }
  reserveFeedbackCredit(...args: Parameters<ProposalDeliveryStore['reserveFeedbackCredit']>) { return this.feedback.reserveFeedbackCredit(...args); }
  settleFeedbackCredit(...args: Parameters<ProposalDeliveryStore['settleFeedbackCredit']>) { return this.feedback.settleFeedbackCredit(...args); }
  trackFeedbackCredit(...args: Parameters<ProposalDeliveryStore['trackFeedbackCredit']>) { return this.feedback.trackFeedbackCredit(...args); }
  listTrackedFeedbackCredits(...args: Parameters<ProposalDeliveryStore['listTrackedFeedbackCredits']>) { return this.feedback.listTrackedFeedbackCredits(...args); }
  untrackFeedbackCredit(...args: Parameters<ProposalDeliveryStore['untrackFeedbackCredit']>) { return this.feedback.untrackFeedbackCredit(...args); }
  listProposalReporters(...args: Parameters<ProposalDeliveryStore['listProposalReporters']>) { return this.feedback.listProposalReporters(...args); }
  listProposalVoters(...args: Parameters<ProposalDeliveryStore['listProposalVoters']>) { return this.feedback.listProposalVoters(...args); }
  listPendingProposalDelivery(...args: Parameters<ProposalDeliveryStore['listPendingProposalDelivery']>) { return this.feedback.listPendingProposalDelivery(...args); }
  confirmProposalProjection(...args: Parameters<ProposalDeliveryStore['confirmProposalProjection']>) { return this.feedback.confirmProposalProjection(...args); }
  listProposalDelivery(...args: Parameters<ProposalDeliveryStore['listProposalDelivery']>) { return this.feedback.listProposalDelivery(...args); }
  confirmProposalNotices(...args: Parameters<ProposalDeliveryStore['confirmProposalNotices']>) { return this.feedback.confirmProposalNotices(...args); }
  listProposalMilestones(...args: Parameters<ProposalDeliveryStore['listProposalMilestones']>) { return this.feedback.listProposalMilestones(...args); }
  latestProposalMilestone(...args: Parameters<ProposalDeliveryStore['latestProposalMilestone']>) { return this.feedback.latestProposalMilestone(...args); }
  saveProposalDelivery(...args: Parameters<ProposalDeliveryStore['saveProposalDelivery']>) { return this.feedback.saveProposalDelivery(...args); }
  saveProposalMilestone(...args: Parameters<ProposalDeliveryStore['saveProposalMilestone']>) { return this.feedback.saveProposalMilestone(...args); }
  queueProposalNotice(...args: Parameters<ProposalDeliveryStore['queueProposalNotice']>) { return this.feedback.queueProposalNotice(...args); }
  leaseProposalNotices(...args: Parameters<ProposalDeliveryStore['leaseProposalNotices']>) { return this.feedback.leaseProposalNotices(...args); }
  settleProposalNotice(...args: Parameters<ProposalDeliveryStore['settleProposalNotice']>) { return this.feedback.settleProposalNotice(...args); }
  getProposalBallot(...args: Parameters<ProposalVotingStore['getProposalBallot']>) { return this.feedback.getProposalBallot(...args); }
  putProposalBallot(...args: Parameters<ProposalVotingStore['putProposalBallot']>) { return this.feedback.putProposalBallot(...args); }
  putAttributedProposalBallot(...args: Parameters<ProposalVotingStore['putAttributedProposalBallot']>) { return this.feedback.putAttributedProposalBallot(...args); }
  registerSupportIntent(...args: Parameters<SupportPriorityStore['registerSupportIntent']>) { return this.feedback.registerSupportIntent(...args); }
  readSupportIntent(...args: Parameters<SupportPriorityStore['readSupportIntent']>) { return this.feedback.readSupportIntent(...args); }
  approveSupportIntent(...args: Parameters<SupportPriorityStore['approveSupportIntent']>) { return this.feedback.approveSupportIntent(...args); }
  readSupportReservation(...args: Parameters<SupportPriorityStore['readSupportReservation']>) { return this.feedback.readSupportReservation(...args); }
  supportReservationOwnedBy(...args: Parameters<SupportPriorityStore['supportReservationOwnedBy']>) { return this.feedback.supportReservationOwnedBy(...args); }
  settleSupportReservation(...args: Parameters<SupportPriorityStore['settleSupportReservation']>) { return this.feedback.settleSupportReservation(...args); }
  readTeamPriority(...args: Parameters<TeamPriorityStore['readTeamPriority']>) { return this.feedback.readTeamPriority(...args); }
  writeTeamPriority(...args: Parameters<TeamPriorityStore['writeTeamPriority']>) { return this.feedback.writeTeamPriority(...args); }
  listTeamProposalRanking(...args: Parameters<TeamPriorityStore['listTeamProposalRanking']>) { return this.feedback.listTeamProposalRanking(...args); }
  listProposalRanking(...args: Parameters<ProposalVotingStore['listProposalRanking']>) { return this.feedback.listProposalRanking(...args); }
  projectProposalStatus(...args: Parameters<ProposalVotingStore['projectProposalStatus']>) { return this.feedback.projectProposalStatus(...args); }
  getProposalReview(...args: Parameters<ProposalVotingStore['getProposalReview']>) { return this.feedback.getProposalReview(...args); }
  saveProposalReview(...args: Parameters<ProposalVotingStore['saveProposalReview']>) { return this.feedback.saveProposalReview(...args); }
  saveSupportGrant(...args: Parameters<SupportStore['saveSupportGrant']>) { return this.feedback.saveSupportGrant(...args); }
  readSupportGrant(...args: Parameters<SupportStore['readSupportGrant']>) { return this.feedback.readSupportGrant(...args); }
  saveSupportReport(...args: Parameters<SupportStore['saveSupportReport']>) { return this.feedback.saveSupportReport(...args); }
  stageSupportFile(...args: Parameters<SupportStore['stageSupportFile']>) { return this.feedback.stageSupportFile(...args); }
  attachSupportFiles(...args: Parameters<SupportStore['attachSupportFiles']>) { return this.feedback.attachSupportFiles(...args); }
  getSupportFile(...args: Parameters<SupportStore['getSupportFile']>) { return this.feedback.getSupportFile(...args); }
  getSupportReport(...args: Parameters<SupportStore['getSupportReport']>) { return this.feedback.getSupportReport(...args); }
  listSupportReports(...args: Parameters<SupportStore['listSupportReports']>) { return this.feedback.listSupportReports(...args); }
  saveSupportProposal(...args: Parameters<SupportStore['saveSupportProposal']>) { return this.feedback.saveSupportProposal(...args); }
  listLatestPublicProposalEditions(...args: Parameters<PublicProposalEditionStore['listLatestPublicProposalEditions']>) { return this.feedback.listLatestPublicProposalEditions(...args); }
  listPublicProposalEditions(...args: Parameters<PublicProposalEditionStore['listPublicProposalEditions']>) { return this.feedback.listPublicProposalEditions(...args); }
  publishPublicProposalEdition(...args: Parameters<PublicProposalEditionStore['publishPublicProposalEdition']>) { return this.feedback.publishPublicProposalEdition(...args); }
  listSupportProposals(...args: Parameters<SupportStore['listSupportProposals']>) { return this.feedback.listSupportProposals(...args); }
  listSupportCases(...args: Parameters<SupportAgentStore['listSupportCases']>) { return this.feedback.listSupportCases(...args); }
  saveSupportCase(...args: Parameters<SupportAgentStore['saveSupportCase']>) { return this.feedback.saveSupportCase(...args); }
  withSupportExecution<T>(projectId: string, execute: () => Promise<T>) { return this.feedback.withSupportExecution(projectId, execute); }
  listSupportWork(...args: Parameters<SupportAgentStore['listSupportWork']>) { return this.feedback.listSupportWork(...args); }
  saveSupportWork(...args: Parameters<SupportAgentStore['saveSupportWork']>) { return this.feedback.saveSupportWork(...args); }
  listSupportInputs(...args: Parameters<SupportAgentStore['listSupportInputs']>) { return this.feedback.listSupportInputs(...args); }
  listInstallationJournals(...args: Parameters<Store['listInstallationJournals']>) { return this.inner.listInstallationJournals(...args); }
  readWorkspaceLogos(...args: Parameters<Store['readWorkspaceLogos']>) { return this.inner.readWorkspaceLogos(...args); }
  writeWorkspaceLogo(...args: Parameters<Store['writeWorkspaceLogo']>) { return this.inner.writeWorkspaceLogo(...args); }
  readTeamSpokeJournals(...args: Parameters<Store['readTeamSpokeJournals']>) { return this.inner.readTeamSpokeJournals(...args); }
  reserveAppDeployment(...args: Parameters<Store['reserveAppDeployment']>) { return this.inner.reserveAppDeployment(...args); }
  readAppDeployment(id: string) { return this.inner.readAppDeployment(id); }
  latestAppDeployment(...args: Parameters<Store['latestAppDeployment']>) { return this.inner.latestAppDeployment(...args); }
  reserveAppBuild(...args: Parameters<Store['reserveAppBuild']>) { return this.inner.reserveAppBuild(...args); }
  readAppBuild(id: string) { return this.inner.readAppBuild(id); }
  findVerifiedAppBuild(...args: Parameters<Store['findVerifiedAppBuild']>) { return this.inner.findVerifiedAppBuild(...args); }
  pendingAppBuilds(...args: Parameters<Store['pendingAppBuilds']>) { return this.inner.pendingAppBuilds(...args); }
  writeAppBuild(...args: Parameters<Store['writeAppBuild']>) { return this.inner.writeAppBuild(...args); }
  readAppDeploymentEvidence(...args: Parameters<Store['readAppDeploymentEvidence']>) { return this.inner.readAppDeploymentEvidence(...args); }
  listAppWork(...args: Parameters<Store['listAppWork']>) { return this.inner.listAppWork(...args); }
  listTeamActivity(...args: Parameters<Store['listTeamActivity']>) { return this.inner.listTeamActivity(...args); }
  pendingAppDeployments(teamId: string) { return this.inner.pendingAppDeployments(teamId); }
  writeAppDeployment(...args: Parameters<Store['writeAppDeployment']>) { return this.inner.writeAppDeployment(...args); }
  withAppDeploymentExecution<T>(appId: string, execute: () => Promise<T>) { return this.inner.withAppDeploymentExecution(appId, execute); }
  hasAppRemovalFence(appId: string, environment?: string) { return this.inner.hasAppRemovalFence(appId, environment); }
  hasAppRemovalDependants(appId: string, environment: string) { return this.inner.hasAppRemovalDependants(appId, environment); }
  reserveWorkspaceReview(...args: Parameters<Store['reserveWorkspaceReview']>) { return this.inner.reserveWorkspaceReview(...args); }
  findWorkspaceReviewByRequest(...args: Parameters<Store['findWorkspaceReviewByRequest']>) {
    return this.inner.findWorkspaceReviewByRequest(...args);
  }
  workspaceReviewCompleted(...args: Parameters<Store['workspaceReviewCompleted']>) {
    return this.inner.workspaceReviewCompleted(...args);
  }
  readWorkspaceReview(...args: Parameters<Store['readWorkspaceReview']>) { return this.inner.readWorkspaceReview(...args); }
  submitManagedWorkspaceUpdate(...args: Parameters<Store['submitManagedWorkspaceUpdate']>) { return this.inner.submitManagedWorkspaceUpdate(...args); }
  finishManagedWorkspaceUpdate(...args: Parameters<Store['finishManagedWorkspaceUpdate']>) { return this.inner.finishManagedWorkspaceUpdate(...args); }
  rejectLocalWorkspaceUpdate(...args: Parameters<Store['rejectLocalWorkspaceUpdate']>) { return this.inner.rejectLocalWorkspaceUpdate(...args); }
  latestLocalWorkspaceUpdate(...args: Parameters<Store['latestLocalWorkspaceUpdate']>) { return this.inner.latestLocalWorkspaceUpdate(...args); }
  approveWorkspaceReview(...args: Parameters<Store['approveWorkspaceReview']>) { return this.inner.approveWorkspaceReview(...args); }
  completeWorkspaceReview(...args: Parameters<Store['completeWorkspaceReview']>) { return this.inner.completeWorkspaceReview(...args); }
  recordAppDomainExecution(...args: Parameters<Store['recordAppDomainExecution']>) { return this.inner.recordAppDomainExecution(...args); }
  recordAppHealthExecution(...args: Parameters<Store['recordAppHealthExecution']>) { return this.inner.recordAppHealthExecution(...args); }
  recordAppAccessExecution(...args: Parameters<Store['recordAppAccessExecution']>) { return this.inner.recordAppAccessExecution(...args); }
  latestAppHealthExecution(...args: Parameters<Store['latestAppHealthExecution']>) { return this.inner.latestAppHealthExecution(...args); }
  reserveSetupOperation(...args: Parameters<Store['reserveSetupOperation']>) { return this.inner.reserveSetupOperation(...args); }
  readSetupOperation(...args: Parameters<Store['readSetupOperation']>) { return this.inner.readSetupOperation(...args); }
  latestSetupOperation(...args: Parameters<Store['latestSetupOperation']>) { return this.inner.latestSetupOperation(...args); }
  finishSetupOperation(...args: Parameters<Store['finishSetupOperation']>) { return this.inner.finishSetupOperation(...args); }
  saveSetupPreference(...args: Parameters<Store['saveSetupPreference']>) { return this.inner.saveSetupPreference(...args); }
  readSetupPreference(...args: Parameters<Store['readSetupPreference']>) { return this.inner.readSetupPreference(...args); }
  managedUpdateJournal(...args: Parameters<Store['managedUpdateJournal']>) { return this.inner.managedUpdateJournal(...args); }
  claimManagedUpdateRetry(...args: Parameters<Store['claimManagedUpdateRetry']>) { return this.inner.claimManagedUpdateRetry(...args); }
  claimManagedUpdateRead(...args: Parameters<Store['claimManagedUpdateRead']>) { return this.inner.claimManagedUpdateRead(...args); }
  getInstallationJournal(...args: Parameters<Store['getInstallationJournal']>) { return this.inner.getInstallationJournal(...args); }
  saveInstallationJournal(...args: Parameters<Store['saveInstallationJournal']>) { return this.inner.saveInstallationJournal(...args); }
  forgetInstallationJournal(...args: Parameters<Store['forgetInstallationJournal']>) { return this.inner.forgetInstallationJournal(...args); }
  connectMarketplaceInstallation(...args: Parameters<Store['connectMarketplaceInstallation']>) { return this.inner.connectMarketplaceInstallation(...args); }
  listMarketplaceInstallations(...args: Parameters<Store['listMarketplaceInstallations']>) { return this.inner.listMarketplaceInstallations(...args); }
  marketplaceInstallationConnected(...args: Parameters<Store['marketplaceInstallationConnected']>) { return this.inner.marketplaceInstallationConnected(...args); }
  disconnectMarketplaceInstallation(...args: Parameters<Store['disconnectMarketplaceInstallation']>) { return this.inner.disconnectMarketplaceInstallation(...args); }
  revokeMarketplaceCredential(...args: Parameters<Store['revokeMarketplaceCredential']>) { return this.inner.revokeMarketplaceCredential(...args); }
  issueMarketplaceEnrollment(...args: Parameters<Store['issueMarketplaceEnrollment']>) { return this.inner.issueMarketplaceEnrollment(...args); }
  redeemMarketplaceEnrollment(...args: Parameters<Store['redeemMarketplaceEnrollment']>) { return this.inner.redeemMarketplaceEnrollment(...args); }
  reserveMarketplaceReauthorization(...args: Parameters<Store['reserveMarketplaceReauthorization']>) {
    return this.inner.reserveMarketplaceReauthorization(...args);
  }
  redeemMarketplaceReauthorization(...args: Parameters<Store['redeemMarketplaceReauthorization']>) {
    return this.inner.redeemMarketplaceReauthorization(...args);
  }
  listMarketplacePlatformAliases() { return this.inner.listMarketplacePlatformAliases(); }
  createMarketplacePlatform(...args: Parameters<Store['createMarketplacePlatform']>) { return this.inner.createMarketplacePlatform(...args); }
  getMarketplacePublisherPlatformBySlug(...args: Parameters<Store['getMarketplacePublisherPlatformBySlug']>) {
    return this.inner.getMarketplacePublisherPlatformBySlug(...args);
  }
  getMarketplacePublisherPlatform(...args: Parameters<Store['getMarketplacePublisherPlatform']>) { return this.inner.getMarketplacePublisherPlatform(...args); }
  publishMarketplacePlatformRelease(...args: Parameters<Store['publishMarketplacePlatformRelease']>) { return this.inner.publishMarketplacePlatformRelease(...args); }
  listMarketplacePublishedPlatformReleases() { return this.inner.listMarketplacePublishedPlatformReleases(); }
  recoverMarketplaceCatalogRelease(...args: Parameters<Store['recoverMarketplaceCatalogRelease']>) {
    return this.inner.recoverMarketplaceCatalogRelease(...args);
  }
  readMarketplaceListingAvailability(...args: Parameters<Store['readMarketplaceListingAvailability']>) {
    return this.inner.readMarketplaceListingAvailability(...args);
  }
  changeMarketplaceListingAvailability(...args: Parameters<Store['changeMarketplaceListingAvailability']>) {
    return this.inner.changeMarketplaceListingAvailability(...args);
  }
  readMarketplacePublisherCoverage(...args: Parameters<Store['readMarketplacePublisherCoverage']>) {
    return this.inner.readMarketplacePublisherCoverage(...args);
  }
  readMarketplaceBuyerCoverage(...args: Parameters<Store['readMarketplaceBuyerCoverage']>) {
    return this.inner.readMarketplaceBuyerCoverage(...args);
  }
  changeMarketplaceCoverage(...args: Parameters<Store['changeMarketplaceCoverage']>) {
    return this.inner.changeMarketplaceCoverage(...args);
  }
  readTaggedComposeAutomation(...args: Parameters<Store['readTaggedComposeAutomation']>) {
    return this.inner.readTaggedComposeAutomation(...args);
  }
  recordApprovedHubMarketplacePublication(...args: Parameters<Store['recordApprovedHubMarketplacePublication']>) {
    return this.inner.recordApprovedHubMarketplacePublication(...args);
  }
  findApprovedHubMarketplacePublication(...args: Parameters<Store['findApprovedHubMarketplacePublication']>) {
    return this.inner.findApprovedHubMarketplacePublication(...args);
  }
  recordApprovedMarketplacePublication(...args: Parameters<Store['recordApprovedMarketplacePublication']>) {
    return this.inner.recordApprovedMarketplacePublication(...args);
  }
  findApprovedMarketplacePublication(...args: Parameters<Store['findApprovedMarketplacePublication']>) {
    return this.inner.findApprovedMarketplacePublication(...args);
  }
  readMarketplaceCatalogPublications() { return this.inner.readMarketplaceCatalogPublications(); }
  acquireMarketplacePlatformRelease(...args: Parameters<Store['acquireMarketplacePlatformRelease']>) { return this.inner.acquireMarketplacePlatformRelease(...args); }
  reserveSpokeAcquisition(...args: Parameters<Store['reserveSpokeAcquisition']>) { return this.inner.reserveSpokeAcquisition(...args); }
  saveSpokeAcquisition(...args: Parameters<Store['saveSpokeAcquisition']>) { return this.inner.saveSpokeAcquisition(...args); }
  listSpokeAcquisitions(...args: Parameters<Store['listSpokeAcquisitions']>) { return this.inner.listSpokeAcquisitions(...args); }
  reserveSpokeRetention(...args: Parameters<Store['reserveSpokeRetention']>) { return this.inner.reserveSpokeRetention(...args); }
  reserveSpokeRetentionRetry(...args: Parameters<Store['reserveSpokeRetentionRetry']>) { return this.inner.reserveSpokeRetentionRetry(...args); }
  readSpokeRetention(...args: Parameters<Store['readSpokeRetention']>) { return this.inner.readSpokeRetention(...args); }
  readSpokeAcquisition(...args: Parameters<Store['readSpokeAcquisition']>) { return this.inner.readSpokeAcquisition(...args); }
  findMarketplaceAcquisition(...args: Parameters<Store['findMarketplaceAcquisition']>) {
    return this.inner.findMarketplaceAcquisition(...args);
  }
  hasMarketplaceAcquisition(...args: Parameters<Store['hasMarketplaceAcquisition']>) { return this.inner.hasMarketplaceAcquisition(...args); }
  getMarketplacePublisherRelease(...args: Parameters<Store['getMarketplacePublisherRelease']>) { return this.inner.getMarketplacePublisherRelease(...args); }
  saveMarketplaceOfferRevision(...args: Parameters<Store['saveMarketplaceOfferRevision']>) { return this.inner.saveMarketplaceOfferRevision(...args); }
  getMarketplaceOffer(...args: Parameters<Store['getMarketplaceOffer']>) { return this.inner.getMarketplaceOffer(...args); }
  listMarketplaceOffers(...args: Parameters<Store['listMarketplaceOffers']>) { return this.inner.listMarketplaceOffers(...args); }
  getMarketplaceSellerScope(...args: Parameters<Store['getMarketplaceSellerScope']>) { return this.inner.getMarketplaceSellerScope(...args); }
  setMarketplaceSellerScope(...args: Parameters<Store['setMarketplaceSellerScope']>) { return this.inner.setMarketplaceSellerScope(...args); }
  listSellerMarketplaceOffers(...args: Parameters<Store['listSellerMarketplaceOffers']>) { return this.inner.listSellerMarketplaceOffers(...args); }
  getMarketplaceSellerOrder(...args: Parameters<Store['getMarketplaceSellerOrder']>) { return this.inner.getMarketplaceSellerOrder(...args); }
  listMarketplaceSellerOrders(...args: Parameters<Store['listMarketplaceSellerOrders']>) { return this.inner.listMarketplaceSellerOrders(...args); }
  beginMarketplaceCheckout(...args: Parameters<Store['beginMarketplaceCheckout']>) { return this.inner.beginMarketplaceCheckout(...args); }
  beginMarketplaceCheckoutWithSeller(...args: Parameters<Store['beginMarketplaceCheckoutWithSeller']>) { return this.inner.beginMarketplaceCheckoutWithSeller(...args); }
  getDevelopmentSubscription(...args: Parameters<Store['getDevelopmentSubscription']>) { return this.inner.getDevelopmentSubscription(...args); }
  findDevelopmentSubscription(...args: Parameters<Store['findDevelopmentSubscription']>) { return this.inner.findDevelopmentSubscription(...args); }
  recordDevelopmentSubscription(...args: Parameters<Store['recordDevelopmentSubscription']>) { return this.inner.recordDevelopmentSubscription(...args); }
  rememberDevelopmentPrice(...args: Parameters<Store['rememberDevelopmentPrice']>) { return this.inner.rememberDevelopmentPrice(...args); }
  getDevelopmentPrice(...args: Parameters<Store['getDevelopmentPrice']>) { return this.inner.getDevelopmentPrice(...args); }
  recordDevelopmentPeriod(...args: Parameters<Store['recordDevelopmentPeriod']>) { return this.inner.recordDevelopmentPeriod(...args); }
  getDevelopmentPeriod(...args: Parameters<Store['getDevelopmentPeriod']>) { return this.inner.getDevelopmentPeriod(...args); }
  listDevelopmentPeriods(...args: Parameters<Store['listDevelopmentPeriods']>) { return this.inner.listDevelopmentPeriods(...args); }
  getDevelopmentAllocatedCredits(...args: Parameters<Store['getDevelopmentAllocatedCredits']>) { return this.inner.getDevelopmentAllocatedCredits(...args); }
  putDevelopmentAllocation(...args: Parameters<Store['putDevelopmentAllocation']>) { return this.inner.putDevelopmentAllocation(...args); }
  getContributorRecognition(...args: Parameters<Store['getContributorRecognition']>) { return this.inner.getContributorRecognition(...args); }
  saveContributorRecognition(...args: Parameters<Store['saveContributorRecognition']>) { return this.inner.saveContributorRecognition(...args); }
  listContributorRecognition(...args: Parameters<Store['listContributorRecognition']>) { return this.inner.listContributorRecognition(...args); }
  getDevelopmentContributor(...args: Parameters<Store['getDevelopmentContributor']>) { return this.inner.getDevelopmentContributor(...args); }
  setDevelopmentContributor(...args: Parameters<Store['setDevelopmentContributor']>) { return this.inner.setDevelopmentContributor(...args); }
  listDevelopmentContributorCapacity(...args: Parameters<Store['listDevelopmentContributorCapacity']>) { return this.inner.listDevelopmentContributorCapacity(...args); }
  listMarketplaceBuyerOrders(...args: Parameters<Store['listMarketplaceBuyerOrders']>) { return this.inner.listMarketplaceBuyerOrders(...args); }
  getMarketplaceOrder(...args: Parameters<Store['getMarketplaceOrder']>) { return this.inner.getMarketplaceOrder(...args); }
  recordMarketplaceCheckoutSession(...args: Parameters<Store['recordMarketplaceCheckoutSession']>) { return this.inner.recordMarketplaceCheckoutSession(...args); }
  recordMarketplacePayment(...args: Parameters<Store['recordMarketplacePayment']>) { return this.inner.recordMarketplacePayment(...args); }
  fulfillMarketplaceOrder(...args: Parameters<Store['fulfillMarketplaceOrder']>) { return this.inner.fulfillMarketplaceOrder(...args); }
  recordMarketplaceCoverage(...args: Parameters<Store['recordMarketplaceCoverage']>) { return this.inner.recordMarketplaceCoverage(...args); }
  listMarketplaceCoverageInvoices(...args: Parameters<Store['listMarketplaceCoverageInvoices']>) { return this.inner.listMarketplaceCoverageInvoices(...args); }
  enqueueMarketplacePaymentEvent(...args: Parameters<Store['enqueueMarketplacePaymentEvent']>) { return this.inner.enqueueMarketplacePaymentEvent(...args); }
  claimMarketplacePaymentEvent(...args: Parameters<Store['claimMarketplacePaymentEvent']>) { return this.inner.claimMarketplacePaymentEvent(...args); }
  finishMarketplacePaymentEvent(...args: Parameters<Store['finishMarketplacePaymentEvent']>) { return this.inner.finishMarketplacePaymentEvent(...args); }
  withMarketplacePaymentExecution<T>(orderId: string, execute: () => Promise<T>) { return this.inner.withMarketplacePaymentExecution(orderId, execute); }
  reserveMarketplacePilotOrder(scope: string, orderId: string) { return this.inner.reserveMarketplacePilotOrder(scope, orderId); }
  setMarketplaceMaintenance(...args: Parameters<Store['setMarketplaceMaintenance']>) { return this.inner.setMarketplaceMaintenance(...args); }
  listMarketplaceReleases() { return this.inner.listMarketplaceReleases(); }
  publishMarketplaceRelease(...args: Parameters<Store['publishMarketplaceRelease']>) { return this.inner.publishMarketplaceRelease(...args); }
  readMarketplaceLinkRevision(...args: Parameters<Store['readMarketplaceLinkRevision']>) { return this.inner.readMarketplaceLinkRevision(...args); }
  verifyMarketplaceCredential(...args: Parameters<Store['verifyMarketplaceCredential']>) { return this.inner.verifyMarketplaceCredential(...args); }
  createTeam(input: { name: string }) { return this.inner.createTeam(input); }
  seedInstallationTeam(...args: Parameters<Store['seedInstallationTeam']>) { return this.inner.seedInstallationTeam(...args); }
  readTeamDirectory(...args: Parameters<Store['readTeamDirectory']>) { return this.inner.readTeamDirectory(...args); }
  readTeamPresentation(...args: Parameters<Store['readTeamPresentation']>) { return this.inner.readTeamPresentation(...args); }
  readPublicTeamPresentation(...args: Parameters<Store['readPublicTeamPresentation']>) { return this.inner.readPublicTeamPresentation(...args); }
  updateTeamPresentation(...args: Parameters<Store['updateTeamPresentation']>) { return this.inner.updateTeamPresentation(...args); }
  writeTeamInvitation(...args: Parameters<Store['writeTeamInvitation']>) { return this.inner.writeTeamInvitation(...args); }
  claimInvitationResend(...args: Parameters<Store['claimInvitationResend']>) { return this.inner.claimInvitationResend(...args); }
  getTeam(id: string) { return this.inner.getTeam(id); }
  listTeams() { return this.inner.listTeams(); }
  // Parameters and returns come from the interface itself. Hand-copying a union here is how a new state
  // ('degraded', added to the schema the same day) silently fails to reach the facade.
  createInstance(input: Parameters<Store['createInstance']>[0]) { return this.inner.createInstance(input); }
  recordMarketplaceInstall(...args: Parameters<Store['recordMarketplaceInstall']>) { return this.inner.recordMarketplaceInstall(...args); }
  getMarketplaceInstall(...args: Parameters<Store['getMarketplaceInstall']>) { return this.inner.getMarketplaceInstall(...args); }
  getInstance(id: string) { return this.inner.getInstance(id); }
  listInstances(teamId?: string) { return this.inner.listInstances(teamId); }
  updateInstanceState(...args: Parameters<Store['updateInstanceState']>) { return this.inner.updateInstanceState(...args); }
  listAppEnvironments(...args: Parameters<Store['listAppEnvironments']>) { return this.inner.listAppEnvironments(...args); }
  createAppEnvironment(...args: Parameters<Store['createAppEnvironment']>) { return this.inner.createAppEnvironment(...args); }
  writeAppEnvironment(...args: Parameters<Store['writeAppEnvironment']>) { return this.inner.writeAppEnvironment(...args); }
  reserveAppDraft(...args: Parameters<Store['reserveAppDraft']>) { return this.inner.reserveAppDraft(...args); }
  reviseAppDraft(...args: Parameters<Store['reviseAppDraft']>) { return this.inner.reviseAppDraft(...args); }
  findAppDefinition(...args: Parameters<Store['findAppDefinition']>) { return this.inner.findAppDefinition(...args); }
  listPublicationDrafts(...args: Parameters<Store['listPublicationDrafts']>) { return this.inner.listPublicationDrafts(...args); }
  readPublicationDraft(...args: Parameters<Store['readPublicationDraft']>) { return this.inner.readPublicationDraft(...args); }
  writePublicationDraft(...args: Parameters<Store['writePublicationDraft']>) { return this.inner.writePublicationDraft(...args); }
  listAppDrafts(...args: Parameters<Store['listAppDrafts']>) { return this.inner.listAppDrafts(...args); }
  findAppDraft(...args: Parameters<Store['findAppDraft']>) { return this.inner.findAppDraft(...args); }
  findAppDraftByRequest(...args: Parameters<Store['findAppDraftByRequest']>) { return this.inner.findAppDraftByRequest(...args); }
  findAppDraftByOperation(...args: Parameters<Store['findAppDraftByOperation']>) { return this.inner.findAppDraftByOperation(...args); }
  putRepoConnection(conn: Parameters<Store['putRepoConnection']>[0]) { return this.inner.putRepoConnection(conn); }
  getRepoConnection(instanceId: string) { return this.inner.getRepoConnection(instanceId); }
  putProviderConnection(conn: Parameters<Store['putProviderConnection']>[0]) { return this.inner.putProviderConnection(conn); }
  getProviderConnection(instanceId: string) { return this.inner.getProviderConnection(instanceId); }
  putTeamMember(...args: Parameters<Store['putTeamMember']>) { return this.inner.putTeamMember(...args); }
  getTeamMember(...args: Parameters<Store['getTeamMember']>) { return this.inner.getTeamMember(...args); }
  readTeamMemberRevision(...args: Parameters<Store['readTeamMemberRevision']>) { return this.inner.readTeamMemberRevision(...args); }
  listTeamMembers(...args: Parameters<Store['listTeamMembers']>) { return this.inner.listTeamMembers(...args); }
  changeTeamMember(...args: Parameters<Store['changeTeamMember']>) { return this.inner.changeTeamMember(...args); }
  teamsForPerson(...args: Parameters<Store['teamsForPerson']>) { return this.inner.teamsForPerson(...args); }
  resolvePerson(...args: Parameters<Store['resolvePerson']>) { return this.inner.resolvePerson(...args); }
  rebindLocalIdentityIssuer(...args: Parameters<Store['rebindLocalIdentityIssuer']>) { return this.inner.rebindLocalIdentityIssuer(...args); }
  getPerson(...args: Parameters<Store['getPerson']>) { return this.inner.getPerson(...args); }
  readPersonProfile(...args: Parameters<Store['readPersonProfile']>) { return this.inner.readPersonProfile(...args); }
  readPublicPersonProfile(...args: Parameters<Store['readPublicPersonProfile']>) { return this.inner.readPublicPersonProfile(...args); }
  readProfileAvatar(...args: Parameters<Store['readProfileAvatar']>) { return this.inner.readProfileAvatar(...args); }
  writePersonProfile(...args: Parameters<Store['writePersonProfile']>) { return this.inner.writePersonProfile(...args); }
  listPersons() { return this.inner.listPersons(); }
  linkIdentity(...args: Parameters<Store['linkIdentity']>) { return this.inner.linkIdentity(...args); }
  unlinkIdentity(...args: Parameters<Store['unlinkIdentity']>) { return this.inner.unlinkIdentity(...args); }
  unlinkOwnedIdentity(...args: Parameters<Store['unlinkOwnedIdentity']>) { return this.inner.unlinkOwnedIdentity(...args); }
  listIdentities(...args: Parameters<Store['listIdentities']>) { return this.inner.listIdentities(...args); }
  getPersonByIdentity(...args: Parameters<Store['getPersonByIdentity']>) { return this.inner.getPersonByIdentity(...args); }
  getHubSignIn(...args: Parameters<Store['getHubSignIn']>) { return this.inner.getHubSignIn(...args); }
  setHubSignIn(...args: Parameters<Store['setHubSignIn']>) { return this.inner.setHubSignIn(...args); }
  get hubLinkRecords() { return this.inner.hubLinkRecords; }
  withHubIdentityExecution<T>(teamId: string, execute: () => Promise<T>) { return this.inner.withHubIdentityExecution(teamId, execute); }
  publishCapability(...args: Parameters<Store['publishCapability']>) { return this.inner.publishCapability(...args); }
  ensureCapabilityOffer(...args: Parameters<Store['ensureCapabilityOffer']>) { return this.inner.ensureCapabilityOffer(...args); }
  getCapabilityOffer(...args: Parameters<Store['getCapabilityOffer']>) { return this.inner.getCapabilityOffer(...args); }
  listCapabilityOffers(...args: Parameters<Store['listCapabilityOffers']>) { return this.inner.listCapabilityOffers(...args); }
  shareCapability(...args: Parameters<Store['shareCapability']>) { return this.inner.shareCapability(...args); }
  revokeCapabilityShare(...args: Parameters<Store['revokeCapabilityShare']>) { return this.inner.revokeCapabilityShare(...args); }
  listCapabilityShares(...args: Parameters<Store['listCapabilityShares']>) { return this.inner.listCapabilityShares(...args); }
  availableOffersForTeam(...args: Parameters<Store['availableOffersForTeam']>) { return this.inner.availableOffersForTeam(...args); }
  bindCapability(...args: Parameters<Store['bindCapability']>) { return this.inner.bindCapability(...args); }
  ensureCapabilityBinding(...args: Parameters<Store['ensureCapabilityBinding']>) { return this.inner.ensureCapabilityBinding(...args); }
  getBinding(...args: Parameters<Store['getBinding']>) { return this.inner.getBinding(...args); }
  listBindings(...args: Parameters<Store['listBindings']>) { return this.inner.listBindings(...args); }
  listConsumers(...args: Parameters<Store['listConsumers']>) { return this.inner.listConsumers(...args); }
  unbindCapability(...args: Parameters<Store['unbindCapability']>) { return this.inner.unbindCapability(...args); }
  reserveIdentityClient(...args: Parameters<Store['reserveIdentityClient']>) { return this.inner.reserveIdentityClient(...args); }
  getIdentityClient(...args: Parameters<Store['getIdentityClient']>) { return this.inner.getIdentityClient(...args); }
  releaseIdentityClient(...args: Parameters<Store['releaseIdentityClient']>) { return this.inner.releaseIdentityClient(...args); }
  createInvitation(...args: Parameters<Store['createInvitation']>) { return this.inner.createInvitation(...args); }
  getInvitation(...args: Parameters<Store['getInvitation']>) { return this.inner.getInvitation(...args); }
  listInvitations(...args: Parameters<Store['listInvitations']>) { return this.inner.listInvitations(...args); }
  findInvitationsForEmail(...args: Parameters<Store['findInvitationsForEmail']>) { return this.inner.findInvitationsForEmail(...args); }
  acceptInvitation(...args: Parameters<Store['acceptInvitation']>) { return this.inner.acceptInvitation(...args); }
  revokeInvitation(...args: Parameters<Store['revokeInvitation']>) { return this.inner.revokeInvitation(...args); }
  setInvitationEmailResult(...args: Parameters<Store['setInvitationEmailResult']>) { return this.inner.setInvitationEmailResult(...args); }

  setInstanceEnvironment(...args: Parameters<Store['setInstanceEnvironment']>) { return this.inner.setInstanceEnvironment(...args); }
  getInstanceEnvironment(...args: Parameters<Store['getInstanceEnvironment']>) { return this.inner.getInstanceEnvironment(...args); }
  listInstanceEnvironments(...args: Parameters<Store['listInstanceEnvironments']>) { return this.inner.listInstanceEnvironments(...args); }
  putPlan(instanceId: string, plan: unknown, planHash: string) { return this.inner.putPlan(instanceId, plan, planHash); }
  getPlan(instanceId: string) { return this.inner.getPlan(instanceId); }
  getMarketplaceReleasePin(...args: Parameters<Store['getMarketplaceReleasePin']>) { return this.inner.getMarketplaceReleasePin(...args); }
  listMarketplaceRecoveryCheckpoints(...args: Parameters<Store['listMarketplaceRecoveryCheckpoints']>) {
    return this.inner.listMarketplaceRecoveryCheckpoints(...args);
  }
  getMarketplaceRecoveryCheckpoint(...args: Parameters<Store['getMarketplaceRecoveryCheckpoint']>) {
    return this.inner.getMarketplaceRecoveryCheckpoint(...args);
  }
  latestStagingMarketplaceRecovery(...args: Parameters<Store['latestStagingMarketplaceRecovery']>) {
    return this.inner.latestStagingMarketplaceRecovery(...args);
  }
  recordMarketplaceRecoveryCheckpoint(...args: Parameters<Store['recordMarketplaceRecoveryCheckpoint']>) {
    return this.inner.recordMarketplaceRecoveryCheckpoint(...args);
  }
  getMarketplaceReleaseUpdate(...args: Parameters<Store['getMarketplaceReleaseUpdate']>) { return this.inner.getMarketplaceReleaseUpdate(...args); }
  latestStagingMarketplaceReleaseUpdate(...args: Parameters<Store['latestStagingMarketplaceReleaseUpdate']>) {
    return this.inner.latestStagingMarketplaceReleaseUpdate(...args);
  }
  latestProductionMarketplacePromotion(...args: Parameters<Store['latestProductionMarketplacePromotion']>) {
    return this.inner.latestProductionMarketplacePromotion(...args);
  }
  withMarketplaceReleaseExecution<T>(instanceId: string, execute: () => Promise<T>) {
    return this.inner.withMarketplaceReleaseExecution(instanceId, execute);
  }
  cancelMarketplacePromotion(...args: Parameters<Store['cancelMarketplacePromotion']>) {
    return this.inner.cancelMarketplacePromotion(...args);
  }
  findMarketplaceReleaseUpdate(...args: Parameters<Store['findMarketplaceReleaseUpdate']>) { return this.inner.findMarketplaceReleaseUpdate(...args); }
  findRetainedMarketplaceRelease(...args: Parameters<Store['findRetainedMarketplaceRelease']>) { return this.inner.findRetainedMarketplaceRelease(...args); }
  recordMarketplaceReleaseUpdate(...args: Parameters<Store['recordMarketplaceReleaseUpdate']>) { return this.inner.recordMarketplaceReleaseUpdate(...args); }
  verifyMarketplaceReleaseUpdate(...args: Parameters<Store['verifyMarketplaceReleaseUpdate']>) { return this.inner.verifyMarketplaceReleaseUpdate(...args); }
  createDispatch(input: Parameters<Store['createDispatch']>[0]) { return this.inner.createDispatch(input); }
  getDispatch(id: string) { return this.inner.getDispatch(id); }
  consumeDispatch(id: string) { return this.inner.consumeDispatch(id); }
  listDispatches(instanceId: string, limit?: number) { return this.inner.listDispatches(instanceId, limit); }
  recordAttestation(attestation: Parameters<Store['recordAttestation']>[0], receivedAt?: string, actor?: { kind?: 'runner' | 'operator' | 'shared-secret'; ref?: string }) { return this.inner.recordAttestation(attestation, receivedAt, actor); }
  getAttestation(dispatchId: string) { return this.inner.getAttestation(dispatchId); }
  latestAttestation(instanceId: string) { return this.inner.latestAttestation(instanceId); }
  listAttestations(instanceId: string, limit?: number) { return this.inner.listAttestations(instanceId, limit); }
  recordHostedStarter(...args: Parameters<Store['recordHostedStarter']>) { return this.inner.recordHostedStarter(...args); }
  getHostedStarter(...args: Parameters<Store['getHostedStarter']>) { return this.inner.getHostedStarter(...args); }
  recordHostedAppCheck(...args: Parameters<Store['recordHostedAppCheck']>) { return this.inner.recordHostedAppCheck(...args); }
  getHostedAppCheck(...args: Parameters<Store['getHostedAppCheck']>) { return this.inner.getHostedAppCheck(...args); }
  listEnvironmentAttestations(...args: Parameters<Store['listEnvironmentAttestations']>) { return this.inner.listEnvironmentAttestations(...args); }
  appendAudit(entry: Parameters<Store['appendAudit']>[0]) { return this.inner.appendAudit(entry); }
  recentAudit(limit?: number) { return this.inner.recentAudit(limit); }
  recentAuditForTargets(...args: Parameters<Store['recentAuditForTargets']>) { return this.inner.recentAuditForTargets(...args); }
  saveNotificationRule(...args: Parameters<Store['saveNotificationRule']>) { return this.inner.saveNotificationRule(...args); }
  listNotificationRules(...args: Parameters<Store['listNotificationRules']>) { return this.inner.listNotificationRules(...args); }
  removeNotificationRule(...args: Parameters<Store['removeNotificationRule']>) { return this.inner.removeNotificationRule(...args); }
  getNotificationEmailPreference(...args: Parameters<Store['getNotificationEmailPreference']>) { return this.inner.getNotificationEmailPreference(...args); }
  setNotificationEmailPreference(...args: Parameters<Store['setNotificationEmailPreference']>) { return this.inner.setNotificationEmailPreference(...args); }
  leaseNotificationEmails(...args: Parameters<Store['leaseNotificationEmails']>) { return this.inner.leaseNotificationEmails(...args); }
  settleNotificationEmail(...args: Parameters<Store['settleNotificationEmail']>) { return this.inner.settleNotificationEmail(...args); }
  close() { return this.inner.close(); }

  /** Errors are values, but a store that cannot be reached is a condition worth logging where it happens. */
  static noteFailure(error: StoreError): string {
    return error.code === 'not-found' ? `${error.what} ${error.id} not found` : error.reason;
  }

  /**
   * Release artifacts (D54) are forwarded rather than re-implemented: the capability layer must not reach
   * past this facade, and a store that answers differently per driver is how a conformance suite earns its
   * place. Both drivers implement the same two methods and the shared suite runs against both.
   */
  putArtifact(artifact: Parameters<Store['putArtifact']>[0]) { return this.inner.putArtifact(artifact); }
  listArtifacts(instanceId: string) { return this.inner.listArtifacts(instanceId); }
}

export type { StoreResult };

declare module 'cordis' {
  interface Context {
    store: StoreService;
  }
}
