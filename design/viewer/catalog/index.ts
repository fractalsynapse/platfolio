import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { readProductContract } from '../../nav/src/server/contracts.ts';
import type { Scenario } from '../../fixtures/scenarios/index.ts';

export interface Screen {
  previousTitle?:string;
  railwayReceipt?:'connect'|'replace';
  resultActivityTeam?: string;
  parity?: { journey: string; region: string; exception?: 'synthetic-password' | 'chat-registration' | 'provider-handoff'; reason: string };
  page: string;
  title: string;
  review: string;
  visualReview?: {basis:'original'|'composed'|'template'|'prototype'|'workflow'; finding:string};
  references: Record<string, string>;
  implementation: 'reference' | 'interactive';
  url?: string;
  gateway?: string;
  evidence: string[];
  state: string;
  proposed?: boolean;
  scenario?: Scenario;
  actions?: {label: string; destination: string; kind: 'open' | 'submit' | 'recovery'; control?: {capturedAt?:string; record?:'recoveredUpload'|'monthlyOrder'|'extendedOrder'|'fieldListing'|'starterListing'|'deliveryRecord'|'invitation'|'purchase'|'provider'|'identity'|'listing'|'publishedRelease'|'applied'; pinnedRedeploy?:true; verifiedSource?:string; verifiedRelease?:string; shortlist?:true; releaseMenu?:string; frame?:'feedback'; role:'summary'|'link'|'button'|'tab'|'menuitem'; name:string; region?:string; intro?:boolean; navigation?:string; menu?:string}; providerGrant?:'import'|'signin'|'railway'|'server'|'bucket'; memoryChange?:{service:string;memoryMiB:number}; inspectConnection?:'railway'|'registry'; searchStep?:'open'|'empty'|'unavailable'|'recover'; searchTask?:'team'|'installation'|'marketplace'|'close'; inspectInstalled?:boolean; grantTask?:'invite'|'recover'|'remove'|'send'; setupReturn?:true; previousDestination?:string; reviewObservation?:string; teamBallot?:'save'|'review'|'refresh'; migratedFrom?:{label:string;destination:string;kind:'submit'|'recovery'}; feedbackTask?:'clarify'|'acknowledge'|'reopen'|'inspect'; accessStep?:'approve'|'notify'|'deny'|'queue'; notification?:'saved-platforms'; shortlistLink?:true; pairingApproval?:true; pinReview?:'inspect'|'return'; grantAccess?:'audit'|'prepare'|'issue'; registryRefusal?:true; assessRisk?:true; shortlistFilter?:'DNS'|'zebra'|'delivered'; ownerReport?:'pending'|'railway'|'runner'; discloseOwner?:'sandbox-railway'|'sandbox-runner'; credentialReturn?:'railway'; dnsChoice?:import('./dns.ts').Choice; dnsProbe?:'issuing'|'ready'; enrollmentStep?:string; adminMenu?:'open'|'return'; inspectRelay?:true; candidateDeploymentId?:string; approveCandidate?:true; reviewDraft?:'decision'|'link'|'return'|'candidate'; promotionReview?:'new'|'race'|'reopen'|'replace'; fieldObservation?:'app-available'|'candidate-verified'|'concurrent-promotion'; via?:Array<{link:string;region:'sidebar'|'content'|'context'|'page'} & ({screen:string}|{route:'team-marketplace'|'marketplace-releases'|'receipts'|'receipt'|'app'|'deployments'|'environment'|'configuration'|'deployment'|'lifecycle'|'dependencies';path:string})>; returnToShortlist?:true; ballotStep?:'conflict'|'collapse'|'expand'|'remove'|'redistribute'|'discard'; proposalFilter?:'accepted'|'empty'; expectedState?:'privateDashboard'|'remainingPlatforms'|'technicalQueue'|'publicProposals'|'activeProposals'|'stagingBuildBlocker'|'spokeStorefront'|'pendingRailway'|'includedRegistry'|'hubConnections'|'spokeConnections'|'hubPins'|'spokePins'|'supportQueue'|'inviteeDashboard'|'hubDashboard'|'feedbackReply'|'feedbackThread'|'feedbackList'|'memberOverview'|'activeOverview'|'launchedOverview'|'teamOverview'|'catalog'|'release'|'home'|'walkthrough'|'published'|'retired'|'unlisted'; inspectPin?:string; restartReplacement?:true; reviewRailway?:'connect'|'replace'; firstAdministrator?:string; watchDeployment?:true; openSwitcher?:true; workspacePlan?:'railway'|'create'|'apply'|'update'; authenticatedPublic?:true; revokeMembership?:'design-studio'; returnAfterRedeploy?:true; deploymentFilters?:Partial<Record<'appId'|'environment'|'state',string>>; diskHold?:'dedicated'|'shared'; watchBucket?:true; removalStep?:'acknowledge'|'name'; removalScope?:'workspace'|'staging'; checkpointStep?:'request'|'verify'; watchLifecycle?:'waiting'|'verifying'; watchRemoval?:'absent'|'unavailable'; resumeSubscription?:'fractalsynapse'|'harbor-studio'; monthlyCredits?:25|50; cancelOnboarding?:true; cancelLaunchGrant?:true; launchConsent?:true; agentApply?:true; agentStep?:'approve'|'apply'|'probe'|'timeout'|'healthy'|'resume'; observeThrough?:'uncertain'|'waiting'|'failed'|'applying'|'verifying'|'succeeded'; progressEvent?:'rollback-verified'|'uncertain'|'applying'|'verifying'|'succeeded'; findWorkbench?:'fractalsynapse'; vaultStep?:'initialize'|'unlock'; ownerEntry?:'bootstrap'|'required'; replaceRelay?:true; verifyRelay?:true; composeDeployment?:true; requestWorkerCode?:true; supportVisit?:import('../../fixtures/operations/triage.ts').SupportVisit; workerEvent?:import('../../fixtures/operations/triage.ts').WorkerEvent; domainVisit?:'overview'|'records'; editionLink?:keyof typeof editionLinks; editionDraft?:'release'|'upload'|'grant'; packageDraft?:'verify'|'validated'|'rejected'; composeDraft?:'tag'|'detected'|'invalid'; settingReview?:'label'|'registration'; settingStep?:'header'|'variable-editor'|'secret-editor'|'save-brand'|'rotate-key'; exactLink?:true; checkpointReview?:'previous'; retainedStep?:'stop'|'resume'|'summary'; setupChoice?:'outage'|'retry'|'defer'|'connect'; teamEvent?:import('../../fixtures/operations/team-events.ts').TeamEvent; reviewOwner?:true; backupReturn?:true; acquisition?:'ready'|'retained'|'library'|'private'; enrollment?:import('./enrollment.ts').Phase; integrationBrowse?:import('../../fixtures/operations/store.ts').Browse; integrationReview?:'release-changed'|'scope'|'challenge'|'withdrawal'|'reason'|'official-published'|'history-synced'; dockCondition?:import('./dock.ts').DockCondition; creditIntent?:'click'|'enter'|'stale'; creditDraft?:import('./dock.ts').CreditDraft; dockEntry?:import('./dock.ts').DockEntry; dockStep?:import('./dock.ts').DockStep; addressMail?:true; accountEvent?:import('../../fixtures/operations/account-events.ts').AccountEvent; accountStep?:'settings'|'password'|'reset'|'offline'|'alerts'|'linked'|'disabled'|'unlink'; repositoryConflict?:true; uploadChoice?:'empty'|'defaults'; grantLoss?:'build'|'github'|'offline'; importExpired?:true; orderEvent?:import('../../fixtures/operations/commerce.ts').OrderEvent; publisherMail?:import('../../fixtures/runtime/publisher-mail.ts').PublisherMail; saveListing?:true; studioMail?:import('../../fixtures/runtime/studio-mail.ts').StudioMail; ballotMail?:import('../../fixtures/runtime/ballot-mail.ts').BallotMail; backupMail?:import('../../fixtures/runtime/backup-mail.ts').BackupMail; privateInvitation?:true; privateTeam?:'overview'|'members'|'invitations'|'deployment'|'accept'; starterImport?:'prepare'|'reopen'; privateLogin?:'private'|'provider'|'hub'; verificationMail?:true; resourceObservation?:import('../../fixtures/operations/providers.ts').ResourceObservation; studioPull?:'available'|'missing'|'again'; integrationPlan?:keyof typeof integrationPlans; buildStep?:'expired'|'built'|'pins'; feeSettlement?:true; refundObservation?:'customer-refunded'; recoveryLink?:true; reporterInvitation?:true; reporterConsent?:'request'|'grant'; quantityReview?:50|100; quantityReturn?:true; approvedOrigin?:true; settlement?:import('../../fixtures/operations/report-settlement.ts').Outcome; creditReturn?:'confirmed'|'stale'; paidInvoice?:true; creditRequest?:1|2|3; approveCredits?:1|2; supportConsent?:'first'|'reconnect'; scheduledReview?:'plan'|'cancel'; retainRecord?:'hostname'|'payment'; focusDraftTitle?:true; validatePackage?:keyof typeof import('./npm.ts').packageResults; issuerNotice?:import('../../fixtures/runtime/issuer-notices.ts').Notice; loginFailure?:import('../../fixtures/scenarios/identity.ts').LoginFailure; mailEvent?:'separate'|'expired'; standaloneIssuer?:true; identityForm?:'register'|'recovery'|'update'; serviceEvent?:import('../../fixtures/managed/events.ts').ServiceEvent; configurationApp?:string; localJourney?:'team-home'|'connected'|'administration'; resumeHub?:true; integrationOwner?:true; hubRelease?:'starter-web/0.1.0'|'treeseed/0.1.0'|'treedx/0.3.0'; initialInbox?:'empty'|'failed-build'; inboxEvent?:'release_published'; dependencyVisit?:import('../../fixtures/runtime/dependency-events.ts').Visit; resumeObservation?:import('../../fixtures/operations/lifecycle.ts').ResumeObservation; receiptCopy?:import('../../fixtures/operations/registry-observation.ts').Transfer; receiptEvent?:import('../../fixtures/operations/editions.ts').ReceiptEvent; workbenchEntry?:import('../../fixtures/operations/enrollment.ts').WorkbenchEntry; providerNotice?:import('../../fixtures/operations/providers.ts').ProviderNotice; sellerNotice?:import('../../fixtures/operations/seller-notice.ts').SellerEvent; sourceNotice?:import('../../fixtures/operations/source-notice.ts').SourceNotice; settingNotice?:import('../../fixtures/operations/configuration-notice.ts').SettingNotice; ownerObservation?:import('../../fixtures/operations/owner-observation.ts').Observation; decisionNotice?:import('../../fixtures/operations/decision-notice.ts').DecisionNotice; agentNotice?:import('../../fixtures/operations/agent-notices.ts').AgentNotice; recoveryAlert?:import('../../fixtures/operations/rollback-alert.ts').RecoveryAlert; healthEvent?:'endpoint-down'|'health-overdue'; publisherEvent?:'retired'|'unlisted'|'checkout-paused'; expectedHeading?:string}[];
}
export interface Workflow {
  title: string;
  anchor: string;
  guide: string;
  entry: string;
  screens: string[];
  pages: string[];
  actors: string[];
  acceptance: string;
  installation: 'hub' | 'spoke' | 'both';
  objective: string;
  start: string;
  recovery: string[];
  handoffs?: string[];
  operations: string[];
  tools: string[];
  groups?: Record<string, Record<string, string>>;
}
export interface Catalog {
  contract: 'platfolio.design';
  version: string;
  landings: Record<'public' | 'workspace', {screen: string; workflow: string}>;
  groups: Record<string, {title: string; workflows: string[]}>;
  workflows: Record<string, Workflow>;
  pages: Record<string, {
    layout: 'public' | 'workspace' | 'documentation' | 'identity' | 'embedded' | 'handoff';
    acceptance?: string;
    views?: string[];
    route?: string; surface?: string; identity?: string; handoff?: string}>;
  screens: Record<string, Screen>;
  aliases: Record<string, string>;
  comparisons: { reason: string; states: string[][] }[];
  previews: {file:string; page:string; screen:string}[];
}
// Locate the adjacent contracts from both TypeScript sources and built server chunks.
function workspace() {
  let dir = new URL('./',import.meta.url);
  while (!existsSync(new URL('index.yaml',dir)) || !existsSync(new URL('nav/astro.config.mjs',dir))) {
    const parent = new URL('../',dir);
    if (dir.href === parent.href) throw new Error('Run the viewer from the Platfolio design workspace');
    dir = parent;
  }
  return dir;
}
export const designRoot = workspace();
export function readDesign(name: string) {
  return readFileSync(new URL(name,designRoot), 'utf8');
}
export const contract = readProductContract({ sitemap: readDesign('sitemap.yaml'), openapi: readDesign('openapi.yaml'), mcp: readDesign('mcp.yaml') });
export const catalog: Catalog = parse(readDesign('index.yaml'));
export const order = Object.values(catalog.groups).flatMap(group => group.workflows);

