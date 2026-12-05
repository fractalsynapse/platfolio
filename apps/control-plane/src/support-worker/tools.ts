import { z } from 'zod';
import type { AgentTool } from '@platfolio/contracts';

export function agentTool<T>(name: string, description: string, schema: z.ZodType<T>, call: (input: T) => unknown): AgentTool {
  return { name, description, effect: 'read', inputSchema: z.toJSONSchema(schema), call: input => call(schema.parse(input)) };
}

export function stageTool<T>(name: string, description: string, schema: z.ZodType<T>, call: (input: T) => unknown): AgentTool {
  return { ...agentTool(name, description, schema, call), effect: 'stage' };
}
