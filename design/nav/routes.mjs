// Reviewed page adapters only. Never mount the web middleware, callbacks or machine endpoints.
const team = 'dashboard/teams/[teamSlug]';
const app = team + '/apps/[appSlug]';
const env = app + '/environments/[environment]';
const runner = team + '/connections/server-runners/';
const support = team + '/support/[projectId]/';
export const adapters = [
  team+'/apps/new',env+'/configuration',
  app+'/dependencies',env+'/dependencies',
  team+'/spokes/new',
  'dashboard/administration','dashboard/administration/recovery','dashboard/administration/integrations',team+'/backups',
  team+'/marketplace-pairings/[pairingId]',
  'dashboard/administration/integration-reviews',
  team+'/publishing/index',team+'/publishing/[listingId]',team+'/marketplace/acquisitions/index',team+'/marketplace/acquisitions/[receiptId]',
  team + '/projects/[projectId]/priorities', team + '/projects/[projectId]/proposals',
  'priority-credits/feedback/[intentId]', 'embed/support/[projectId]/feedback',
  env + '/domains',team + '/spokes/[spokeId]/domains',
  team+'/connections/index',team+'/connections/registry',team+'/connections/[connectionId]',
  support+'[...thread]',support+'agent',support+'reviews/index',support+'reviews/[reviewId]',
  team + '/development', team + '/seller', team + '/orders/index', team + '/orders/[orderId]',
  'setup/server-owner', 'feedback-connect', support+'embed', support+'drafts/index', support+'drafts/[draftId]',
  ...['index','[runnerId]','access','certificates','reviews/[planId]','updates/[rolloutId]','tls-settings',
    'registrations/[runnerId]','fabrics/index','fabrics/[fabricId]','rollouts/[rolloutId]/index',
    'rollouts/[rolloutId]/targets/[targetId]'].map(file=>runner+file),
  'dashboard/setup', 'dashboard/operations/[operationId]', 'dashboard/changes/[planId]',
  'contributors', 'proposals/index', 'proposals/[proposalId]', 'integrations/index', 'integrations/[integrationId]',
  '404', 'people/[handle]', 'teams/[teamSlug]', team + '/settings', 'run-private', 'docs/index', 'docs/[article]', 'marketplace/index',
  team + '/marketplace/index', 'marketplace/[listingId]/releases/[releaseId]/deploy',
  'marketplace/[listingId]/index', 'marketplace/[listingId]/releases/index',
  'marketplace/[listingId]/releases/[releaseId]', 'dashboard/index', 'dashboard/create-team',
  'dashboard/invitations', 'dashboard/account/index', 'dashboard/notifications',
  'dashboard/account/emails', 'dashboard/account/password', 'dashboard/account/sign-in-methods', 'dashboard/account/notifications',
  team + '/index', team + '/members/index', team + '/members/invitations', team + '/spokes/[spokeId]',
  team + '/activity', team + '/apps/index', team + '/deployments',
  app + '/index', env + '/index', env + '/lifecycle', env + '/deployments/index', env + '/deployments/[deploymentId]', 'embed/support/[projectId]/submit',
];

// Review shell, local handoffs and scenario-specific projections are not product routes.
export const reviewRoutes = [
  "enroll.astro",
  "feedback-result.astro",
  "history/[...file].ts",
  "identity/provider.astro",
  "payments/[id].astro",
  "preview/[...path].ts",
  "provider.astro",
  "reference.astro",
  "report-host.astro",
  "support-authorization.astro",
  "viewer-reviews.ts",
  "viewer.astro"
];