export const blockedBuild='dashboard-teams-product-engineering-apps-workbench-environments-staging-deployments-example-build-e620aac7';
export const buildScreens={
  history:'dashboard-teams-product-engineering-apps-workbench-environments-staging-deployments-60580d2b',
  expired:'dashboard-teams-fractalsynapse-apps-workbench-environments-staging-deployments-example-build-github-expired-0e63dd4b',
  built:'dashboard-teams-fractalsynapse-apps-workbench-environments-staging-deployments-example-build-reuse-github-0acfdec0',
  pins:'dashboard-teams-fractalsynapse-apps-workbench-environments-staging-deployments-example-build-reconnected-bb0b9233',
};
export const buildFailures=[buildScreens.expired,blockedBuild];
export const fieldSourceViews=[
  'dashboard-teams-product-engineering-apps-field-notes-environments-staging-deployments-first-deploy-dbe9d3d7',
  'dashboard-teams-product-engineering-apps-field-notes-environments-staging-deployments-first-deploy-publishing-entry-9d678b63',
] as const;
export const expiredGithubViews=[
  "dashboard-teams-product-engineering-connections-github-3cbcdd69",
  "dashboard-teams-product-engineering-connections-github-workbench-stage-blocker-656b4b30"
] as const;

export const domainVisits={
  source:'dashboard-teams-product-engineering-apps-studio-workbench-environments-staging-28da94bb',
  overview:['dashboard-teams-fractalsynapse-apps-workbench-environments-staging-domains-feedback-draft-79fffe72','dashboard-teams-product-engineering-apps-studio-workbench-environments-staging-domains-verified-ff0e257a'],
  records:['dashboard-teams-fractalsynapse-feedback-spoke-closed-27c4561a'],
} as const;
const publishedViews=[
      "dashboard-teams-product-engineering-publishing-field-notes-04e05502",
      "dashboard-teams-product-engineering-publishing-field-notes-manage-listing-c842a379",
      "dashboard-teams-product-engineering-publishing-field-notes-published-a2774fb0",
      "dashboard-teams-product-engineering-publishing-field-notes-releases-and-delivery-fab3b3bc"
    ] as const;
