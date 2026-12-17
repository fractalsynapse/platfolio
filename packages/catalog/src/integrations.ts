import { paginateById } from '@platfolio/api-contract';
import type { components, operations } from '@platfolio/api-contract/product-types';

type Integration = components['schemas']['Integration'];
type Query = NonNullable<operations['listIntegrations']['parameters']['query']>;

const entries = [
  { id: 'railway', name: 'Railway', category: 'hosting', readiness: 'available',
    capabilities: ['Launch private Platfolio in a Railway workspace', 'Review the target project before deployment'],
    permissions: ['Workspace administrator access to the workspace you select'] },
  { id: 'github', name: 'GitHub', category: 'source_control_ci', readiness: 'pilot',
    capabilities: ['Read project files from approved repositories', 'Connect repositories for CI workflows'],
    permissions: ['Access to the repositories and permissions authorized for the GitHub App'] },
  { id: 'custom-domains', name: 'Custom domains', category: 'dns_domains', readiness: 'available',
    capabilities: ['Show records to add at your existing DNS provider', 'Verify DNS and HTTPS for the selected workspace'],
    permissions: ['Access to edit DNS records at your provider'] },
  { id: 'oci-registry', name: 'OCI registries', category: 'registry', readiness: 'pilot',
    capabilities: ['Keep private images in an included or approved external registry', 'Pull artifacts by immutable digest'],
    permissions: ['Registry access scoped to the image repositories you use'] },
  { id: 'oidc', name: 'OpenID Connect', category: 'identity', readiness: 'pilot',
    capabilities: ['Connect an application to a compatible identity service'],
    permissions: ['Authority to configure the application client in the selected issuer'] },
  { id: 'railway-backups', name: 'Railway backups', category: 'backup_storage', readiness: 'pilot',
    capabilities: ['Protect persistent volumes and select a recovery point'],
    permissions: ['Access to the project and its volumes'] },
  { id: 'codex-support', name: 'Codex support agent', category: 'support_ai', readiness: 'pilot',
    capabilities: ['Triage workspace feedback and draft proposals for review'],
    permissions: ['Explicit worker approval and scoped repository access'] },
  { id: 'ssh', name: 'SSH servers', category: 'hosting', readiness: 'planned',
    capabilities: ['Deploy over SSH to a server you operate'] },
] satisfies Integration[];
const integrations: readonly Integration[] = entries.map((entry) => ({ ...entry, maintainer: 'Fractal Synapse' }));

export const integrationCatalog = {
  list({ category, q, cursor, limit = 30 }: Query) {
    const search = q?.trim().toLowerCase();
    const selected = integrations.filter((entry) => (!category || entry.category === category) &&
      (!search || [entry.name, entry.category, ...entry.capabilities].some((label) => label.toLowerCase().includes(search))));
    return paginateById(selected, limit, cursor, ['integrations', category, search]);
  },
  get(id: string): Integration | undefined {
    return integrations.find((entry) => entry.id === id);
  },
};
