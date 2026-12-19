import { createHash } from 'node:crypto';
import { parse } from 'yaml';
import { loadSpec, operationsOf, resolveNode, type SpecDocument, type SpecOperation } from './index.ts';

type Role = 'hub' | 'spoke' | 'both';
type Policy = Readonly<{ actor: string; scope: string; capability: string; effect: string }>;

interface ProductOperation extends SpecOperation {
  installation: Role;
  policy: Policy;
  contributionOwner?: string;
}

interface BrowserRoute {
  path: string;
  role: Role;
  operations?: string[];
  contributionOwner?: string;
}
interface ToolDefinition {
  operationId: string;
  installation: Role;
  policy: Policy;
  audience: 'product' | 'support_worker';
  contributionOwner?: string;
  uiRoute?: string;
  description: string;
  annotations: Record<string, boolean>;
  argumentBindings: Record<string, string>;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
}

export interface ProductSources {
  sitemap: string;
  openapi: string;
  mcp: string;
}

export interface ProductContract {
  api: SpecDocument;
  base: string;
  operations: ReadonlyMap<string, ProductOperation>;
  routes: Record<string, BrowserRoute>;
  tools: Record<string, ToolDefinition>;
}

const roles = new Set<Role>(['hub', 'spoke', 'both']);
const policyKeys = ['actor', 'scope', 'capability', 'effect'] as const;

function httpOperations(api: SpecDocument): Map<string, ProductOperation> {
  const operations = new Map<string, ProductOperation>();
  for (const operation of operationsOf(api)) {
    const { operationId, path, method, security } = operation;
    if (!operationId || operations.has(operationId)) throw new Error(`missing or duplicate operation ID at ${method} ${path}`);
    const definition = api.paths[path][method.toLowerCase()];
    const installation: Role = definition['x-installation'];
    const policy: Policy = definition['x-policy'];
    if (!roles.has(installation)) throw new Error(`${operationId} has an invalid installation role`);
    if (!policy || policyKeys.some((key) => typeof policy[key] !== 'string' || !policy[key])) {
      throw new Error(`${operationId} has no effective operation policy`);
    }
    if (security === 'undeclared' || security.some((scheme) => !Object.hasOwn(api.components.securitySchemes, scheme))) {
      throw new Error(`${operationId} has no valid security declaration`);
    }
    const contributionOwner = definition['x-contribution-owner'];
    if (contributionOwner !== undefined &&
        (typeof contributionOwner !== 'string' || !contributionOwner.startsWith('@platfolio/'))) {
      throw new Error(operationId + ' does not identify an official product contribution owner');
    }
    operations.set(operationId, { ...operation, installation, policy, ...(contributionOwner ? { contributionOwner } : {}) });
  }
  return operations;
}

function validateRoutes(routes: Record<string, BrowserRoute>, operations: ReadonlyMap<string, ProductOperation>) {
  const claimed = new Set<string>();
  for (const [routeId, route] of Object.entries(routes)) {
    if (!route.path.startsWith('/') || !roles.has(route.role)) throw new Error(`${routeId} has an invalid path or role`);
    const normalized = route.path.replace(/\{[^}]+\}/g, '{}');
    for (const role of route.role === 'both' ? ['hub', 'spoke'] : [route.role]) {
      const key = `${role}:${normalized}`;
      if (claimed.has(key)) throw new Error(`${routeId} overlaps another ${role} route at ${route.path}`);
      claimed.add(key);
    }
    for (const operationId of route.operations ?? []) {
      if (!operations.has(operationId)) throw new Error(`${routeId} references missing operation ${operationId}`);
    }
  }
}

function validateToolBindings(api: SpecDocument, operation: ProductOperation, name: string, tool: ToolDefinition) {
  const path = api.paths[operation.path];
  const definition = path[operation.method.toLowerCase()];
  const parameters = [...path.parameters ?? [], ...definition.parameters ?? []].map((parameter) => resolveNode(parameter, api));
  const properties = Object.keys(tool.inputSchema.properties ?? {});
  for (const [argument, target] of Object.entries(tool.argumentBindings)) {
    const [location, parameter] = target.split(':');
    const matches = target === 'body' ? Boolean(definition.requestBody) : parameters.some(({ in: at, name }) =>
      at === location && (location === 'header' ? name.toLowerCase() === parameter?.toLowerCase() : name === parameter));
    if (!properties.includes(argument) || !matches) throw new Error(`${name} has an invalid argument binding for ${argument}`);
  }
  if (properties.some((argument) => !Object.hasOwn(tool.argumentBindings, argument))) {
    throw new Error(`${name} has an unbound argument`);
  }
}

