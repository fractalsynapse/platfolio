// Example releases for the design walkthrough. This prototype makes no registry requests.
const releases = {
  railway: {
    title: 'Railway', name: '@platfolio/railway', version: '0.13.1', publisher: 'Platfolio', mark: 'railway', official: true, hub: true,
    summary: 'Launch private workspaces from the hub. Deploy apps and protect volumes on a spoke.',
    category: 'Hosting', capabilities: [
      ['Private workspace management', 'Launch and update a private workspace from the hub.'],
      ['App hosting', 'Deploy pinned images and attach domains to spoke apps.'],
      ['Volume backups', 'List, schedule and restore backups for Railway volumes.'],
    ],
    destination: 'api.railway.com', scope: 'Selected Railway workspace',
  },
  github: {
    title: 'GitHub', name: '@platfolio/github', version: '0.13.0', publisher: 'Platfolio', mark: 'GH', tint: 'ink', official: true, hub: true,
    summary: 'Connect repositories, run Actions and use GitHub Container Registry.',
    category: 'Source control & CI', capabilities: [
      ['Repositories', 'Read source and release metadata from approved repositories.'],
      ['GitHub Actions', 'Dispatch approved workflows and read their results.'],
      ['Container registry', 'Pull authorized OCI images from GHCR.'],
      ['Workload identity', 'Verify GitHub Actions OIDC claims for approved jobs.'],
      ['GitHub sign-in', 'Offer GitHub OAuth to identify a signed-in person.'],
    ],
    destination: 'api.github.com · ghcr.io', scope: 'Selected repositories or image packages',
  },
  cloudflare: {
    title: 'Cloudflare', name: '@platfolio/cloudflare', version: '0.13.0', publisher: 'Platfolio', mark: 'CF', tint: 'gold', official: true,
    summary: 'Manage DNS records and give apps access to R2 object storage.',
    category: 'DNS & domains', capabilities: [
      ['Managed DNS', 'Read and update records in the zone you authorize.'],
      ['R2 object storage', 'Bind an S3-compatible bucket to an eligible app.'],
    ],
    destination: 'api.cloudflare.com', scope: 'Selected DNS zone or R2 bucket',
  },
  codex: {
    title: 'Codex', name: '@platfolio/codex', version: '0.13.0', publisher: 'Platfolio', mark: 'CX', tint: 'violet', official: true,
    summary: 'Run approved agent tasks and stream worker events and approval requests.',
    category: 'Support & AI', capabilities: [
      ['Agent runtime', 'Start approved Codex tasks with worker-scoped tools.'],
    ],
    destination: 'Configured Codex runtime', scope: 'Approved worker and tools',
  },
  northline: {
    title: 'Northline DNS', name: '@northline/dns', version: '0.9.2', publisher: 'Northline Labs', mark: 'NL', tint: 'blue', official: false,
    summary: 'Manage DNS zones for apps running in private workspaces.',
    category: 'DNS & domains', capabilities: [
      ['Managed DNS', 'Read and change records in the DNS zone you select.'],
    ],
    destination: 'dns.example.net', scope: 'Selected DNS zone',
  },
  server: {
    title: 'Server', name: '@platfolio/server', version: '0.13.0', publisher: 'Platfolio', mark: 'SSH', tint: 'ink', official: true,
    summary: 'Deploy Compose workloads to a physical server or VM you operate.',
    category: 'Hosting', capabilities: [
      ['SSH hosting', 'Use a verified host and Vault-backed SSH credential to deploy Compose workloads.'],
    ],
    destination: 'Selected SSH host', scope: 'Selected server',
  },
};

const contexts = {
  hub: { name: 'Fractal Synapse', team: 'Fractal Synapse', initials: 'FS', subtitle: 'Hub team · Owner', kind: 'hub' },
  'hub-alt': { name: 'Product Engineering', team: 'Product Engineering', initials: 'PE', subtitle: 'Hub team · Owner', kind: 'hub' },
  spoke: { name: 'Studio Sandbox', team: 'Product Engineering', initials: 'PE', subtitle: 'Studio Sandbox · Private workspace · Owner', kind: 'spoke' },
  public: { name: 'Public marketplace', kind: 'public' },
  reviewer: { name: 'Hub administration', team: 'Hub administration', initials: 'PF', subtitle: 'Hub · Installation operator', kind: 'reviewer' },
};

const categories = ['Hosting', 'Source control & CI', 'DNS & domains', 'Container registries', 'Identity', 'Support & AI'];
const artwork = {
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  arrows: '<path d="m8 10 4 4 4-4"/>',
  arrow: '<path d="M4 12h15m-5-5 5 5-5 5"/>',
  back: '<path d="M20 12H5m5-5-5 5 5 5"/>',
  marketplace: '<path d="m12 3 9 9-9 9-9-9Z"/>',
  publish: '<path d="M12 20V4m-5 5 5-5 5 5"/>',
  apps: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  connections: '<path d="M5 12h14M9 8l-4 4 4 4m6-8 4 4-4 4"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  warning: '<path d="m12 4 9 16H3l9-16Zm0 6v4m0 3h.01"/>',
  shield: '<path d="M12 21s7-4 7-11V5l-7-2-7 2v5c0 7 7 11 7 11Zm-3-9 2 2 4-4"/>',
  box: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm-8 4.5 8 4.5 8-4.5M12 12v9"/>',
  menu: '<path d="M5 8h14M5 12h14M5 16h14"/>',
  theme: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16"/>',
};

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function icon(name, size = 16) {
  return `<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${artwork[name]}</svg>`;
}

const exampleDigests = {
  '@northline/dns@0.9.2': 'sha256:20cafd2330ae980438cb0e11c01783ae40443a7b8e3c597a453b8e6317fef03a',
  '@northline/dns@1.0.0': 'sha256:49496ce0d3eed76bfc7672dbae623fe93cf5337550434b1c48d41d519e55df26',
  '@northline/zone-sync@0.4.0': 'sha256:1aaee2edaeedc5324e2ee8ea1939541d5addd8f9c23ba41a23ae731ad64426a1',
};

function releaseDigest(release) {
  return exampleDigests[release.name + '@' + release.version] ?? 'Illustrative digest for this preview release';
}
