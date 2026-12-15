import { z } from 'zod';
import { GithubComposeSourceSchema } from './github-connection.ts';

export const GithubBuildRequestSchema = GithubComposeSourceSchema.pick({ repository: true, commit: true, tag: true }).extend({
  workflow: z.string().max(120).regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*\.ya?ml$/),
  buildId: z.uuid(),
  attempt: z.number().int().positive().max(1000),
});
export type GithubBuildRequest = z.infer<typeof GithubBuildRequestSchema>;
export const GithubBuildObservationSchema = GithubBuildRequestSchema.extend({
  runId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
});
export type GithubBuildObservation = z.infer<typeof GithubBuildObservationSchema>;
const repositoryId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const GithubBuildResultSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('blocked'), reason: z.enum(['connection', 'source', 'workflow']) }),
  z.strictObject({ state: z.literal('unconfirmed') }),
  z.strictObject({ state: z.enum(['running', 'failed', 'built']), runId: GithubBuildObservationSchema.shape.runId.unwrap(), repositoryId }),
]);
export type GithubBuildResult = z.infer<typeof GithubBuildResultSchema>;

const repositoryIdentity = z.object({ id: repositoryId });
export const GithubBuildRepositorySchema = repositoryIdentity.extend({ default_branch: z.string().min(1).max(200) });
export const GithubBuildHeadSchema = z.object({ sha: z.string() });
export const GithubBuildRunSchema = z.object({
  id: GithubBuildObservationSchema.shape.runId.unwrap(),
  head_sha: z.string(), path: z.string(), event: z.string(), display_title: z.string(),
  status: z.string(), conclusion: z.string().nullable(), run_attempt: z.number().int().positive(),
  repository: repositoryIdentity, head_repository: repositoryIdentity,
});
export type GithubBuildRun = z.infer<typeof GithubBuildRunSchema>;
export const GithubBuildRunListSchema = z.object({ total_count: z.number().int().nonnegative(), workflow_runs: z.array(GithubBuildRunSchema).max(100) });
export const GithubBuildDispatchSchema = z.object({ workflow_run_id: GithubBuildRunSchema.shape.id });
const workflowInput = z.object({ required: z.literal(true), type: z.literal('string') });
export const GithubBuildWorkflowSchema = z.object({
  'run-name': z.literal('Platfolio build ${{ inputs.build_id }}'),
  on: z.object({ workflow_dispatch: z.object({ inputs: z.object({ build_id: workflowInput, source_commit: workflowInput }) }) }),
});
