import { z } from 'zod';

const text = z.string().trim().min(1).max(1000);
const name = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const tool = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);

export const AgentDefinitionSchema = z.object({
  id: name,
  persona: text,
  objectives: z.array(text).min(1).max(8),
  goals: z.array(text).max(8).default([]),
  measures: z.array(text).min(1).max(8),
  constraints: z.array(text).max(8),
  enabled: z.boolean().default(true),
  intervalMinutes: z.number().int().min(1).max(1440).default(10),
  sources: z.array(z.object({ name, filter: name.optional() }).strict()).min(1).max(6),
  tools: z.array(tool).min(1).max(40),
}).strict().refine(value => new Set(value.tools).size === value.tools.length, 'Choose each tool once')
  .refine(value => new Set(value.sources.map(source => source.name + '/' + (source.filter ?? ''))).size === value.sources.length,
    'Choose each source and filter once');
export type AgentDefinition = z.infer<typeof AgentDefinitionSchema>;
export type AgentSourceSelection = AgentDefinition['sources'][number];

export const AgentConfigurationSchema = z.object({
  concurrency: z.number().int().min(1).max(8).default(3),
  agents: z.array(AgentDefinitionSchema).max(12),
}).strict().refine(value => new Set(value.agents.map(agent => agent.id)).size === value.agents.length, 'Use distinct agent IDs');
export type AgentConfiguration = z.infer<typeof AgentConfigurationSchema>;

export const AgentConfigurationInputSchema = z.object({
  revision: z.number().int().nonnegative(),
  yaml: z.string().min(1).max(24_000),
}).strict();

export const AgentRunSchema = z.object({
  id: z.uuid(), agent: name, source: name, version: z.string().regex(/^[0-9a-f]{12}$/),
  status: z.enum(['running', 'saved', 'no-decision', 'retry', 'failed', 'interrupted']),
  startedAt: z.iso.datetime(), finishedAt: z.iso.datetime().optional(),
  calls: z.number().int().nonnegative(), decisions: z.number().int().nonnegative(),
}).strict();
export type AgentRun = z.infer<typeof AgentRunSchema>;
export type AgentRunOutcome = Pick<AgentRun, 'status' | 'calls' | 'decisions'>;

export const AgentConfigurationViewSchema = AgentConfigurationInputSchema.extend({
  settings: AgentConfigurationSchema.optional(),
  concurrency: z.number().int().positive(),
  tools: z.array(z.object({ name: tool, description: z.string(), effect: z.enum(['read', 'stage']) }).strict()),
  sources: z.array(z.object({ name, filters: z.array(name) }).strict()),
  runs: z.array(AgentRunSchema).max(20),
}).strict();

export interface AgentRunClaim {
  projectId: string;
  batchKey: string;
  inputKeys: readonly string[];
  concurrency: number;
  intervalMinutes: number;
  run: AgentRun;
}

export interface AgentJournal {
  getAgentConfiguration(projectId: string): Promise<z.infer<typeof AgentConfigurationInputSchema> | undefined>;
  saveAgentConfiguration(projectId: string, current: number, yaml: string): Promise<boolean>;
  listAgentRuns(projectId: string): Promise<AgentRun[]>;
  claimAgentRun(claim: AgentRunClaim): Promise<boolean>;
  isAgentRunActive(projectId: string, runId: string): Promise<boolean>;
  finishAgentRun(projectId: string, runId: string, outcome: AgentRunOutcome): Promise<void>;
}

export interface AgentTool {
  name: string;
  description: string;
  effect: 'read' | 'stage';
  inputSchema: Record<string, unknown>;
  call(input: unknown): unknown;
}

export interface AgentRuntime {
  run(instructions: string, tools: readonly AgentTool[], signal: AbortSignal): Promise<void>;
}

export interface AgentBatch {
  inputKeys: readonly string[];
  inputVersions?: readonly string[];
  tools: readonly AgentTool[];
  commit(active: () => Promise<boolean>): Promise<number | undefined>;
}

export interface AgentSource {
  name: string;
  filters: readonly string[];
  prepare(filter?: string): Promise<AgentBatch[]>;
}
