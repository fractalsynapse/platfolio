import { randomUUID } from 'node:crypto';
import { InvalidCursor, resolveNode, validateAgainst, validateResponse, type SpecDocument } from '@platfolio/api-contract';
import type { ProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { integrationCatalog, publicCatalog } from '@platfolio/catalog';
import type { KernelContext } from '@platfolio/kernel';

type Installation = components['schemas']['Installation'];
type Problem = components['schemas']['Problem'];
export type Groups = { path: Record<string, unknown>; query: Record<string, unknown> };
export type Operation = ProductContract['operations'] extends ReadonlyMap<string, infer Value> ? Value : never;
type Reader = (input: Groups) => Promise<object | undefined>;
type Outcome = { status: 200; body: object } | { status: 400 | 404 | 503; body: Problem };

export type RemoteCatalog = (path: string, query: Groups['query']) => Promise<object | undefined>;

export const platformCatalogOperations = ['listPlatforms', 'getPlatform', 'listPlatformReleases', 'getPlatformRelease'] as const;
export type PlatformCatalogOperation = typeof platformCatalogOperations[number];

export function platformCatalogReaders(publications: KernelContext['store']['readMarketplaceCatalogPublications'], remoteCatalog?: RemoteCatalog): Record<PlatformCatalogOperation, Reader> {
  const catalog = async () => publicCatalog(await publications());
  return {
    listPlatforms: async ({ query }) => remoteCatalog ? remoteCatalog('/platforms', query) : (await catalog()).listPlatforms(query),
    getPlatform: async ({ path, query }) => remoteCatalog ? remoteCatalog('/platforms/' + path.listingId, query)
      : (await catalog()).getPlatform(String(path.listingId)),
    listPlatformReleases: async ({ path, query }) => remoteCatalog ? remoteCatalog('/platforms/' + path.listingId + '/releases', query)
      : (await catalog()).listPlatformReleases(String(path.listingId), query),
    getPlatformRelease: async ({ path, query }) => remoteCatalog
      ? remoteCatalog('/platforms/' + path.listingId + '/releases/' + path.releaseId, query)
      : (await catalog()).getPlatformRelease(String(path.listingId), String(path.releaseId)),
  };
}

export function publicReaders(context: KernelContext, installation: Installation, remoteCatalog?: RemoteCatalog): Record<string, Reader> {
  return {
    getInstallation: async () => installation,
    listIntegrations: async ({ query }) => integrationCatalog.list(query),
    getIntegration: async ({ path }) => integrationCatalog.get(String(path.integrationId)),
    ...platformCatalogReaders(() => context.store.readMarketplaceCatalogPublications(), remoteCatalog),
    getPublicTeam: async ({ path }) => {
      const handle = String(path.teamSlug);
      const profile = await context.store.readPublicTeamPresentation(handle);
      if (profile) return { handle, ...profile };
    },
  };
}

export async function marketplaceOrigin(contract: ProductContract, localOrigin: string | undefined, hub: RemoteCatalog | undefined) {
  if (localOrigin) return localOrigin;
  const body = await hub?.('/system', {});
  if (!validateResponse(contract.api, 'getInstallation', 200, body).ok) throw new Error('Hub address is unavailable');
  const system = body as Installation;
  const url = new URL(system.origin);
  if (system.role !== 'hub' || url.origin !== system.origin) throw new Error('Hub address is invalid');
  return url.origin;
}

function problem(status: 400 | 404 | 503, code: Problem['code'], title: string): Outcome {
  return { status, body: { type: 'about:blank', title, status, code, requestId: randomUUID(), retryable: status === 503 } };
}

export function declaredParameters(api: SpecDocument, operation: Operation): SpecDocument[] {
  const item = api.paths[operation.path];
  const definition = item[operation.method.toLowerCase()];
  return [...item.parameters ?? [], ...definition.parameters ?? []].map((node) => resolveNode(node, api));
}

export const operationPath = (base: string, operation: Operation) => base + operation.path.replace(/\{([^}]+)\}/g, ':$1');

export function validateParameters(api: SpecDocument, parameters: SpecDocument[], input: Groups) {
  const typed: Groups = { path: {}, query: {} };
  for (const parameter of parameters) {
    const group = parameter.in === 'path' ? 'path' : 'query';
    const name = String(parameter.name);
    const raw = input[group][name];
    if (raw === undefined && !parameter.required) continue;
    let value = raw;
    if (typeof raw === 'string' && parameter.schema.type === 'integer' && /^\d+$/.test(raw)) value = Number(raw);
    if (parameter.schema.type === 'boolean' && (raw === 'true' || raw === 'false')) value = raw === 'true';
    if (!validateAgainst(api, parameter.schema, value).ok) return { valid: false as const, name };
    typed[group][name] = value;
  }
  return { valid: true as const, input: typed };
}

export function bindPublicReader(contract: ProductContract, name: string, read: Reader) {
  const operation = contract.operations.get(name);
  if (!operation || operation.policy.actor !== 'public' || operation.policy.scope !== 'public' ||
      operation.policy.effect !== 'read' || operation.method !== 'GET') {
    throw new Error(`${name} must be a declared public read`);
  }
  const { api, base } = contract;
  const parameters = declaredParameters(api, operation);
  const path = operationPath(base, operation);
  return {
    operation,
    path,
    async call(input: Groups): Promise<Outcome> {
      const checked = validateParameters(api, parameters, input);
      if (!checked.valid) return problem(400, 'invalid_request', `Check the ${checked.name} parameter and try again`);
      try {
        const body = await read(checked.input);
        if (!body) return problem(404, 'not_found', 'The requested page or release is unavailable');
        if (!validateResponse(api, operation.operationId, 200, body).ok) {
          return problem(503, 'temporarily_unavailable', 'Platfolio could not verify this result');
        }
        return { status: 200, body };
      } catch (error) {
        if (error instanceof InvalidCursor) return problem(400, 'invalid_request', 'Restart the search with the same filters');
        return problem(503, 'temporarily_unavailable', 'Platfolio could not load this result');
      }
    },
  };
}

export function toolArguments(bindings: Record<string, string>, args: Record<string, unknown>): Groups {
  const input: Groups = { path: {}, query: {} };
  for (const [name, binding] of Object.entries(bindings)) {
    const [location, key] = binding.split(':');
    if ((location === 'path' || location === 'query') && key && Object.hasOwn(args, name)) input[location][key] = args[name];
  }
  return input;
}
