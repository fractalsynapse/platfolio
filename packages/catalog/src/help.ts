export interface HelpArticle {
  title: string;
  summary: string;
  sections: {
    title: string;
    body: string;
    steps?: string[];
    note?: { title: string; text: string };
    links?: { label: string; href: string }[];
  }[];
}

export const articles: Record<string, HelpArticle> = {
  'launch-private': {
    title: 'Launch private Platfolio',
    summary: 'Create a workspace in your Railway account and open it as the local owner.',
    sections: [
      {
        title: 'Before you start',
        body: 'You need a Platfolio account, a team you own, and permission to create projects in the target Railway workspace. Have your SMTP relay settings ready for setup.',
      },
      {
        title: 'Review the launch',
        body: 'Open Run private Platfolio and select Deploy private Platfolio.',
        steps: [
          'Choose the team that will own the workspace and give the workspace a name.',
          'Review the pinned release, services and storage for the single Production environment.',
        ],
        links: [{ label: 'Run private Platfolio', href: '/run-private' }],
      },
      {
        title: 'Connect Railway',
        body: 'Check the Railway account, workspace and requested permissions before authorizing access. Return to the same team to follow the launch.',
        note: { title: 'Hosting charges', text: 'Railway bills the connected account for the resources this workspace uses.' },
        links: [{ label: 'Hosting and privacy', href: '/docs/hosting-and-privacy' }],
      },
      {
        title: 'Open your private workspace',
        body: 'If you use a custom domain, copy the required DNS records and wait for DNS and HTTPS verification.',
        steps: [
          'Open the workspace from the launch and sign in with the one-time owner password.',
          'Choose a new password, configure the SMTP relay and finish local secret storage setup.',
          'Store the owner key and recovery file securely. Connect the marketplace when you are ready to use it.',
        ],
      },
      {
        title: 'Next steps',
        body: 'Choose an app to run in your workspace.',
        links: [
          { label: 'Deploy from the marketplace', href: '/docs/marketplace-deploy' },
          { label: 'Bring a Docker Compose project', href: '/docs/docker-compose' },
        ],
      },
    ],
  },
  'docker-compose': {
    title: 'Bring a Docker Compose project',
    summary: 'Keep the Compose definition you use in development and review hosting placement separately.',
    sections: [
      { title: 'Choose your repository and Compose file', body: 'Open Add app in your private workspace and select the source repository, revision and Compose file. Review the discovered services, required variables, images and volumes.' },
      { title: 'Map the environment settings', body: 'Choose where each service runs and which ports are public. Place credentials into the workspace’s secret store and attach them as references. The provider deployment plan combines those choices with the Compose definition.' },
      { title: 'Check the deployed app', body: 'Review the release and image digests before applying. When the deployment runs, check the selected environment’s observed status and reachable endpoints or worker readiness.' },
    ],
  },
  'marketplace-deploy': {
    title: 'Deploy from the marketplace',
    summary: 'Choose an exact release and open the right private workspace.',
    sections: [
      { title: 'Choose a platform type', body: 'Starter templates create editable source repositories. Shared services are capabilities that other apps can use. Hosted applications give users a web interface.' },
      { title: 'Choose your release and workspace', body: 'Open Releases to read the changelog and choose a version. When you start a deployment, keep that release selected while signing in or choosing a workspace.' },
      { title: 'Review the pinned artifacts', body: 'The workspace checks access and the exact published pin before creating a deployment plan. Check the version and digest again after the app reports healthy.' },
    ],
  },
  'hosting-and-privacy': {
    title: 'Hosting and privacy',
    summary: 'See what the hub and private workspace can access and who bills you for hosting.',
    sections: [
      { title: 'Your hosting account', body: 'Railway runs the services in the account you connect and bills that account for capacity. Platfolio shows the target project, the services to create, and the scope requested before you authorize the action.' },
      { title: 'Your workspace', body: 'A private workspace manages local teams, deployments, private artifacts, app secrets, and recovery data. It uses its own Keycloak and OpenBao. Keep the workspace recovery materials with the people authorized to administer it.' },
      { title: 'The hub', body: 'The hub provides the public catalog, workspace launch and enrollment, and the marketplace and proposal records teams choose to share. Private source, app secrets, and feedback reports stay within their owning workspace.' },
    ],
  },
  'custom-domains': {
    title: 'Add a custom domain',
    summary: 'Copy DNS records, check DNS, and wait for HTTPS to be ready.',
    sections: [
      { title: 'Choose the exact target', body: 'Open Domains for the private workspace or the app environment. Start a domain change for the web service that should answer requests.' },
      { title: 'Create and verify DNS records', body: 'At your DNS provider, enter the name, type, and value shown for each required record. Verify the records in Platfolio. DNS recognition and certificate issuance are separate checks.' },
      { title: 'Open the endpoint', body: 'After HTTPS is ready, open the hostname and confirm it reaches the selected environment.' },
    ],
  },
  'shared-services': {
    title: 'Connect a shared service',
    summary: 'Choose a compatible service contract and confirm that the app can use it.',
    sections: [
      { title: 'Choose the provider and consumer', body: 'Open Dependencies on the app environment. Select a service offering with the right contract version and review the service’s access requirements.' },
      { title: 'Place credentials privately', body: 'The consumer receives authorized endpoint and credential references in its own workspace. Review credential placement and verify that the app can reach the endpoint before relying on the binding.' },
    ],
  },
  recovery: {
    title: 'Restore an app from backup',
    summary: 'Use a verified checkpoint to recover an environment, or roll back to retained release images.',
    sections: [
      { title: 'Find the affected environment', body: 'Open Lifecycle and confirm the current verified release and storage scope. A release rollback can reuse retained images. Restoring a checkpoint also affects the selected data.' },
      { title: 'Review recovery evidence', body: 'Choose a compatible pin or backup. Review the observed state, timestamps, dependencies, and data compatibility before approving the operation.' },
      { title: 'Verify recovery', body: 'After the operation, check that the environment runs the expected pin and can read its expected data. Check the actual app endpoint or background worker.' },
    ],
  },
  publishing: {
    title: 'Publish a platform',
    summary: 'Prepare a release in a private workspace and publish the approved listing to the hub.',
    sections: [
      { title: 'Prepare the release', body: 'For a starter, select the source commit and Compose file that someone can build on. For an app or shared service, select the exact release artifacts and verify their digests.' },
      { title: 'Publish the approved material', body: 'Review the listing, changelog and delivery source. Only the approved release is published. Private image builds remain in the workspace.' },
    ],
  },
  feedback: {
    title: 'Send feedback and track a response',
    summary: 'Report an issue or idea with the relevant context and follow its progress.',
    sections: [
      { title: 'Send feedback from the page', body: 'Open Feedback in the header. Choose an idea or issue, describe the outcome you wanted, and attach relevant material. Review the redacted screenshot before sending it.' },
      { title: 'Check the response', body: 'Open Track my feedback to see the current status and reply to clarification requests. If your report becomes part of a published proposal, open it to follow its progress.' },
    ],
  },
  proposals: {
    title: 'Vote on a proposal',
    summary: 'Follow public proposals and help prioritize work for the platforms you use.',
    sections: [
      { title: 'Review the proposal', body: 'Open a proposal and read the change it describes and its progress. A vote helps maintainers decide what work to review. Maintainers decide which changes to accept.' },
      { title: 'Allocate priority credits', body: 'Choose how much available project priority to put behind a proposal. Your team can change how it allocates available credits within the eligible cycle.' },
    ],
  },
  'api-and-mcp': {
    title: 'Use the API and MCP',
    summary: 'Give automation scoped access to the installation that owns the task.',
    sections: [
      { title: 'Use the right installation and grant', body: 'Choose the target hub or workspace. Use an audience-bound credential and grant only the operations and resources the client needs.' },
      { title: 'Preview and review consequential changes', body: 'Use the allowed operation to generate a plan. Have an authorized person approve the exact plan in the workspace, then track the operation and verify the outcome.' },
    ],
  },
};

export const helpGroups = [
  { title: 'Get started', summary: 'Set up a private workspace and deploy your first app.', topics: ['launch-private', 'docker-compose', 'marketplace-deploy'] },
  { title: 'Deploy and operate', summary: 'Manage releases, domains, and recovery as your workspace grows.', topics: ['hosting-and-privacy', 'custom-domains', 'shared-services', 'recovery'] },
  { title: 'Publish and contribute', summary: 'Share platforms and help decide what improves next.', topics: ['publishing', 'feedback', 'proposals', 'api-and-mcp'] },
];