export const editionLinks={
  pins: {
    source:'dashboard-teams-product-engineering-publishing-field-notes-release-delivery-record-70edd1e7',
    target:'dashboard-teams-product-engineering-publishing-field-notes-releases-and-delivery-fab3b3bc',
    name:'Back to releases',
    matches:publishedViews,
  },
  published: {
    source:'dashboard-teams-product-engineering-publishing-field-notes-release-delivery-record-70edd1e7',
    target:'dashboard-teams-product-engineering-publishing-field-notes-published-a2774fb0',
    name:'Field Notes',
    matches:publishedViews,
  },
  "manage": {
    "source": "dashboard-teams-product-engineering-publishing-d39e0da2",
    "target": "dashboard-teams-product-engineering-publishing-field-notes-manage-listing-c842a379",
    "name": "Manage listing",
    "matches": publishedViews
  },
  "coverage": {
    "source": "dashboard-teams-product-engineering-publishing-field-notes-manage-listing-c842a379",
    "target": "dashboard-teams-product-engineering-publishing-field-notes-buyer-coverage-ea2b6bd4",
    "name": "Buyer coverage",
    "matches": [
      "dashboard-teams-product-engineering-publishing-field-notes-buyer-coverage-ea2b6bd4",
      "dashboard-teams-product-engineering-publishing-field-notes-grant-buyer-coverage-9882bec1"
    ]
  }
} as const;

