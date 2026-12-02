import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { z } from 'zod';

import type { AgentTool } from '@platfolio/contracts';

export function agentTool<T>(name: string, description: string, schema: z.ZodType<T>, call: (input: T) => unknown): AgentTool {
  return { name, description, effect: 'read', inputSchema: z.toJSONSchema(schema), call: input => call(schema.parse(input)) };
}

export function stageTool<T>(name: string, description: string, schema: z.ZodType<T>, call: (input: T) => unknown): AgentTool {
  return { ...agentTool(name, description, schema, call), effect: 'stage' };
}

export function matchesCredential(header: string | undefined, secret: string) {
  const hash = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(header ?? ''), hash('Bearer ' + secret));
}

const requestSchema = z.object({
  jsonrpc: z.literal('2.0'), id: z.union([z.string(), z.number()]).optional(),
  method: z.string(), params: z.record(z.string(), z.unknown()).optional(),
});
const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];

/** Stateless, JSON-only Streamable HTTP. A turn owns the project-scoped tool catalog and arguments. */
export async function startAgentMcp(tools: readonly AgentTool[]) {
  const credential = randomBytes(32).toString('base64url');
  const server = createServer(async (request, response) => {
    if (request.url !== '/mcp') return response.writeHead(404).end();
    if (request.headers.origin) return response.writeHead(403).end();
    if (!matchesCredential(request.headers.authorization, credential)) return response.writeHead(401).end();
    if (request.method !== 'POST') return response.writeHead(405, { allow: 'POST' }).end();
    if (!request.headers['content-type']?.startsWith('application/json')) return response.writeHead(415).end();
    let message;
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 32_768) return response.writeHead(413).end();
        chunks.push(chunk);
      }
      message = requestSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    } catch {
      return response.writeHead(400).end();
    }
    if (message.id === undefined) return response.writeHead(202).end();
    const send = (payload: unknown) => response.writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...(payload as object) }));
    if (message.method === 'initialize') {
      const requested = message.params?.protocolVersion;
      return send({ result: { protocolVersion: typeof requested === 'string' && versions.includes(requested) ? requested : versions[0],
        capabilities: { tools: {} }, serverInfo: { name: 'platfolio-spoke', version: '1.0.0' } } });
    }
    if (message.method === 'ping') return send({ result: {} });
    if (message.method === 'tools/list') return send({ result: { tools: tools.map(({ name, description, inputSchema, effect }) => ({
      name, description, inputSchema,
      // These loopback tools read project context or stage an in-memory intent for the spoke to validate.
      annotations: { destructiveHint: false, openWorldHint: false, readOnlyHint: effect === 'read' },
    })) } });
    if (message.method !== 'tools/call') return send({ error: { code: -32601, message: 'Unknown method' } });
    const tool = tools.find(candidate => candidate.name === message.params?.name);
    try {
      if (!tool) throw new Error();
      const result = await tool.call(message.params?.arguments ?? {});
      return send({ result: { content: [{ type: 'text', text: JSON.stringify(result) }] } });
    } catch {
      return send({ result: { isError: true, content: [{ type: 'text', text: 'The spoke refused this action. Check the tool arguments and active reports.' }] } });
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject).listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not bind private MCP transport');
  return {
    url: 'http://127.0.0.1:' + address.port + '/mcp', credential,
    close() { server.closeAllConnections(); server.close(); },
  };
}
