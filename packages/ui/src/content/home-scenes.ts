import type { ProductScene } from '@platfolio/ui/components/ProductExample.tsx';

const appNavigation = {
  entries: ['Overview', 'Deployments', 'Configuration', 'Dependencies', 'Lifecycle'],
  current: 'Overview',
};
const starterWeb: ProductScene = {
  scope: 'Platfolio Hub / Marketplace',
  place: 'Public catalog',
  title: 'Starter Web',
  description: 'A source starter with a web frontend, an API, and CI/CD.',
  navigation: { entries: ['Explore', 'Starters', 'Shared services', 'Hosted applications'], current: 'Starters' },
  rows: [
    { label: 'Release 0.1.0', description: 'Source template · reviewed revision', state: 'Selected' },
    { label: 'What you get', description: 'Compose definition, source code, and CI/CD files' },
    { label: 'Source and hosting', description: 'GitHub for the repository. Railway for the deployed app.' },
  ],
  evidence: { label: 'Published by Platfolio', description: 'An open-source starter you can build on in your own repository.' },
  action: 'Use in private Platfolio',
};

export const walkthrough = [
  { label: 'Select a release', caption: 'Choose the starter release from the hub before opening your private workspace.', scene: starterWeb },
  { label: 'Launch the workspace', caption: 'Review where the private workspace will run and the permissions it needs.', scene: {
    scope: 'Platfolio Hub / Fractal Synapse', place: 'Private workspaces', title: 'Launch private Platfolio',
    description: 'Choose the Railway workspace for the deployment.',
    rows: [
      { label: 'Studio workspace', description: 'Private Platfolio · Production', state: 'Ready to review' },
      { label: 'Placement', description: 'Your connected Railway workspace' },
      { label: 'Included with Platfolio', description: 'Local accounts, secret storage, and release management' },
    ],
    action: 'Review launch',
  } },
  { label: 'Review the deploy', caption: 'Check the selected services, environment and release before applying.', scene: {
    scope: 'Studio workspace / Starter Web', place: 'Private workspace', title: 'Review deployment',
    description: 'Confirm which services will run in the selected environment.',
    navigation: { ...appNavigation, current: 'Deployments' },
    rows: [
      { label: 'Staging', description: 'Starter Web · release 0.1.0', state: 'Selected' },
      { label: 'web and api', description: 'Release images resolved to immutable digests', state: 'Verified', tone: 'success' },
      { label: 'Configuration', description: 'Required variables and secret references', state: 'Ready', tone: 'success' },
    ],
    action: 'Deploy to staging',
  } },
  { label: 'Verify in staging', caption: 'Check observed health and keep the same image digests for promotion.', scene: {
    scope: 'Studio workspace / Starter Web', place: 'Private workspace', title: 'Staging is healthy',
    description: 'The environment is running Starter Web release 0.1.0.',
    navigation: { ...appNavigation, current: 'Deployments' },
    rows: [
      { label: 'Release pin', description: '0.1.0 · verified image digests', state: 'Retained', tone: 'success' },
      { label: 'Application endpoint', description: 'HTTPS health check confirmed', state: 'Healthy', tone: 'success' },
    ],
    action: 'Review promotion',
  } },
] as const satisfies readonly [{ label: string; caption: string; scene: ProductScene }, ...{ label: string; caption: string; scene: ProductScene }[]];

export const composeScene: ProductScene = {
  scope: 'Studio workspace / Add app',
  place: 'Compose import example',
  code: 'services:\n  web:\n    build: ./web\n    ports:\n      - "8080:8080"\n  worker:\n    build: ./worker',
  title: 'Deployment plan',
  description: 'Choose how each Compose service runs in this environment.',
  rows: [
    { label: 'web', description: 'Public service · port 8080', state: 'Detected' },
    { label: 'worker', description: 'Background service', state: 'Detected' },
    { label: 'Secrets', description: 'Place required values through the spoke', state: 'Review', tone: 'attention' },
  ],
  action: 'Review plan',
};

export const identityScene: ProductScene = {
  scope: 'Studio workspace / Starter Web',
  place: 'Private workspace',
  title: 'Shared Identity',
  description: 'The app uses the selected OIDC service for staging sign-in.',
  navigation: { ...appNavigation, current: 'Dependencies' },
  rows: [
    { label: 'Service binding', description: 'Shared Identity → Starter Web', state: 'Connected', tone: 'success' },
    { label: 'Credential placement', description: 'Local OpenBao · approved target', state: 'Verified', tone: 'success' },
    { label: 'Application sign-in', description: 'Issuer and callback checked', state: 'Passed', tone: 'success' },
  ],
  evidence: { label: 'Binding scope', description: 'Starter Web · Staging', items: ['Provider: Shared Identity'] },
  action: 'View dependency',
};

export const recoveryScene: ProductScene = {
  scope: 'Studio workspace / Starter Web',
  place: 'Private workspace',
  title: 'Review rollback',
  description: 'Review previous images and data compatibility before applying the rollback.',
  navigation: { ...appNavigation, current: 'Lifecycle' },
  rows: [
    { label: 'Applied release', description: '0.1.1 · current staging deployment', state: 'Running' },
    { label: 'Rollback target', description: '0.1.0 · exact images retained in the spoke', state: 'Verified', tone: 'success' },
    { label: 'Data checks', description: 'Current data works with the rollback target', state: 'Compatible', tone: 'success' },
  ],
  evidence: { label: 'Recovery evidence', description: 'Environment: Staging', items: ['Images retained locally', 'Restore point available'] },
  action: 'Review and approve',
};

export const homeMeta = { title: 'Platfolio', description: 'Deploy and connect Docker Compose projects in a private workspace on Railway.' };
