import type { components } from '@platfolio/api-contract/product-types';
import type { productClient } from '../../server/product.ts';
import { serviceMatchesDependency } from '../../../../../packages/contracts/src/deployment-dependency.ts';

type Types = components['schemas'];
type Client = ReturnType<typeof productClient>;
type EnvironmentScope = { teamId: string; appId: string; environment: string };
type SharedService = Types['ServiceContract'];
type Choice = { service: SharedService; binding: Types['Binding'] | undefined; terminalRequests: string[] };
export type Requirement = { dependency: Types['AppDependency']; choices: Choice[]; selected: string };

export function matchesDependency(service: SharedService, capability: string) {
  return service.publicationState === 'published' && service.availability === 'connect_running' &&
    serviceMatchesDependency(service.capability, service.version, capability);
}

export function serviceChoice(service: SharedService) {
  return JSON.stringify([service.id, service.version]);
}

async function collect<T>(read: (cursor?: string) => Promise<{ items: T[]; nextCursor?: string } | undefined>) {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await read(cursor);
    if (!page) return;
    items.push(...page.items);
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) return;
    if (cursor) seen.add(cursor);
  } while (cursor);
  return items;
}

export async function marketplaceRequirements(client: Client, path: EnvironmentScope, definition: Types['AppDeploymentDefinition'],
  mappings: Types['HostingMappings']): Promise<Requirement[] | undefined> {
  const dependencies = definition.dependencies ?? [];
  const hasShared = dependencies.some(({ modes }) => modes.includes('shared'));
  const [services, bindings] = hasShared ? await Promise.all([
    collect<SharedService>(async (cursor) => {
      const result = await client.GET('/shared-services', {
        params: { query: { teamId: path.teamId, ...(cursor ? { cursor } : {}), limit: 100 } },
      }).catch(() => undefined);
      return !cursor && result?.response.status === 404 ? { items: [] } : result?.data;
    }),
    collect<Types['Binding']>(async (cursor) => {
      const result = await client.GET('/teams/{teamId}/apps/{appId}/environments/{environment}/bindings', {
        params: { path, query: { ...(cursor ? { cursor } : {}), limit: 100 } },
      }).catch(() => undefined);
      return !cursor && result?.response.status === 404 ? { items: [] } : result?.data;
    }),
  ]) : [[], []];
  if (!services || !bindings) return;
  return dependencies.map((dependency) => {
    const saved = mappings.dependencies?.find(({ id }) => id === dependency.id);
    const choices = dependency.modes.includes('shared') ? services
      .filter((service) => matchesDependency(service, dependency.capability) &&
        service.audience === 'workspace' &&
        !(service.workspaceProvider?.appId === path.appId && service.workspaceProvider.environment === path.environment))
      .map((service) => {
        const history = bindings.filter((binding) => binding.serviceId === service.id && binding.contractVersion === service.version);
        const matches = history.filter(({ state }) => state === 'ready' || state === 'approved' || state === 'verifying' || state === 'requested');
        return { service, binding: matches.find(({ id }) => id === saved?.serviceRequestId) ??
          matches.find(({ state }) => state === 'ready' || state === 'approved') ?? matches[0],
          terminalRequests: history.filter(({ state }) => state === 'revoked' || state === 'failed').map(({ id }) => id).sort() };
      }) : [];
    const connected = choices.find(({ binding }) => binding && binding.id === saved?.serviceRequestId);
    const pending = choices.filter(({ binding }) => binding);
    const defaultIdentity = dependency.capability === 'oidc@1' && dependency.modes.includes('shared');
    const selected = connected ? serviceChoice(connected.service)
      : saved ? saved.mode === 'shared' ? '' : saved.mode
      : defaultIdentity ? 'team-identity'
      : pending.length === 1 ? serviceChoice(pending[0]!.service)
      : choices.length === 1 && dependency.modes.length === 1 ? serviceChoice(choices[0]!.service)
      : dependency.modes.length === 1 && dependency.modes[0] !== 'shared' ? dependency.modes[0]!
      : '';
    return { dependency, choices, selected };
  });
}

export async function marketplaceHostingConnections(client: Client, teamId: string) {
  const [integrations, connections] = await Promise.all([
    collect<Types['Integration']>(async (cursor) => (await client.GET('/integrations', {
      params: { query: { category: 'hosting', limit: 100, ...(cursor ? { cursor } : {}) } },
    }).catch(() => undefined))?.data),
    collect<Types['Connection']>(async (cursor) => (await client.GET('/teams/{teamId}/connections', {
      params: { path: { teamId }, query: { limit: 100, ...(cursor ? { cursor } : {}) } },
    }).catch(() => undefined))?.data),
  ]);
  if (!integrations || !connections) return;
  const hosting = new Set(integrations.filter(({ readiness }) => readiness !== 'planned').map(({ id }) => id));
  return connections.filter(({ status, integrationId }) => status === 'verified' && hosting.has(integrationId));
}

export function submittedRequirements(form: FormData, requirements: Requirement[]) {
  const selections: { requirement: Requirement; choice?: Choice; placement?: Types['AppDependencySelection'] }[] = [];
  for (const requirement of requirements) {
    const { dependency, choices } = requirement;
    const value = form.get('dependency-' + dependency.id);
    if (value === 'team-identity' && dependency.capability === 'oidc@1' && dependency.modes.includes('shared')) continue;
    if ((value === 'managed' || value === 'bundled') && dependency.modes.includes(value)) {
      selections.push({ requirement, placement: { id: dependency.id, mode: value } });
      continue;
    }
    const choice = choices.find(({ service }) => serviceChoice(service) === value);
    if (!choice) return;
    const binding = choice.binding;
    selections.push({ requirement, choice, ...((binding?.state === 'approved' || binding?.state === 'ready') ?
      { placement: { id: dependency.id, mode: 'shared', serviceRequestId: binding.id } } : {}) });
  }
  return selections;
}
