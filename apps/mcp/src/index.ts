import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';

interface McpOptions {
  apiOrigin: string;
  issuer: string;
  allowedOrigins: readonly string[];
  authorize: (credential: string) => Promise<boolean>;
}

export const MCP_PATH = '/mcp';
export const MCP_METADATA_PATH = '/.well-known/oauth-protected-resource/mcp';

export function productMcp({ apiOrigin, issuer, allowedOrigins, authorize }: McpOptions) {
  const resource = new URL(MCP_PATH, apiOrigin).href;
  const metadataUrl = new URL(MCP_METADATA_PATH, apiOrigin).href;
  const handler = createMcpHandler(() => new McpServer({ name: 'platfolio', version: '0.1.0' }), {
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
      if (!credential || !await authorize(credential)) {
        return new Response(null, {
          status: 401,
          headers: { 'WWW-Authenticate': `Bearer resource_metadata="${metadataUrl}"`, 'Cache-Control': 'no-store' },
        });
      }
      return handler.fetch(request);
    },
    close: handler.close,
  };
}
