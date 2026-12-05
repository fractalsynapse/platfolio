import type { components, operations } from '@platfolio/api-contract/product-types';

type Integration = components['schemas']['Integration'];
type Query = NonNullable<operations['listIntegrations']['parameters']['query']>;

export const integrationCategories = {
  hosting: 'Hosting',
  source_control_ci: 'Source control & CI',
  dns_domains: 'DNS & domains',
  registry: 'Container registries',
  identity: 'Identity',
  backup_storage: 'Backup storage',
  support_ai: 'Support & AI',
} satisfies Record<Integration['category'], string>;

export const readinessLabels = { available: 'Available', pilot: 'Pilot', planned: 'Planned' } satisfies Record<Integration['readiness'], string>;
export const integrationMarks: Readonly<Record<string, string>> = {
  github: 'GH', 'custom-domains': 'DNS', 'oci-registry': 'OCI', oidc: 'ID', 'railway-backups': 'BK', 'codex-support': 'AI', ssh: 'SSH',
};

export function integrationQuery(parameters: URLSearchParams): Query {
  const category = parameters.get('category');
  const q = parameters.get('q')?.trim().slice(0, 160);
  const cursor = parameters.get('cursor');
  return { ...(category && Object.hasOwn(integrationCategories, category) ? { category: category as Integration['category'] } : {}),
    ...(q ? { q } : {}), ...(cursor ? { cursor } : {}) };
}

export function integrationsHref(query: { [Key in keyof Query]?: Query[Key] | undefined }) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.set(key, String(value));
  }
  return '/integrations' + (search.size ? '?' + search : '');
}
