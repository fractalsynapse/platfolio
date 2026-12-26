export const workflow = '35-install-a-platform-with-saved-workspace-access';
export const app = 'Research Library';
export const appName = app + ' · Production';
export const team = 'Product Engineering';
export const teamSlug = 'product-engineering';
export const release = 'TreeSeed 0.1.0';
export const deployTabs = [
  { key: 'target', title: 'App and target', state: 'install' },
  { key: 'services', title: 'Workspace services', state: 'configure-services' }
] as const;
export type DeployTab = typeof deployTabs[number]['key'];
export const email = 'jordan@example.test';
export const otherUser = 'alex@example.test';
export const platforms = {
  treeseed: { title: 'TreeSeed', version: '0.1.0', kind: 'hosted_application',
    previous: '0.0.9', summary: 'Write books and publish shared knowledge collections in your workspace.' },
  treedx: { title: 'TreeDX', version: '0.3.0', kind: 'shared_service',
    previous: '0.2.0', summary: 'Give apps a shared Git-backed service for versioned documents.' },
} as const;
export type Platform = keyof typeof platforms;
export const storage = 'TreeDX · Product Engineering';
export const housing = 'Railway · Internal Platfolio';
export const signIn = 'Team Keycloak';

export type Action = { label: string; target: string; tone?: 'primary' | 'secondary' | 'danger' };
type Fact = [label: string, value: string, field?: string];
type Stage = [title: string, description: string, status: 'Done' | 'Checking' | 'Waiting' | 'Pending'];
export type Body =
  | { kind: 'facts'; rows: Fact[] }
  | { kind: 'field'; label: string; value: string; type: 'text' | 'email' | 'password' }
  | { kind: 'prose'; text: string }
  | { kind: 'progress'; label: string; stages: Stage[] };
export type Section = { title: string; children: Body[] };
export type Screen = {
  id: string;
  aliases?: string[];
  route: 'team-marketplace' | 'marketplace-listing' | 'marketplace-releases' | 'marketplace-release' | 'app-new' | 'review-plan' | 'connection' | 'operation' | 'configuration' | 'dependencies';
  title: string;
  label?: string;
  subject: string;
  description?: string;
  notice?: { tone: 'attention' | 'success' | 'info'; title: string; detail: string };
  sections: Section[];
  actions: Action[];
  configureTab?: DeployTab;
  providerConfig?: boolean;
  starterConfig?: boolean;
  accessMode?: 'roster' | 'invite' | 'invited' | 'reset' | 'reset-sent';
  productPage?: { platform: Platform; page: 'overview' | 'changelog' | 'release' | 'previous' | 'verification' };
};
export const id = (name: string) => 'managed-app-' + name;
export const action = (label: string, target: string, tone?: Action['tone']): Action =>
  ({ label, target: id(target), ...(tone ? { tone } : {}) });
const back = (label: string, target: string) => action(label, target, 'secondary');
const catalog = back('Back to Platforms', 'catalog');
const contents = (title: string, ...children: Body[]): Section => ({ title, children });
const facts = (...rows: Fact[]): Body => ({ kind: 'facts', rows });
const input = (label: string, value: string, type: 'text' | 'email' | 'password' = 'text'): Body => ({ kind: 'field', label, value, type });
const prose = (text: string): Body => ({ kind: 'prose', text });
const progress = (label: string, ...stages: Stage[]): Body => ({ kind: 'progress', label, stages });
const notice = (tone: NonNullable<Screen['notice']>['tone'], title: string, detail: string) => ({ tone, title, detail });
const firstAdmin = facts(['First administrator', email, 'administrator']);
const draft = facts(['App name', app, 'app-name'], ['Workspace', team], ['Environments', 'Production', 'environment'], ['Saved release', release]);
const accessScope = facts(['App', app], ['Environment', 'Production'], ['Sign-in', signIn]);
const binding = facts(['Service', storage, 'storage'], ['Consumer', appName], ['Repository', 'Research Library · Private'], ['Credential', 'Vault managed']);
const deploymentStages: Stage[] = [
  ['Retain the exact acquired release', 'Pinned recipe and app image verified.', 'Done'],
  ['Connect team sign-in', 'TreeSeed is registered with the chosen identity service.', 'Done'],
  ['Connect book storage', 'Private repository and repository-scoped access verified.', 'Done'],
  ['Verify the app', 'Running the release’s readiness check and verifying book storage access.', 'Checking'],
  ['Send the administrator invitation', email, 'Pending']
];

