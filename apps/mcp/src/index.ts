import { createMcpHandler, fromJsonSchema, McpServer, type AuthInfo } from '@modelcontextprotocol/server';

interface ProductTool {
  name: string;
  description: string;
  capability: string;
  annotations: Record<string, boolean>;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  requiresOperator?: boolean;
  invoke: (args: Record<string, unknown>, operatorId?: string) => Promise<{ result: Record<string, unknown>; isError: boolean }>;
}

interface McpOptions {
  apiOrigin: string;
  issuer: string;
  allowedOrigins: readonly string[];
  authorize: (credential: string) => Promise<Pick<AuthInfo, 'clientId' | 'scopes' | 'expiresAt' | 'extra'> | undefined>;
  tools?: readonly ProductTool[];
}

import { MCP_METADATA_PATH, MCP_PATH } from '../../../packages/contracts/src/mcp-endpoints.ts';
export { MCP_METADATA_PATH, MCP_PATH };

export function productMcp({ apiOrigin, issuer, allowedOrigins, authorize, tools = [] }: McpOptions) {
  const resource = new URL(MCP_PATH, apiOrigin).href;
  const metadataUrl = new URL(MCP_METADATA_PATH, apiOrigin).href;
  const compiled = tools.map((tool) => ({
    ...tool,
    inputSchema: fromJsonSchema<Record<string, unknown>>(tool.inputSchema),
    outputSchema: fromJsonSchema(tool.outputSchema),
  }));
  const handler = createMcpHandler(({ authInfo }) => {
    const server = new McpServer({ name: 'platfolio', version: '0.1.0' });
    const operator = typeof authInfo?.extra?.operatorId === 'string' ? authInfo.extra.operatorId : undefined;
    for (const tool of compiled) {
      if (!authInfo?.scopes.includes(tool.capability) || (tool.requiresOperator && !operator)) continue;
      server.registerTool(tool.name, tool, async (args) => {
        const { result, isError } = await tool.invoke(args, operator);
        return { content: [], structuredContent: result, isError };
      });
    }
    return server;
  }, {
    legacy: 'reject',
    maxRequestBodySize: 1024 * 1024,
  });
  return {
    metadata: {
      resource,
      authorization_servers: [issuer],
      bearer_methods_supported: ['header'],
    },
    async handle(request: Request): Promise<Response> {
      const origin = request.headers.get('Origin');
      if (origin && !allowedOrigins.includes(origin)) return new Response(null, { status: 403 });
      const credential = /^Bearer ([^\s,]+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
      const principal = credential && await authorize(credential);
      if (!credential || !principal) {
        return new Response(null, {
          status: 401,
          headers: { 'WWW-Authenticate': `Bearer resource_metadata="${metadataUrl}"`, 'Cache-Control': 'no-store' },
        });
      }
      return handler.fetch(request, { authInfo: { ...principal, token: credential, resource: new URL(resource), resourceMetadataUrl: metadataUrl } });
    },
    close: handler.close,
  };
}
