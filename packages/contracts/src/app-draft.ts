import { createHash } from 'node:crypto';
import { z } from 'zod';
import { GithubComposePathSchema, GithubComposeSourceSchema } from './github-connection.ts';

const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const identifier = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/);

export const AppDraftSchema = z.object({
  id: z.uuid(),
  operationId: z.uuid(),
  teamId: identifier,
  authorId: identifier,
  slug: z.string().min(1).max(63).regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  displayName: z.string().min(1).max(120),
  kind: z.enum(['starter_template', 'shared_service', 'hosted_application']),
  requestDigest: digest,
  inputDigest: digest,
  createdAt: z.iso.datetime(),
  starterReviewId: z.uuid().optional(),
  compose: z.object({
    filename: z.string().min(1).max(300),
    text: z.string().min(1).max(1048576),
    digest,
    repositorySource: GithubComposeSourceSchema.optional(),
    overrides: z.strictObject({ filename: GithubComposePathSchema, text: z.string().min(1).max(1048576), digest }).array().max(8).optional(),
    profiles: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/).array().max(20).optional(),
    hostingDefaults: z.strictObject({ filename: GithubComposePathSchema, text: z.string().min(1).max(131072), digest }).optional(),
    effective: z.string().min(1).max(1048576).optional(),
    versioned: z.literal(true).optional(),
    availableProfiles: z.string().min(1).max(128).array().max(100).optional(),
  }).strict().optional(),
  acquisition: z.strictObject({ receiptId: identifier, releaseId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._~-]{0,159}$/),
    recipeDigest: digest }).optional(),
}).strict().refine((draft) => Boolean(draft.compose) !== Boolean(draft.acquisition), 'Provide one source definition');

export type AppDraft = z.infer<typeof AppDraftSchema>;

export function appDraftDefinitionDigest(draft: AppDraft) {
  return draft.compose?.digest ?? draft.acquisition!.recipeDigest;
}

export function composeRuntimeSource(compose: NonNullable<AppDraft['compose']>) {
  return compose.effective ?? compose.text;
}

export function hashComposeDefinition(compose: Omit<NonNullable<AppDraft['compose']>, 'digest'>) {
  const source = compose.repositorySource;
  // Keep the original writer's field order so validation survives a store round trip.
  const repositorySource = source ? { repository: source.repository, commit: source.commit,
    composePath: source.composePath, ...(source.tag ? { tag: source.tag } : {}) } : null;
  const overrides = compose.overrides?.map(({ filename, text, digest }) => ({ filename, text, digest }));
  const defaults = compose.hostingDefaults;
  const input = compose.versioned || defaults ? JSON.stringify([compose.filename, compose.text, repositorySource,
    overrides ?? [], compose.profiles ?? [], compose.effective ?? null,
    ...(defaults ? [[defaults.filename, defaults.text, defaults.digest]] : [])]) : compose.text;
  return 'sha256:' + createHash('sha256').update(input).digest('hex');
}
