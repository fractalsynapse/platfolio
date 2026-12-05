import { readFileSync } from 'node:fs';
import { getRequestListener } from '@hono/node-server';
import { loadSpec, operationsOf, validateResponse } from '@platfolio/api-contract';
import { EndpointKeySource, IdentityConfigSchema, JwksIdentityProvider } from '@platfolio/contracts';
import type { BootConfig } from '@platfolio/control-plane';
import type { ExtensionDescriptor } from '@platfolio/kernel';
import { MCP_METADATA_PATH, MCP_PATH, productMcp } from '@platfolio/mcp';
import { Hono } from 'hono';

function origin(value: string | undefined): string {
  if (!value) throw new Error('configure the public installation origins before starting the product API');
  const url = new URL(value);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.origin !== value || (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))) {
    throw new Error('installation origins must be HTTPS origins or loopback HTTP origins');
  }
  return url.origin;
}

export function productGateway(config: BootConfig, env: NodeJS.ProcessEnv): ExtensionDescriptor {
  const apiOrigin = origin(env.PLATFOLIO_API_ORIGIN);
  const siteOrigin = origin(env.PLATFOLIO_SITE_ORIGIN ?? config.cors?.allowedOrigins[0]);
  const id = env.PLATFOLIO_INSTALLATION_ID;
  if (!id) throw new Error('PLATFOLIO_INSTALLATION_ID is required for the product gateway');
  if (!config.role) throw new Error('an explicit installation role is required for the product gateway');
  const spec = loadSpec(readFileSync(new URL('../../../docs/openapi.yaml', import.meta.url), 'utf8'));
  const base = spec.servers[0].url as string;
  const system = operationsOf(spec).find(({ operationId }) => operationId === 'getInstallation');
  if (!system) throw new Error('getInstallation is absent from the product contract');
  const role = config.role === 'hub' ? 'hub' : 'spoke';
  const installation = {
    id, role, name: role === 'hub' ? 'Platfolio' : 'Private Platfolio', origin: siteOrigin,
    build: config.build.commit,
    capabilities: config.marketplaceEnabled ? ['marketplace'] : [],
    commerceMode: config.stripeCheckout?.mode ?? 'off',
  };
  if (!validateResponse(spec, system.operationId, 200, installation).ok) {
    throw new Error('the installation configuration failed the product contract');
  }
  const trust = IdentityConfigSchema.parse({ issuer: config.issuer, audience: new URL(MCP_PATH, apiOrigin).href });
  const verifier = new JwksIdentityProvider({ config: trust, keySource: new EndpointKeySource(trust, fetch, config.jwksUri) });

  return {
    id: 'product-gateways',
    onBoot(context) {
      const mcp = productMcp({
        apiOrigin,
        issuer: config.issuer,
        allowedOrigins: config.cors?.allowedOrigins ?? [],
        authorize: async (credential) => (await verifier.verifyAccessToken(credential, { requiredScope: 'system:read' })).ok,
      });
      const app = new Hono();
      app.on(system.method, base + system.path, (request) => request.json(installation, 200, { 'Cache-Control': 'no-store' }));
      app.get(MCP_METADATA_PATH, (request) => request.json(mcp.metadata));
      app.all(MCP_PATH, (request) => mcp.handle(request.req.raw));
      const listener = getRequestListener(app.fetch, { overrideGlobalObjects: false });
      const dispose = [base, MCP_PATH, MCP_METADATA_PATH].map((prefix) => context.server.mountGateway(prefix, listener));
      return async () => {
        for (const unmount of dispose) unmount();
        await mcp.close();
      };
    },
  };
}
