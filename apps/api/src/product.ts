import { readFileSync } from 'node:fs';
import { getRequestListener } from '@hono/node-server';
import { validateResponse } from '@platfolio/api-contract';
import { readProductContract } from '@platfolio/api-contract/product';
import type { components } from '@platfolio/api-contract/product-types';
import { EndpointKeySource, IdentityConfigSchema, JwksIdentityProvider } from '@platfolio/contracts';
import type { BootConfig } from '@platfolio/control-plane';
import type { ExtensionDescriptor } from '@platfolio/kernel';
import { MCP_METADATA_PATH, MCP_PATH, productMcp } from '@platfolio/mcp';
import { Hono } from 'hono';
import { sessionReader } from './operator-session.ts';
import { bindPublicReader, publicReaders, toolArguments } from './public-operations.ts';

function origin(value: string | undefined): string {
  if (!value) throw new Error('configure the public installation origins before starting the product API');
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.origin !== value || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
    throw new Error('installation origins must be HTTPS origins or loopback HTTP origins');
  }
  return url.origin;
}

export function productGateway(config: BootConfig, env: NodeJS.ProcessEnv, fetchKeys: typeof fetch = fetch): ExtensionDescriptor {
  const apiOrigin = origin(env.PLATFOLIO_API_ORIGIN);
  const siteOrigin = origin(env.PLATFOLIO_SITE_ORIGIN ?? config.cors?.allowedOrigins[0]);
  const id = env.PLATFOLIO_INSTALLATION_ID;
  if (!id) throw new Error('PLATFOLIO_INSTALLATION_ID is required for the product gateway');
  if (!config.role) throw new Error('an explicit installation role is required for the product gateway');
  const read = (name: string) => readFileSync(new URL(`../../../docs/${name}.yaml`, import.meta.url), 'utf8');
  const contract = readProductContract({ openapi: read('openapi'), sitemap: read('sitemap'), mcp: read('mcp') });
  const role = config.role === 'hub' ? 'hub' : 'spoke';
  const installation: components['schemas']['Installation'] = {
    id, role, name: role === 'hub' ? 'Platfolio' : 'Private Platfolio', origin: siteOrigin,
    build: config.build.commit,
    capabilities: config.marketplaceEnabled ? ['marketplace'] : [],
    commerceMode: config.stripeCheckout?.mode ?? 'off',
  };
  if (!validateResponse(contract.api, 'getInstallation', 200, installation).ok) {
    throw new Error('the installation configuration failed the product contract');
  }
  const trust = IdentityConfigSchema.parse({ issuer: config.issuer, audience: new URL(MCP_PATH, apiOrigin).href });
  const verifier = new JwksIdentityProvider({ config: trust, keySource: new EndpointKeySource(trust, fetchKeys, config.jwksUri) });

  return {
    id: 'product-gateways',
    requires: ['store', 'identity'],
    onBoot(context) {
      const readers = new Map(Object.entries(publicReaders(context, installation))
        .map(([operation, handler]) => [operation, bindPublicReader(contract, operation, handler)] as const)
        .filter(([, binding]) => binding.operation.installation === 'both' || binding.operation.installation === role));
      const publishedTools = Object.entries(contract.tools).flatMap(([name, tool]) => {
        const reader = readers.get(tool.operationId);
        if (tool.audience !== 'product' || !reader) return [];
        return [{ ...tool, name, capability: reader.operation.policy.capability,
          invoke: async (args: Record<string, unknown>) => {
            const reply = await reader.call(toolArguments(tool.argumentBindings, args));
            return reply.status === 200
              ? { result: { ok: true, result: reply.body }, isError: false }
              : { result: { ok: false, problem: reply.body }, isError: true };
          },
        }];
      });
      const mcp = productMcp({
        apiOrigin,
        issuer: config.issuer,
        allowedOrigins: config.cors?.allowedOrigins ?? [],
        tools: publishedTools,
        authorize: async (credential) => {
          const result = await verifier.verifyAccessToken(credential);
          if (!result.ok || result.claims.audience.length !== 1) return;
          return { clientId: result.claims.clientId, scopes: result.claims.scope,
            expiresAt: Date.parse(result.claims.expiresAt) / 1000 };
        },
      });
      const app = new Hono();
      const session = sessionReader(contract, context, id);
      app.get(session.path, (request) => session.read(request.req.raw));
      for (const reader of readers.values()) {
        app.get(reader.path, async ({ req }) => {
          const reply = await reader.call({ path: req.param(), query: req.query() });
          return Response.json(reply.body, { status: reply.status, headers: {
            'Cache-Control': 'no-store',
            'Content-Type': reply.status === 200 ? 'application/json' : 'application/problem+json',
          } });
        });
      }
      app.get(MCP_METADATA_PATH, (request) => request.json(mcp.metadata));
      app.all(MCP_PATH, (request) => mcp.handle(request.req.raw));
      const listener = getRequestListener(app.fetch, { overrideGlobalObjects: false });
      const dispose = [contract.base, MCP_PATH, MCP_METADATA_PATH].map((prefix) => context.server.mountGateway(prefix, listener));
      return async () => {
        for (const unmount of dispose) unmount();
        await mcp.close();
      };
    },
  };
}