function screen(key: string, route: Screen['route'], title: string, subject: string,
  sections: Section[], actions: Action[], extra: Pick<Screen, 'notice' | 'description' | 'label' | 'accessMode' | 'configureTab' | 'providerConfig' | 'starterConfig' | 'aliases'> = {}): Screen {
  return { id: id(key), route, title, subject, sections, actions, ...extra };
}

export const screens: Screen[] = [
  screen('resize-service', 'configuration', 'Configuration', 'Shared Identity Smoke · Production', [],
    [], { label: 'Configure service memory' }),
  screen('resize-review', 'review-plan', 'Review memory change', 'Shared Identity Smoke · Production', [
    contents('Hosting plan', prose('Set keycloak to 1536 MiB per replica. The current deployment plan records 512 MiB.'),
      prose('Redeploy the selected container with its current image and CPU limit.'))
  ], [action('Approve memory change', 'resize-verified'), back('Back to configuration', 'resize-service')]),
  screen('resize-verified', 'operation', 'Cold redeploy verified', 'Shared Identity Smoke · Production', [
    contents('Service checks', facts(['keycloak', '1536 MiB per replica']))
  ], [back('Back to configuration', 'resize-service')]),
  screen('catalog', 'team-marketplace', 'Marketplace', team, [], []),
  ...Object.entries(platforms).flatMap(([key, platform]) => ([
    { page: 'overview', suffix: 'listing', route: 'marketplace-listing', title: platform.title, label: 'Overview' },
    { page: 'changelog', suffix: 'releases', route: 'marketplace-releases', title: 'Releases', label: 'Releases' },
    { page: 'release', suffix: 'release', route: 'marketplace-release', title: platform.version, label: 'Release ' + platform.version },
    { page: 'previous', suffix: 'previous-release', route: 'marketplace-release', title: platform.previous, label: 'Release ' + platform.previous },
    { page: 'verification', suffix: 'release-verification', route: 'marketplace-release', title: platform.version, label: 'Release verification' }
  ] as const).map(row => ({
    ...screen(key + '-' + row.suffix, row.route, row.title, platform.title, [], [], { label: row.label }),
    productPage: { platform: key as Platform, page: row.page }
  }))),
  screen('starter-configure', 'app-new', 'Configure starter deployment', 'Starter Web 0.1.0', [],
    [action('Review starter deployment', 'starter-review')], { starterConfig: true }),
  screen('starter-review', 'review-plan', 'Review starter deployment', 'Starter Web 0.1.0', [
    contents('App and target', facts(['App name', 'Studio Web', 'app-name'], ['Environments', 'Staging and Production'],
      ['Hosting connection', housing, 'hosting'], ['Source repository', 'product-engineering/studio-web', 'github-repository'])),
    contents('Deployment order', prose('Build from the connected repository. Verify Staging before promoting the same build to Production.'))
  ], [back('Edit starter configuration', 'starter-configure'), catalog]),
  screen('install', 'app-new', 'Configure deployment', release + ' · Acquired release', [],
    [action('Continue to workspace services', 'configure-services')], { configureTab: 'target', label: 'Configure deployment · App and target' }),
  screen('configure-services', 'app-new', 'Configure deployment', release + ' · Acquired release', [],
    [action('Review deployment', 'review'), back('Back to app and target', 'install')],
    { configureTab: 'services', label: 'Configure deployment · Workspace services',
      aliases: [id('configure-database-inputs'), id('configure-runtime')] }),
  screen('storage-choice', 'app-new', 'Configure deployment', release + ' · Acquired release', [],
    [action('Request Archives access', 'storage-wait'), back('Back to workspace services', 'configure-services')], {
      configureTab: 'services', label: 'Workspace services · Storage approval required',
      notice: notice('attention', 'Selected service needs approval', 'The Archives owner reviews access for each app environment.')
    }),
  screen('storage-wait', 'app-new', 'Waiting for service approval', team, [
    contents('Requested binding', facts(['Service', 'Archives · Product Engineering'], ['Consumer app', app, 'app-name'], ['Access requested', 'Create a private repository and issue a credential for it'])),
    contents('Saved install', draft, firstAdmin)
  ], [action('Choose another service', 'configure-services'), catalog], {
    notice: notice('attention', 'Provider approval required', 'Your draft is saved. Approval returns you to Workspace services.')
  }),
  screen('storage-missing', 'app-new', 'Configure deployment', release + ' · Acquired release', [],
    [action('View TreeDX release', 'treedx-release'), catalog], {
      configureTab: 'services', label: 'Configure deployment · Storage service missing',
      notice: notice('attention', 'This workspace needs a storage service', 'Deploy an eligible service, then return to this saved install.')
    }),
  screen('provider-configure', 'app-new', 'Configure shared-service deployment', 'TreeDX 0.3.0 · Acquired release', [],
    [action('Review TreeDX deployment', 'provider-review')], { providerConfig: true }),
  screen('provider-review', 'review-plan', 'Review shared-service deployment', 'TreeDX 0.3.0', [
    contents('App and target', facts(['App name', 'TreeDX', 'app-name'], ['Environment', 'Production'],
      ['Release', 'TreeDX 0.3.0'], ['Hosting connection', housing, 'hosting'], ['Workspace', team], ['Team sign-in', signIn, 'identity'])),
    contents('Service offer', facts(['Discovery', 'This workspace'], ['New consumers', 'Provider approval required']),
      prose('Review the service offer for this workspace. Each consumer still needs its own approved binding.'))
  ], [action('Approve and deploy TreeDX', 'provider-ready'), back('Edit TreeDX configuration', 'provider-configure')]),
  screen('provider-ready', 'operation', 'Shared service ready', 'TreeDX · Production', [
    contents('Deployment evidence', progress('Deployment evidence',
      ['Deploy the pinned Platforms release', 'Exact image and readiness verified.', 'Done'],
      ['Offer the verified service', 'Discoverable to Product Engineering. Consumer approval required.', 'Done']))
  ], [action('Resume TreeSeed install', 'configure-services'), catalog], {
    notice: notice('success', 'TreeDX is available in Product Engineering', 'The running service and its workspace offer are verified.')
  }),
  screen('hosting-blocked', 'app-new', 'Configure deployment', release + ' · Acquired release', [], [
    action('Repair Railway connection', 'hosting-repair'), catalog
  ], { configureTab: 'target', label: 'Configure deployment · Railway grant rejected',
    notice: notice('attention', 'Railway access needs attention', 'The saved grant was rejected. Your release, target, storage choice, and first administrator are saved.') }),
  screen('hosting-repair', 'connection', 'Replace Railway workspace token', housing, [
    contents('Saved connection', facts(['Workspace', 'Internal Platfolio'], ['Status', 'Authorization rejected'], ['Originating task', appName])),
    contents('Replace workspace token', input('Railway workspace token', '', 'password'),
      prose('The spoke checks the token against Internal Platfolio before saving it in Vault.'))
  ], [action('Check replacement grant', 'hosting-restored'), back('Back to saved install', 'hosting-blocked')], {
    label: 'Repair Railway connection'
  }),
  screen('hosting-restored', 'connection', 'Railway connection verified', housing, [
    contents('Saved install', draft, firstAdmin)
  ], [action('Resume TreeSeed install', 'install')], {
    notice: notice('success', 'The original workspace was verified', 'The replacement grant is saved in the spoke Vault. Confirm the saved target before reviewing deployment.')
  }),
  screen('identity-blocked', 'app-new', 'Configure deployment', release + ' · Acquired release', [], [
    action('Open Shared Identity setup', 'identity-setup'), catalog
  ], { configureTab: 'services', label: 'Configure deployment · Team sign-in setup required',
    notice: notice('attention', 'Team sign-in setup is incomplete', 'Verify the application realm before this app can register its sign-in client.') }),
  screen('identity-setup', 'dependencies', 'Shared Identity setup', 'Team Keycloak · Production', [
    contents('Application realm', facts(['Deployed service', signIn]), input('Application realm', 'applications'),
      prose('Platfolio creates a dedicated realm and keeps its client registration and recovery credentials in this workspace’s Vault.'),
      prose('Account verification and recovery use the mail relay configured for this realm.'))
  ], [action('Provision application realm', 'configure-services'), back('Back to saved install', 'identity-blocked')]),
  screen('review', 'review-plan', 'Review deployment', release + ' · Acquired release', [
    contents('App and target', facts(['App name', app, 'app-name'], ['Workspace', team], ['Environments', 'Production', 'environment'],
      ['Hosting connection', housing, 'hosting'], ['Exact release', release])),
    contents('Workspace services', facts(
      ['Identity service', signIn, 'identity'], ['Sign-in setup', 'Register TreeSeed with the selected identity service'],
      ['First administrator', email, 'administrator'], ['TreeDX service', storage, 'storage'],
      ['Repository', 'Create a private repository for each app environment'],
      ['App credential', 'Grant access to that repository and store the credential in the spoke Vault']),
      prose('Send the optional administrator invitation after verifying the app.'))
  ], [action('Approve and deploy', 'progress')]),
  screen('progress', 'operation', 'Deploying Research Library', appName, [
    contents('Deployment progress', progress('Deployment progress', ...deploymentStages))
  ], [action('Check deployment status', 'ready')], {
    description: 'You can leave this page. The spoke continues the deployment and records its progress.'
  }),
  screen('ready', 'operation', 'Deployment complete', appName, [
    contents('Deployment evidence', progress('Deployment evidence', ...deploymentStages.map(([title, description], i): Stage =>
      [title, i === 3 ? 'App readiness and storage access verified.' : description, 'Done']))),
    contents('First administrator', facts(['Recipient', email, 'administrator'], ['Role', 'Administrator'], ['Delivery', 'Sent · Waiting for acceptance']))
  ], [action('Manage app access', 'access'), back('View storage connection', 'dependencies')], {
    notice: notice('success', 'Research Library is ready', 'The spoke verified the release and required services.')
  }),
  screen('access', 'configuration', 'Configuration', appName, [], [
    action('Invite app user', 'invite'), back('View storage connection', 'dependencies')
  ], { accessMode: 'roster', label: 'Configuration · App access' }),
  screen('invite', 'configuration', 'Configuration', appName, [], [], {
    accessMode: 'invite', label: 'Configuration · Invite an app user'
  }),
  screen('invited', 'configuration', 'Configuration', appName, [], [
    action('Back to app access', 'access')
  ], { accessMode: 'invited', label: 'Configuration · Invitation sent' }),
  screen('reset-review', 'configuration', 'Configuration', appName, [
    contents('Send a password-reset link', facts(['Recipient', email], ['Identity provider', signIn]),
      prose('This is their shared team account. Keycloak sends the link and manages the password change.')),
    contents('Account scope', accessScope)
  ], [action('Send reset link', 'reset-sent'), back('Cancel', 'access')], { accessMode: 'reset', label: 'Configuration · Review password-reset link' }),
  screen('reset-sent', 'configuration', 'Configuration', appName, [], [action('Back to app access', 'access')], {
    accessMode: 'reset-sent', label: 'Configuration · Password-reset request accepted',
    notice: notice('info', 'Reset email requested', 'Keycloak accepted the request for ' + email + '.')
  }),
  screen('remove-review', 'review-plan', 'Review removal of app access', appName, [
    contents('Selected app grant', facts(['Recipient', otherUser], ['Current role', 'Member'], ['App environment', appName])),
    contents('Effect', prose('Remove access to Research Library production. The shared team account and access to other apps stay active.'))
  ], [action('Remove app access', 'removed', 'danger'), back('Cancel', 'access')]),
  screen('removed', 'operation', 'App access removed', appName, [
    contents('Verified scope', facts(['App environment', appName], ['Role removed', 'Member'], ['Shared account', 'Retained']))
  ], [action('Back to app access', 'access')], {
    notice: notice('success', 'Revocation verified', 'Research Library production no longer accepts the removed grant.')
  }),
  screen('dependencies', 'dependencies', 'Dependencies', appName, [
    contents('TreeDX storage', binding),
    contents('Verification', progress('Verification', ['Service reachable', 'Endpoint verified from the consumer environment.', 'Done'],
      ['Repository access verified', 'The credential is scoped to this repository.', 'Done']))
  ], [action('Review credential rotation', 'rotation-review'), back('Manage app access', 'access')]),
  screen('rotation-review', 'review-plan', 'Review credential rotation', appName, [
    contents('Connection', binding),
    contents('Rotation order', progress('Rotation order', ['Issue replacement', 'Keep the repository and access scope.', 'Pending'],
      ['Verify the consumer', 'Test the replacement from the app environment.', 'Pending'],
      ['Revoke previous credential', 'Run after the replacement is verified.', 'Pending']))
  ], [action('Approve rotation', 'rotation-verified'), back('Cancel', 'dependencies')]),
  screen('rotation-retry', 'operation', 'Credential rotation needs attention', appName, [
    contents('Connection', binding),
    contents('Verification', progress('Verification', ['Replacement issued', 'Recorded in the spoke Vault.', 'Done'],
      ['Verify consumer access', 'The app could not confirm access with the replacement.', 'Waiting'],
      ['Revoke previous credential', 'Waiting for replacement verification.', 'Pending']))
  ], [action('Retry verification', 'rotation-verified'), back('Back to Dependencies', 'dependencies')], {
    notice: notice('attention', 'Replacement verification is incomplete', 'The previous credential remains active. Retry uses the same approved binding.')
  }),
  screen('rotation-verified', 'operation', 'Credential rotation verified', appName, [
    contents('Connection', binding),
    contents('Verification', progress('Verification', ['Replacement placed', 'The app received the scoped credential from Vault.', 'Done'],
      ['Consumer access verified', 'The same repository is available to this app.', 'Done'],
      ['Previous credential revoked', 'The provider rejected the superseded credential.', 'Done']))
  ], [action('Back to Dependencies', 'dependencies')])
];
