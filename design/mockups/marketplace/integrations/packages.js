// Example releases for the design walkthrough. This prototype makes no registry requests.
const releases = {
  railway: {
    title: 'Railway', name: '@platfolio/railway', version: '0.13.1', publisher: 'Platfolio', mark: 'railway', official: true, hub: true,
    summary: 'Launch private workspaces from the hub. Deploy apps and protect volumes on a spoke.',
    category: 'Hosting', categories: ['Backup & storage'], capabilities: [
      ['Private workspace management', 'Launch and update a private workspace from the hub.', ['hub']],
      ['App hosting', 'Deploy pinned images and attach domains to spoke apps.'],
      ['Volume backups', 'List, schedule and restore backups for Railway volumes.'],
    ],
    destination: 'api.railway.com', scope: 'Selected Railway workspace',
  },
  github: {
    title: 'GitHub', name: '@platfolio/github', version: '0.13.0', publisher: 'Platfolio', mark: 'github', official: true, hub: true,
    summary: 'Connect repositories, run Actions and use GitHub Container Registry.',
    category: 'Source control & CI', categories: ['Container registries', 'Identity'], capabilities: [
      ['Repositories', 'Read source and release metadata from approved repositories.', ['hub', 'spoke']],
      ['GitHub Actions', 'Dispatch approved workflows and read their results.'],
      ['Container registry', 'Pull authorized OCI images from GHCR.'],
      ['Workload identity', 'Verify GitHub Actions OIDC claims for approved jobs.', ['hub', 'spoke']],
      ['Platfolio sign-in', 'Offer GitHub sign-in through this installation’s Keycloak broker.', ['hub', 'spoke']],
      ['Hosted app sign-in', 'Offer GitHub OAuth through the consuming app’s identity setup.'],
    ],
    destination: 'api.github.com · ghcr.io', scope: 'Selected repositories or image packages',
  },
  cloudflare: {
    title: 'Cloudflare', name: '@platfolio/cloudflare', version: '0.13.0', publisher: 'Platfolio', mark: 'cloudflare', official: true,
    summary: 'Manage DNS records and give apps access to R2 object storage.',
    category: 'DNS & domains', categories: ['Backup & storage'], capabilities: [
      ['Managed DNS', 'Apply the hosting provider’s routing and ownership records in the authorized zone.'],
      ['R2 object storage', 'Bind an S3-compatible bucket to an eligible app.'],
    ],
    destination: 'api.cloudflare.com', scope: 'Selected DNS zone or R2 bucket',
  },
  codex: {
    title: 'Codex', name: '@platfolio/codex', version: '0.13.0', publisher: 'Platfolio', mark: 'codex', official: true,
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

const categories = ['Hosting', 'Source control & CI', 'DNS & domains', 'Container registries', 'Identity', 'Backup & storage', 'Support & AI'];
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
  '@platfolio/railway@0.13.0': 'sha256:8c1668396f32a00e8a83c1a33421db22f21d0037c6392f4c0104372e625073c0',
  '@platfolio/railway@0.13.1': 'sha256:f2d23dc3b6fc8871bd1e0523565e0a6d8729e7dea1b33710264b87c84718a519',
  '@platfolio/railway@0.14.0': 'sha256:844916733a4dcde26ca0e1252125405a997918173c74881d300bcae2c4fda087',
  '@platfolio/github@0.13.0': 'sha256:0a1d7f8ce47bc529e85d60ab85768fe957afe6ea1c244c7645b829e0b5efdfc2',
  '@platfolio/github@0.13.1': 'sha256:69274bdb6dcf03c9101a84482365180f4148a58de2e59b30213fe8e5c705a467',
  '@platfolio/github@0.14.0': 'sha256:aa5b3df5027f0a805b29b1577eab122a5e3de10aed96049e1c562aa67d83ade2',
  '@platfolio/cloudflare@0.13.0': 'sha256:8032f000790d3741215d4043ca720c9753b56240f493230968378146d87c2097',
  '@platfolio/cloudflare@0.13.1': 'sha256:fbf47debf7a34e6c9dc009e7b84793cc7f46e868784821d3fcf99f8ea1416ce3',
  '@platfolio/cloudflare@0.14.0': 'sha256:6da1536bab4792d4b644144cd7dd13178496ba598f68d1f5e7bd13bfc137ae35',
  '@platfolio/codex@0.13.0': 'sha256:26a9a2db4226245191ad17c98fe3880c5d9f608e4a15d75dbf56086dfff7a7c5',
  '@platfolio/codex@0.13.1': 'sha256:314513a253a93449586ee85941e1c5165651aebb6c05cb1c5af89e41a8395dcc',
  '@platfolio/codex@0.14.0': 'sha256:9e9332f66a5babcfcef53ece8309631d322da02d3807a2bd1d6723befa38ed14',
  '@platfolio/server@0.13.0': 'sha256:e168d7a1c1d8b3d84205c166f9ff86294efd64ef242a17952caa49f067cee892',
  '@platfolio/server@0.13.1': 'sha256:c7f5b4c566b9c632df5f4e467f8708ac955b0d3bcde97bdd2d9ddc64e7855a5e',
  '@platfolio/server@0.14.0': 'sha256:2c376d4872feeaf3b745c3528c5fdd226bd19a8cae346ec90fa1230a5ed52d0e',
  '@northline/zone-tools@1.0.0': 'sha256:fcbdb33ee9e26d3ebb9c07b3b0994c4d73734229ff71a57a376078daa4f058a0',
  '@northline/zone-tools@1.0.1': 'sha256:cee4fd429ce29f242d22d48c024ce604370040ed7238570c95449c9a382aeef3',
  '@northline/zone-tools@1.1.0': 'sha256:2e4e2fe0c5e9021f54f6da4ac2d0625e1d34a42519d92fcc85cced5acf8df9cf',
};

function releaseDigest(release) {
  return exampleDigests[release.name + '@' + release.version] ?? 'Illustrative digest for this preview release';
}
