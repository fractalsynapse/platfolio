import { createHash } from 'node:crypto';
import { platforms, type Platform } from './states.ts';

const repositories = {
  treeseed: 'https://github.com/fractalsynapse/treeseed',
  treedx: 'https://github.com/fractalsynapse/treedx',
} as const;

export const date = '2026-12-25T15:00:00Z';
export const previousDate = '2026-11-27T14:30:00Z';
export const publisher = { displayName: 'Fractal Synapse', handle: 'fractalsynapse', public: true };
export const platformDetails = {
  treeseed: {
    repository: repositories.treeseed,
    topics: ['knowledge-management', 'publishing'],
    technologies: ['typescript', 'postgresql', 'docker-compose'],
    readme: [
      '# A knowledge hub for your team',
      'Write and revise books together, group them into collections, and publish editions readers can cite. Use TreeSeed for team handbooks, technical documentation, and research collections.',
      '## What you can do',
      '- Manage draft and published editions with a record of what changed.',
      '- Publish public collections and export exact collection XML for reuse.',
      '- Give editors and readers access through your team’s sign-in.',
      '## Where your data lives',
      'TreeSeed runs in your workspace. A dedicated PostgreSQL database holds app records and permissions. Your selected TreeDX service stores versioned book content. Use a separate staging environment if you want to rehearse changes before publishing from production.',
      '## Getting started',
      'Choose a release and pair it with your team’s identity and TreeDX services. Add a first administrator to open the hub after deployment.',
    ].join('\n\n'),
    requirements: [
      ['Hosting', 'A workspace connection that supports HTTPS and a dedicated PostgreSQL database.'],
      ['Team sign-in', 'Spoke Keycloak or a deployed Shared Identity service.'],
      ['Book storage', 'A compatible TreeDX service offered in this workspace.'],
    ],
    steps: [
      ['Choose a release', 'Read the changes and deployment requirements before installing.'],
      ['Connect your services', 'Select your Keycloak and TreeDX deployments by name.'],
      ['Start your hub', 'Deploy to Production and optionally add Staging.'],
    ],
    notes: [
      '### Publish collections with exact editions\n\n- Write and review successive book editions.\n- Publish collections with stable citations and export them as collection XML.\n- Set up team sign-in and connect the hub to your workspace’s TreeDX service.',
      '### Preview the editing workflow\n\n- Create books and organize editions into collections.\n- Review how drafts move into publication.',
    ],
  },
  treedx: {
    repository: repositories.treedx,
    topics: ['versioned-storage', 'developer-tools'],
    technologies: ['git', 'elixir', 'docker-compose'],
    readme: [
      '# Git-backed storage for your applications',
      'TreeDX gives applications an API for storing and querying versioned Git repositories. Use one deployment as a workspace service for multiple approved apps.',
      '## What you can do',
      '- Read files at a specific commit and inspect repository history.',
      '- Query indexed repository contents through HTTP.',
      '- Give each consuming app scoped access to its own repositories.',
      '## Where your data lives',
      'TreeDX keeps repositories on persistent storage attached to its deployment. The workspace owner can offer the running service to eligible consumers.',
      '## Getting started',
      'Deploy TreeDX with shared identity. Make the verified service available to your workspace and approve bindings from applications such as TreeSeed.',
    ].join('\n\n'),
    requirements: [
      ['Hosting', 'A container target with a persistent volume for Git repositories.'],
      ['Team sign-in', 'Spoke Keycloak or a deployed Shared Identity service.'],
    ],
    steps: [
      ['Deploy TreeDX', 'Choose the released service and a workspace hosting connection.'],
      ['Offer the service', 'Make the verified deployment available to your workspace.'],
      ['Connect an app', 'Approve repository access for a consumer such as TreeSeed.'],
    ],
    notes: [
      '### Share repository storage across your workspace\n\n- Use the repository and commit APIs without cloning every repository.\n- Query indexed content and verify access before starting a consuming app.',
      '### Repository API preview\n\n- Inspect refs and files.\n- Store repositories on a persistent volume.',
    ],
  },
} as const;

export function releaseRecord(platform: Platform, previous = false) {
  const product = platforms[platform];
  const version = previous ? product.previous : product.version;
  const id = product.title.toLowerCase() + '-' + version;
  return { id, listingId: platform, version, kind: product.kind, status: previous ? 'withdrawn' : 'published',
    publishedAt: previous ? previousDate : date, changes: platformDetails[platform].notes[previous ? 1 : 0],
    pin: { kind: 'release', recipeDigest: 'sha256:' + createHash('sha256').update('recipe:' + id).digest('hex'), digest: 'sha256:' + createHash('sha256').update('design-fixture:' + id).digest('hex'), releaseId: id } } as const;
}