function bundleToolSchema(api: SpecDocument, schema: Record<string, unknown>): Record<string, unknown> {
  // MCP references the approved OpenAPI document by filename. Inline its pointers into the advertised schema.
  const relative = JSON.parse(JSON.stringify(schema, (key, value: unknown) =>
    key === '$ref' && typeof value === 'string' ? value.replace(/^openapi\.yaml#/, '#') : value));
  return resolveNode(relative, api);
}

export function readProductContract(sources: ProductSources): ProductContract {
  const api = loadSpec(sources.openapi);
  const base: string = api.servers?.[0]?.url;
  if (!base?.startsWith('/') || base.startsWith('//') || base.endsWith('/')) {
    throw new Error('the product API needs a mounted relative base path');
  }

  const sitemap = parse(sources.sitemap) as { routes: Record<string, BrowserRoute> };
  const mcp = parse(sources.mcp) as { tools: Record<string, ToolDefinition>; bindings: { browserOnly: string[] } };
  const operations = httpOperations(api);
  validateRoutes(sitemap.routes, operations);
  const tools: Record<string, ToolDefinition> = {};

  for (const [name, tool] of Object.entries(mcp.tools)) {
    const operation = operations.get(tool.operationId);
    if (!operation || (tool.uiRoute && !Object.hasOwn(sitemap.routes, tool.uiRoute)) || (tool.audience === 'product' && !tool.uiRoute)) {
      throw new Error(`${name} has a missing operation or route binding`);
    }
    if (tool.contributionOwner !== operation.contributionOwner) throw new Error(name + ' product contribution owner differs from its operation');
    if (tool.installation !== operation.installation || policyKeys.some((key) => tool.policy[key] !== operation.policy[key])) {
      throw new Error(`${name} policy differs from ${operation.operationId}`);
    }
    if (mcp.bindings.browserOnly.includes(tool.operationId) || (tool.audience === 'product' && operation.policy.actor === 'worker')) {
      throw new Error(`${name} exposes a restricted operation`);
    }
    if (tool.inputSchema.type !== 'object' || tool.inputSchema.additionalProperties !== false) {
      throw new Error(`${name} must declare a closed argument object`);
    }
    validateToolBindings(api, operation, name, tool);
    tools[name] = { ...tool, inputSchema: bundleToolSchema(api, tool.inputSchema), outputSchema: bundleToolSchema(api, tool.outputSchema) };
  }

  return { api, base, operations, routes: sitemap.routes, tools };
}

/** Derive the release lock from the approved declarations and the schemas they reference. */
export function approvedProductContribution(contract: ProductContract, owner: string) {
  const routes = Object.entries(contract.routes).filter(([, route]) => route.contributionOwner === owner);
  const operations = [...contract.operations].filter(([, operation]) => operation.contributionOwner === owner);
  const tools = Object.entries(contract.tools).filter(([, tool]) => tool.contributionOwner === owner);
  if (!owner.startsWith('@platfolio/') || !operations.length) return;
  const schemas = operations.map(([name, operation]) => {
    const path = contract.api.paths[operation.path];
    return [name, {
      path: operation.path, method: operation.method,
      parameters: resolveNode(path.parameters ?? [], contract.api),
      definition: resolveNode(path[operation.method.toLowerCase()], contract.api),
      security: operation.security === 'undeclared' ? [] : operation.security.map(scheme => contract.api.components.securitySchemes[scheme]),
    }];
  });
  const cli = Object.values(contract.api['x-design']?.runtimeContributions?.cli ?? {}).find(value =>
    typeof value === 'object' && value !== null && 'package' in value && value.package === owner) as
    { namespace: string; package: string; commands: string[]; policy: string } | undefined;
  if (cli && (!/^[a-z][a-z0-9-]*$/.test(cli.namespace) || !Array.isArray(cli.commands) ||
      new Set(cli.commands).size !== cli.commands.length || cli.commands.some(name => typeof name !== 'string' ||
        !name.startsWith(cli.namespace + '.') || !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(name)))) {
    throw new Error(owner + ' declares invalid CLI command IDs');
  }
  const canonical = JSON.stringify({ base: contract.base, routes, schemas, tools, ...(cli ? { cli } : {}) }, (_key, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
  return { namespace: owner.slice('@platfolio/'.length), sdk: '1.0.0',
    schemaDigest: 'sha256:' + createHash('sha256').update(canonical).digest('hex'),
    routeIds: routes.map(([name]) => name).sort(), operationIds: operations.map(([name]) => name).sort(),
    tools: tools.map(([name]) => name).sort(), ...(cli ? { cliCommands: [...cli.commands].sort() } : {}) };
}