export const uploadTargets={
  defaults:'dashboard-teams-fractalsynapse-apps-new-hosting-defaults-upload-023cccaf',
  empty:'dashboard-teams-product-engineering-apps-new-file-0d3f079e',
} as const;

const placements:Readonly<Record<string,string>>={
  'dashboard-teams-fractalsynapse-marketplace-integrations-server-spoke-handoff-3da004ec':'Server',
  'dashboard-teams-fractalsynapse-marketplace-integrations-codex-spoke-handoff-5aee6f4c':'Codex',
  'dashboard-teams-fractalsynapse-marketplace-integrations-cloudflare-open-workspace-0b4f0b95':'Cloudflare',
  'marketplace-integrations-northline-dns-hub-blocked-d5402941':'Northline DNS',
};
export function blockedPlacement(id:string) {
  return Object.hasOwn(placements,id)?placements[id]:undefined;
}
export const integrationPlans={
  'github-enable':['hub-github-enable','hub-github-review','enable','1.4.0'],
  'cloudflare-enable':['spoke-cloudflare-enable','spoke-cloudflare-enable-app','enable','1.4.0'],
  'cloudflare-disable-app':['spoke-cloudflare-active','spoke-cloudflare-disable-app','disable','1.3.0'],
  'cloudflare-disable-managed':['spoke-cloudflare-managed','spoke-cloudflare-disable','disable','1.3.0'],
  'cloudflare-restore':['spoke-cloudflare-disabled','spoke-cloudflare-restore','enable','1.3.0'],
  'railway-disable':['hub-railway-managed','hub-railway-disable','disable','1.3.0'],
  'railway-rollback':['hub-railway-managed','hub-railway-rollback','rollback','1.2.0'],
  'github-disable':['spoke-github-managed','spoke-github-disable','disable','1.3.0'],
  'codex-disable':['spoke-codex-managed','spoke-codex-disable','disable','1.3.0'],
  'server-disable':['spoke-server-managed','spoke-server-disable','disable','1.3.0'],
} as const;
export const teamMarketplace='dashboard-teams-product-engineering-marketplace-b75ee433';
export const integrationTabs=['dashboard-teams-product-engineering-marketplace-integrations-catalog-41c0b710','dashboard-teams-workspace-marketplace-integrations-storefront-spoke-2c5b0e5e'] as const;
export const cloudflareReviews=[
  'dashboard-teams-product-engineering-marketplace-integrations-cloudflare-disable-7faf2589',
  'dashboard-teams-workspace-marketplace-integrations-cloudflare-disable-review-486617fb',
];
export function integrationPlan(key:keyof typeof integrationPlans) {
  const [from,to,action,version]=integrationPlans[key];
  const provider=key.split('-')[0]!;
  const release=provider+'-'+version;
  const spoke=from.startsWith('spoke-');
  const name=action==='rollback'?'Review rollback':action==='disable'?'Review disable':
    key==='cloudflare-restore'?'Review re-enable':'Review activation';
  return {source:'store-'+from,target:'store-'+to,action,name,release,provider,spoke,
    path:'/dashboard/changes/integration-'+action+'-'+release};
}
